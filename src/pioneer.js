/**
 * Pioneer AI 浏览器自动化封装
 */

const config = require('./config');

const AUTH_URL = config.pioneer.authUrl;
const API_KEYS_URL = config.pioneer.apiKeysUrl;

function createRateLimitError(message = 'email rate limit exceeded') {
  const err = new Error(message);
  err.code = 'RATE_LIMITED';
  return err;
}

function normalizePageText(text) {
  return String(text || '')
    .toLowerCase()
    .replace(/\s+/g, ' ')
    .trim();
}

function detectSignUpOutcome(text) {
  const normalized = normalizePageText(text);
  if (!normalized) return null;

  if (normalized.includes('email rate limit exceeded') || normalized.includes('too many requests')) {
    return 'rate_limit';
  }

  if (
    normalized.includes('check your email')
    || normalized.includes('confirmation email sent')
    || normalized.includes('we sent a confirmation link')
    || normalized.includes('create your organization')
    || normalized.includes('getting started')
  ) {
    return 'success';
  }

  return null;
}

async function capturePageState(page) {
  try {
    return await page.evaluate(() => ({
      url: location.href,
      title: document.title,
      text: (document.body?.innerText || '').replace(/\s+/g, ' ').trim().slice(0, 800)
    }));
  } catch {
    return null;
  }
}

/**
 * 在 /auth 页面完成 Sign up（Continue with Email → Sign up → 填字段 → 提交）
 * 提交后会弹出 hCaptcha 全屏 challenge（图片选择题），需用户手动完成。
 * 完成后页面会跳到 "Check your email"，脚本继续。
 * @param {import('playwright').Page} page
 * @param {string} email
 * @param {string} password
 */
async function signUp(page, email, password) {
  await page.goto(AUTH_URL, { waitUntil: 'domcontentloaded' });

  await page.getByRole('button', { name: 'Continue with Email' }).click();
  await page.getByRole('button', { name: 'Sign up' }).click();

  await page.getByRole('heading', { name: 'Create your account' }).waitFor({ state: 'visible' });

  await page.getByRole('textbox', { name: 'Email' }).fill(email);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);

  await page.waitForFunction(
    () => {
      const btns = Array.from(document.querySelectorAll('button'));
      const b = btns.find(x => x.textContent?.trim() === 'Create account');
      return b && !b.disabled;
    },
    undefined,
    { timeout: config.pioneer.buttonReadyTimeoutMs }
  );

  // 表单可提交不代表验证码 SDK 已完成挂载。过早点击会触发前端调用未初始化的 execute()。
  await page.waitForFunction(
    () => {
      const frames = Array.from(document.querySelectorAll('iframe')).map(x => x.src || '');
      const hasHCaptcha = typeof window.hcaptcha?.execute === 'function'
        && frames.some(src => src.includes('hcaptcha'));
      const hasTurnstile = typeof window.turnstile?.execute === 'function'
        && frames.some(src => src.includes('turnstile'));
      return hasHCaptcha || hasTurnstile;
    },
    undefined,
    { timeout: config.pioneer.captchaSdkReadyTimeoutMs }
  );
  await page.waitForTimeout(config.pioneer.captchaSdkStabilizeDelayMs);

  await page.getByRole('button', { name: 'Create account' }).click();

  console.log(`  👉 图形验证（hCaptcha / Turnstile，随机弹出其中一种）已显示，请在浏览器完成`);
  console.log(`     脚本等待最多 5 分钟，过验后会自动继续…`);

  // 给充足时间手动过验证（hCaptcha 偶尔要做 2~3 轮）。
  // 同时识别注册限流，避免页面停在错误提示时还继续傻等。
  try {
    const outcomeHandle = await page.waitForFunction(
      () => {
        const text = String(document.body?.innerText || '')
          .toLowerCase()
          .replace(/\s+/g, ' ')
          .trim();

        if (
          text.includes('check your email')
          || text.includes('confirmation email sent')
          || text.includes('we sent a confirmation link')
          || text.includes('create your organization')
          || text.includes('getting started')
        ) {
          return 'success';
        }

        if (text.includes('email rate limit exceeded') || text.includes('too many requests')) {
          return 'rate_limit';
        }

        return false;
      },
      undefined,
      { timeout: config.pioneer.captchaOutcomeTimeoutMs }
    );
    const outcome = await outcomeHandle.jsonValue();
    if (outcome === 'rate_limit') {
      throw createRateLimitError();
    }
  } catch (err) {
    if (err && /page\.waitForFunction: Timeout \d+ms exceeded\./.test(err.message || '')) {
      const state = await capturePageState(page);
      const detail = state
        ? ` 当前 URL：${state.url} | 标题：${state.title} | 页面片段：${state.text}`
        : '';
      throw new Error(`验证码完成后未进入下一步（等待 ${config.pioneer.captchaOutcomeTimeoutMs}ms 超时）。${detail}`);
    }
    throw err;
  }
}

/**
 * 访问邮件中的验证链接，激活账号，并完成"Create your organization"流程
 * @param {import('playwright').Page} page
 * @param {string} verifyLink 从邮件提取的 confirm 链接
 * @param {string} orgName 组织名（建议传邮箱前缀以保证唯一）
 */
async function verifyEmail(page, verifyLink, orgName) {
  await page.goto(verifyLink, { waitUntil: 'domcontentloaded' });

  // 等待 Create organization 对话框出现
  const orgNameBox = page.getByRole('textbox', { name: 'Name' });
  await orgNameBox.waitFor({ state: 'visible', timeout: config.pioneer.organizationWaitTimeoutMs });

  // 清空并填入组织名（避免浏览器自动填充残留值）
  await orgNameBox.fill('');
  await orgNameBox.fill(orgName);

  // 点 Create organization
  await page.getByRole('button', { name: 'Create organization' }).click();

  // 等待对话框消失（Name 文本框不再可见）
  await orgNameBox.waitFor({ state: 'hidden', timeout: config.pioneer.organizationWaitTimeoutMs });
}

/**
 * 进入 API Keys 页面，创建一个 Never 过期的 key，返回完整 key 字符串
 * @param {import('playwright').Page} page
 * @param {string} [keyName='default'] API key 名称
 * @returns {Promise<string>} 形如 pio_sk_xxxx 的完整 key
 */
async function createApiKey(page, keyName = config.pioneer.defaultApiKeyName) {
  await page.goto(API_KEYS_URL, { waitUntil: 'domcontentloaded' });

  // 点 Create key 打开弹窗
  await page.getByRole('button', { name: 'Create key' }).first().click();

  // 等弹窗（Create API Key 标题）
  await page.getByText('Create API Key', { exact: true }).waitFor({ state: 'visible', timeout: config.pioneer.createApiKeyDialogTimeoutMs });

  // 填 Key name
  await page.getByRole('textbox', { name: /Production|Development|CI/ }).fill(keyName);

  // 打开 Expiration 下拉并选 Never
  await page.getByRole('button', { name: '7 days' }).click();
  await page.getByRole('button', { name: 'Never', exact: true }).click();

  // 提交（弹窗内的 Create key 按钮）
  await page
    .locator('form, [role="dialog"], [class*="modal"], [class*="dialog"]')
    .getByRole('button', { name: 'Create key' })
    .first()
    .click()
    .catch(async () => {
      // 回退：直接定位最后一个 enabled 的 Create key 按钮
      await page.getByRole('button', { name: 'Create key' }).last().click();
    });

  // 等待"Reveal"按钮出现（key 显示阶段）
  await page.getByRole('button', { name: 'Reveal' }).waitFor({ state: 'visible', timeout: config.pioneer.revealButtonTimeoutMs });
  await page.getByRole('button', { name: 'Reveal' }).click();

  // 从 DOM 提取 pio_sk_ 开头的完整 key
  const apiKey = await page.evaluate(() => {
    const codes = document.querySelectorAll('code');
    for (const c of codes) {
      const t = (c.textContent || '').trim();
      if (t.startsWith('pio_sk_') && !t.includes('•')) return t;
    }
    return null;
  });

  if (!apiKey) {
    throw new Error('createApiKey: 未能从 DOM 读取到完整 API key（仍包含 • 字符或未找到 code 节点）');
  }
  return apiKey;
}

module.exports = {
  AUTH_URL,
  API_KEYS_URL,
  capturePageState,
  createRateLimitError,
  detectSignUpOutcome,
  normalizePageText,
  signUp,
  verifyEmail,
  createApiKey
};

/**
 * 调试 Sign up 阶段：
 *   1. 打开 Pioneer 注册页
 *   2. 填入测试邮箱和密码
 *   3. 点击 Create account
 *   4. 记录 15 秒内的页面状态、错误和截图
 *
 * 用法：
 *   node src/debugSignUp.js --engine chromium
 *   node src/debugSignUp.js --engine chrome
 */

const path = require('path');
const { chromium } = require('playwright');
const { Command } = require('commander');
const config = require('./config');

const AUTH_URL = config.pioneer.authUrl;
const PASSWORD = config.auth.defaultPassword;

async function main() {
  const program = new Command();
  program
    .option('--engine <engine>', 'chromium 或 chrome', 'chromium')
    .option('--wait-seconds <n>', '点击后观察秒数', '15')
    .parse(process.argv);

  const opts = program.opts();
  const engine = String(opts.engine || 'chromium').toLowerCase();
  const waitMs = Math.max(3, parseInt(opts.waitSeconds, 10)) * 1000;
  const email = `tmpdebug${Date.now()}@${config.tempMail.domain}`;
  const screenshotPath = path.resolve(`debug-signup-${engine}-${Date.now()}.png`);
  const consoleErrors = [];
  const pageErrors = [];

  const launchOptions = {
    headless: false,
  };
  if (engine === 'chrome') {
    launchOptions.channel = 'chrome';
  }

  console.log(`▶ 调试引擎：${engine}`);
  console.log(`▶ 测试邮箱：${email}`);

  const browser = await chromium.launch(launchOptions);
  const context = await browser.newContext({
    viewport: config.browser.viewport,
  });
  const page = await context.newPage();

  page.on('console', msg => {
    if (msg.type() === 'error') {
      consoleErrors.push(msg.text());
    }
  });
  page.on('pageerror', err => {
    pageErrors.push(String(err));
  });

  try {
    await page.goto(AUTH_URL, { waitUntil: 'domcontentloaded' });
    await page.getByRole('button', { name: 'Continue with Email' }).click();
    await page.getByRole('button', { name: 'Sign up' }).click();
    await page.getByRole('heading', { name: 'Create your account' }).waitFor({ state: 'visible', timeout: 15_000 });

    await page.getByRole('textbox', { name: 'Email' }).fill(email);
    await page.getByRole('textbox', { name: 'Password' }).fill(PASSWORD);

    await page.waitForFunction(
      () => {
        const btns = Array.from(document.querySelectorAll('button'));
        const b = btns.find(x => x.textContent?.trim() === 'Create account');
        return Boolean(b && !b.disabled);
      },
      undefined,
      { timeout: 15_000 }
    );

    // 额外等待一小段时间，观察是否存在验证码组件初始化的时序问题。
    await page.waitForTimeout(1500);
    await page.getByRole('button', { name: 'Create account' }).click();
    console.log(`▶ 已点击 Create account，观察 ${waitMs / 1000}s`);

    await page.waitForTimeout(waitMs);
    await page.screenshot({ path: screenshotPath, fullPage: true });

    const state = await page.evaluate(() => ({
      title: document.title,
      url: location.href,
      text: (document.body?.innerText || '').slice(0, 1200),
      htmlLength: document.body?.innerHTML?.length || 0,
      frameCount: window.frames.length,
    }));

    console.log('--- 页面状态 ---');
    console.log(JSON.stringify(state, null, 2));
    console.log('--- pageerror ---');
    console.log(pageErrors.length ? pageErrors.join('\n') : '无');
    console.log('--- console error（最近 20 条） ---');
    console.log(consoleErrors.slice(-20).join('\n') || '无');
    console.log(`--- 截图 ---\n${screenshotPath}`);
  } finally {
    await context.close();
    await browser.close();
  }
}

main().catch(err => {
  console.error('致命错误：', err);
  process.exit(1);
});

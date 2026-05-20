/**
 * 批量注册入口：
 *   node src/index.js --count 5            # 注册 5 个账号
 *   node src/index.js --count 1 --headed   # 显示浏览器窗口
 *   node src/index.js --count 3 --output my.csv
 */

const path = require('path');
const fs = require('fs');
const { chromium } = require('playwright');
const { Command } = require('commander');

const config = require('./config');
const tempMail = require('./tempMail');
const pioneer = require('./pioneer');
const csv = require('./csvWriter');

const PASSWORD = config.auth.defaultPassword;
const FAILED_LOG = path.resolve(config.files.failedLog);

async function registerOne(opts) {
  // 1. 创建临时邮箱
  const mailbox = await tempMail.createMailbox();
  console.log(`  📧 邮箱：${mailbox.address}`);

  // 2. 每个账号启动一个全新浏览器实例，彻底隔离登录态、cookie 和本地存储
  const browser = await chromium.launch({ headless: !opts.headed });
  const context = await browser.newContext({
    viewport: config.browser.viewport,
  });
  const page = await context.newPage();
  const pageErrors = [];
  let keepBrowserOpen = false;

  console.log('  🧹 已创建独立浏览器会话，本账号结束后会彻底关闭');

  page.on('pageerror', err => {
    const msg = err && err.stack ? err.stack : String(err);
    pageErrors.push(msg);
    console.error(`  [pageerror] ${msg}`);
  });

  try {
    // 3. 提交注册
    await pioneer.signUp(page, mailbox.address, PASSWORD);
    console.log(`  ✓ Sign up 已提交`);

    // 4. 等验证邮件（带 subject 匹配）
    const mail = await tempMail.waitForMail(mailbox.jwt, {
      timeoutMs: opts.mailTimeoutMs,
      intervalMs: config.tempMail.pollIntervalMs,
      match: m => /Confirm Your Pioneer Account/i.test(m.raw || m.message || m.html || '')
    });
    console.log(`  ✓ 收到验证邮件`);

    // 5. 提取链接
    const verifyLink = tempMail.extractPioneerVerifyLink(mail);
    if (!verifyLink) throw new Error('无法从邮件中提取验证链接');

    // 6. 验证 + 创建组织
    await pioneer.verifyEmail(page, verifyLink, mailbox.prefix);
    console.log(`  ✓ 邮箱已验证，组织已创建`);

    // 7. 创建 API key
    const apiKey = await pioneer.createApiKey(page, config.pioneer.defaultApiKeyName);
    console.log(`  ✓ API key：${apiKey.slice(0, 20)}…`);

    return { email: mailbox.address, password: PASSWORD, api_key: apiKey };
  } catch (err) {
    keepBrowserOpen = Boolean(opts.headed && opts.keepBrowserOnError);
    // 失败时截屏便于定位
    try {
      const shotPath = path.resolve(`failed-${Date.now()}.png`);
      await page.screenshot({ path: shotPath, fullPage: true });
      console.error(`  📸 失败截图：${shotPath}`);
      console.error(`  📍 当前 URL：${page.url()}`);
      const bodyText = await page.evaluate(() => (
        document.body?.innerText || ''
      ).replace(/\s+/g, ' ').trim().slice(0, 800)).catch(() => '');
      if (bodyText) {
        console.error(`  🧾 页面片段：${bodyText}`);
      }
      if (pageErrors.length) {
        console.error(`  🧨 pageerror：\n${pageErrors.join('\n')}`);
      }
    } catch {}
    if (keepBrowserOpen) {
      console.error('  ⏸ 已保留浏览器现场，按 Ctrl+C 结束进程。');
      await new Promise(() => {});
    }
    throw err;
  } finally {
    if (!keepBrowserOpen) {
      await context.close();
      await browser.close();
    }
  }
}

async function main() {
  const program = new Command();
  program
    .option('--count <n>', '注册账号数量', '1')
    .option('--headless', '后台运行（无浏览器窗口，仅在不需要 CAPTCHA 时可用）', false)
    .option('--keep-browser-on-error', '失败时保留浏览器现场，便于人工排查', false)
    .option('--output <file>', 'CSV 输出文件', config.files.defaultOutputCsv)
    .option('--mail-timeout <sec>', '等待邮件超时秒数', String(config.batch.mailTimeoutSec))
    .option('--delay-min <sec>', '账号间最小延时秒', String(config.batch.delayMinSec))
    .option('--delay-max <sec>', '账号间最大延时秒', String(config.batch.delayMaxSec))
    .option('--rate-limit-wait <sec>', '遇到注册限流后的冷却秒数', String(config.batch.rateLimitWaitSec))
    .option('--max-rate-limit-retries <n>', '遇到注册限流时的最大重试次数', String(config.batch.maxRateLimitRetries))
    .parse(process.argv);

  const opts = program.opts();
  const count = Math.max(1, parseInt(opts.count, 10));
  const mailTimeoutMs = Math.max(10, parseInt(opts.mailTimeout, 10)) * 1000;
  const delayMin = Math.max(0, parseInt(opts.delayMin, 10));
  const delayMax = Math.max(delayMin, parseInt(opts.delayMax, 10));
  const rateLimitWaitMs = Math.max(10, parseInt(opts.rateLimitWait, 10)) * 1000;
  const maxRateLimitRetries = Math.max(0, parseInt(opts.maxRateLimitRetries, 10));
  const headed = !opts.headless;  // 默认 headed（Pioneer 有 hCaptcha 需要人工点击）

  console.log(`▶ 批量注册：${count} 个账号 | 浏览器=${headed ? 'headed' : 'headless'} | 输出=${opts.output}`);
  console.log(`   工作流（每个账号）：`);
  console.log(`     ① 脚本自动创建临时邮箱并提交注册`);
  console.log(`     ② 图形验证弹出（hCaptcha 或 Turnstile 随机）→ 请人工完成`);
  console.log(`     ③ 通过后脚本自动接管：读邮件、激活账号、创建组织、创建 API key、写 CSV`);

  let okCount = 0;
  let failCount = 0;

  for (let i = 0; i < count; i++) {
    console.log(`\n=== [${i + 1}/${count}] ===`);
    const startedAt = Date.now();
    let rateLimitRetryCount = 0;

    while (true) {
      try {
        const row = await registerOne({ mailTimeoutMs, headed, keepBrowserOnError: opts.keepBrowserOnError });
        csv.append(opts.output, row);
        okCount++;
        const sec = ((Date.now() - startedAt) / 1000).toFixed(1);
        console.log(`  ✅ 完成：${row.email}（耗时 ${sec}s）`);
        break;
      } catch (err) {
        if (err && err.code === 'RATE_LIMITED' && rateLimitRetryCount < maxRateLimitRetries) {
          rateLimitRetryCount++;
          const waitSec = Math.floor(rateLimitWaitMs / 1000);
          console.error(`  ⛔ 注册限流：${err.message}`);
          console.error(`  🔁 第 ${rateLimitRetryCount}/${maxRateLimitRetries} 次冷却重试，等待 ${waitSec}s 后重试当前账号序号`);
          await new Promise(r => setTimeout(r, rateLimitWaitMs));
          continue;
        }

        failCount++;
        const msg = err && err.message ? err.message : String(err);
        console.error(`  ❌ 失败：${msg}`);
        fs.appendFileSync(FAILED_LOG, `${new Date().toISOString()}\t${msg}\n`, 'utf8');
        break;
      }
    }

    // 账号间随机延时（除最后一个）
    if (i < count - 1 && delayMax > 0) {
      const wait = Math.floor(delayMin + Math.random() * (delayMax - delayMin + 1));
      console.log(`  ⏳ 等待 ${wait}s 后继续…`);
      await new Promise(r => setTimeout(r, wait * 1000));
    }
  }

  console.log(`\n▶ 完成：成功 ${okCount} / 失败 ${failCount} | 结果写入 ${path.resolve(opts.output)}`);
  if (failCount > 0) {
    console.log(`  失败详情见 ${FAILED_LOG}`);
    process.exitCode = 1;
  }
}

main().catch(err => {
  console.error('致命错误：', err);
  process.exit(1);
});

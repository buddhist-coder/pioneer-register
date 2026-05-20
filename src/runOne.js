/**
 * 阶段 1 探路脚本：
 *   1. 创建临时邮箱
 *   2. 在 Pioneer 完成 Sign up
 *   3. 等待邮件，打印邮件主题/正文/链接（人工观察验证机制）
 *   4. 打开浏览器停留，由人工或 AI 继续探索 API key 创建页面，记录 selector
 */

const { chromium } = require('playwright');
const { Command } = require('commander');
const config = require('./config');
const tempMail = require('./tempMail');
const pioneer = require('./pioneer');

const PASSWORD = config.auth.defaultPassword;

async function main() {
  const program = new Command();
  program
    .option('--headless', '无头模式（默认有头）', false)
    .option('--prefix <prefix>', '指定邮箱前缀（默认随机）')
    .option('--mail-timeout <sec>', '等待邮件超时秒数', String(config.batch.mailTimeoutSec))
    .parse(process.argv);
  const opts = program.opts();

  console.log('[1/4] 创建临时邮箱…');
  const mailbox = await tempMail.createMailbox(opts.prefix);
  console.log(`     邮箱：${mailbox.address}`);
  console.log(`     JWT  ：${mailbox.jwt.slice(0, 40)}…`);

  console.log('[2/4] 启动浏览器并提交 Sign up…');
  const browser = await chromium.launch({ headless: !!opts.headless });
  const context = await browser.newContext({
    viewport: config.browser.viewport,
  });
  const page = await context.newPage();

  try {
    await pioneer.signUp(page, mailbox.address, PASSWORD);
    console.log(`     已提交注册：${mailbox.address}`);

    console.log('[3/4] 等待验证邮件…');
    const mail = await tempMail.waitForMail(mailbox.jwt, {
      timeoutMs: Number(opts.mailTimeout) * 1000
    });
    console.log('     收到邮件：');
    console.log('     subject :', mail.subject);
    console.log('     from    :', mail.source || mail.from);
    console.log('     正文片段:', String(mail.text || mail.message || mail.raw || '').slice(0, 800));

    const linkRegex = /https?:\/\/[^\s"'<>]+/g;
    const haystack = `${mail.text || ''}\n${mail.html || mail.message || mail.raw || ''}`;
    const links = haystack.match(linkRegex) || [];
    console.log('     提取链接：');
    links.forEach((l, i) => console.log(`       [${i}] ${l}`));

    console.log('[4/4] 浏览器保持打开，请在窗口中手动完成验证并探索 API key 创建页面。');
    console.log('     完成后按 Ctrl+C 关闭。');
    // 永久挂起，等待人工 Ctrl+C
    await new Promise(() => {});
  } catch (err) {
    console.error('错误：', err);
    process.exitCode = 1;
  } finally {
    // 仅在非阻塞退出时（如出错）才关闭浏览器；正常情况由 Ctrl+C 触发进程结束
  }
}

main();

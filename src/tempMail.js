/**
 * 临时邮箱客户端：对接配置中的邮箱服务
 * 服务地址与鉴权信息见配置文件
 */

const config = require('./config');

const API_BASE = String(config.tempMail.apiBase || '').replace(/\/(?:admin|api)\/?$/, '').replace(/\/$/, '');
const DOMAIN = config.tempMail.domain;
const ADMIN_PASSWORD = config.tempMail.adminPassword;
const SITE_PASSWORD = config.tempMail.sitePassword;

function buildHeaders(extraHeaders = {}) {
  const headers = {
    'x-lang': 'zh',
    'accept': 'application/json, text/plain, */*',
    ...extraHeaders
  };

  if (SITE_PASSWORD) {
    headers['x-custom-auth'] = SITE_PASSWORD;
  }

  return headers;
}

/**
 * 生成 32 位 hex 指纹，模拟前端浏览器指纹库
 */
function generateFingerprint() {
  const chars = '0123456789abcdef';
  let result = '';
  for (let i = 0; i < 32; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

/**
 * 生成 8 位随机小写字母数字前缀
 */
function randomPrefix(len = config.tempMail.defaultPrefixLength) {
  const chars = 'abcdefghijklmnopqrstuvwxyz0123456789';
  let result = '';
  for (let i = 0; i < len; i++) {
    result += chars[Math.floor(Math.random() * chars.length)];
  }
  return result;
}

/**
 * 创建新邮箱
 * @param {string} [prefix] 邮箱前缀，省略则随机生成
 * @returns {Promise<{address: string, jwt: string, addressId: number, prefix: string}>}
 */
async function createMailbox(prefix = randomPrefix()) {
  if (!ADMIN_PASSWORD) {
    throw new Error('缺少 tempMail.adminPassword 配置');
  }

  const res = await fetch(`${API_BASE}/admin/new_address`, {
    method: 'POST',
    headers: buildHeaders({
      'content-type': 'application/json',
      'x-admin-auth': ADMIN_PASSWORD,
      'x-fingerprint': generateFingerprint(),
    }),
    body: JSON.stringify({
      enablePrefix: true,
      name: prefix,
      domain: DOMAIN
    })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`创建邮箱失败 (${res.status}): ${text}`);
  }
  const data = await res.json();
  return {
    address: data.address,
    jwt: data.jwt,
    addressId: data.address_id,
    prefix
  };
}

/**
 * 拉取邮件列表（最近 20 封）
 */
async function listMails(jwt) {
  const res = await fetch(`${API_BASE}/api/mails?limit=20&offset=0`, {
    headers: buildHeaders({
      'authorization': `Bearer ${jwt}`,
    })
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(`拉取邮件列表失败 (${res.status}): ${text}`);
  }
  return res.json();
}

/**
 * 等待新邮件，返回符合匹配条件的第一封邮件
 * @param {string} jwt
 * @param {object} opts
 * @param {RegExp|((mail:any)=>boolean)} [opts.match] 匹配函数或正则（应用于主题+正文）
 * @param {number} [opts.timeoutMs] 总超时（默认 90 秒）
 * @param {number} [opts.intervalMs] 轮询间隔（默认 3 秒）
 * @returns {Promise<any>} 命中的邮件对象
 */
async function waitForMail(jwt, opts = {}) {
  const timeoutMs = opts.timeoutMs ?? 90_000;
  const intervalMs = opts.intervalMs ?? config.tempMail.pollIntervalMs;
  const matcher = opts.match;
  const deadline = Date.now() + timeoutMs;

  while (Date.now() < deadline) {
    let payload;
    try {
      payload = await listMails(jwt);
    } catch (e) {
      // 忽略瞬时错误，下次重试
    }
    const mails = Array.isArray(payload) ? payload : (payload?.results || payload?.mails || []);
    for (const mail of mails) {
      const haystack = `${mail.subject || ''}\n${mail.text || ''}\n${mail.html || mail.message || mail.raw || ''}`;
      if (!matcher) return mail;
      if (matcher instanceof RegExp ? matcher.test(haystack) : matcher(mail)) {
        return mail;
      }
    }
    await new Promise(r => setTimeout(r, intervalMs));
  }
  throw new Error(`等待邮件超时（${timeoutMs}ms）`);
}

/**
 * 从邮件正文中提取首个匹配的链接
 */
function extractLink(mail, urlRegex) {
  const haystack = `${mail.text || ''}\n${mail.html || mail.message || mail.raw || ''}`;
  const m = haystack.match(urlRegex);
  return m ? m[0] : null;
}

/**
 * 解码 quoted-printable 邮件正文，去掉 =\n 软换行和 =3D / =2F / =2E 等编码字符
 */
function decodeQuotedPrintable(raw) {
  return raw
    .replace(/=\r?\n/g, '')
    .replace(/=3D/gi, '=')
    .replace(/=2F/gi, '/')
    .replace(/=2E/gi, '.')
    .replace(/=3F/gi, '?')
    .replace(/=26/gi, '&');
}

/**
 * 从 Pioneer "Confirm Your Pioneer Account" 邮件中提取验证链接
 * 优先匹配 cta-button 的 href，回退到第一个非 favicon 的 sendgrid 链接
 */
function extractPioneerVerifyLink(mail) {
  const raw = mail.raw || mail.message || mail.html || '';
  const decoded = decodeQuotedPrintable(raw);
  // 优先：cta-button 锚点
  const ctaMatch = decoded.match(/<a[^>]*href="([^"]+)"[^>]*class="cta-button"/i)
    || decoded.match(/<a[^>]*class="cta-button"[^>]*href="([^"]+)"/i);
  if (ctaMatch) return ctaMatch[1];
  // 回退：第一个 sendgrid /ls/click 链接（排除 favicon、wf/open 追踪像素）
  const links = decoded.match(/https?:\/\/[^\s"'<>]+/g) || [];
  for (const l of links) {
    if (/favicon/.test(l)) continue;
    if (/\/wf\/open/.test(l)) continue;
    return l;
  }
  return null;
}

module.exports = {
  API_BASE,
  DOMAIN,
  randomPrefix,
  createMailbox,
  listMails,
  waitForMail,
  extractLink,
  decodeQuotedPrintable,
  extractPioneerVerifyLink
};

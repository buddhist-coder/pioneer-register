/**
 * CSV 追加写入工具
 * 列：email, password, api_key
 */

const fs = require('fs');
const path = require('path');

const HEADER = 'email,password,api_key\n';

/**
 * 把字段转义为合法的 CSV 字段
 * 含逗号/引号/换行的字段用双引号包裹并把内部 " 转成 ""
 */
function escapeField(v) {
  const s = String(v ?? '');
  if (/[",\n\r]/.test(s)) {
    return `"${s.replace(/"/g, '""')}"`;
  }
  return s;
}

/**
 * 追加一行到 CSV，文件不存在则先写表头
 */
function append(filePath, row) {
  const abs = path.resolve(filePath);
  const exists = fs.existsSync(abs);
  if (!exists) {
    fs.writeFileSync(abs, HEADER, 'utf8');
  }
  const line = [row.email, row.password, row.api_key].map(escapeField).join(',') + '\n';
  fs.appendFileSync(abs, line, 'utf8');
}

module.exports = { append, escapeField, HEADER };

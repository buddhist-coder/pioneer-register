/**
 * 把注册脚本生成的 CSV 账号文件转换为 sub2api 可导入的 JSON 文件。
 * 仅替换模板 accounts 中每个账号的 name 和 credentials.api_key，其他字段保持模板不变。
 */

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { Command } = require('commander');
const config = require('./config');

function parseCsv(content) {
  const rows = [];
  let currentField = '';
  let currentRow = [];
  let inQuotes = false;

  for (let i = 0; i < content.length; i++) {
    const char = content[i];
    const next = content[i + 1];

    if (char === '"') {
      if (inQuotes && next === '"') {
        currentField += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }

    if (char === ',' && !inQuotes) {
      currentRow.push(currentField);
      currentField = '';
      continue;
    }

    if ((char === '\n' || char === '\r') && !inQuotes) {
      if (char === '\r' && next === '\n') i++;
      currentRow.push(currentField);
      currentField = '';
      if (currentRow.some(field => field.length > 0)) {
        rows.push(currentRow);
      }
      currentRow = [];
      continue;
    }

    currentField += char;
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    if (currentRow.some(field => field.length > 0)) {
      rows.push(currentRow);
    }
  }

  return rows;
}

function readAccountsFromCsv(csvPath) {
  const content = fs.readFileSync(csvPath, 'utf8');
  const rows = parseCsv(content);
  if (rows.length < 2) {
    throw new Error('CSV 文件没有可用账号行');
  }

  const headers = rows[0].map(x => x.trim());
  const apiKeyIndex = headers.indexOf('api_key');
  if (apiKeyIndex === -1) {
    throw new Error('CSV 文件缺少 api_key 列');
  }

  return rows.slice(1)
    .filter(row => row.some(field => String(field || '').trim() !== ''))
    .map(row => ({
      api_key: String(row[apiKeyIndex] || '').trim(),
    }))
    .filter(row => row.api_key);
}

function randomSuffix(length = 8) {
  return crypto.randomBytes(length)
    .toString('base64url')
    .toLowerCase()
    .replace(/[^a-z0-9]/g, '')
    .slice(0, length);
}

function buildOutputJson(template, accounts, prefix) {
  if (!template || typeof template !== 'object') {
    throw new Error('模板 JSON 格式无效');
  }
  if (!Array.isArray(template.accounts) || template.accounts.length === 0) {
    throw new Error('模板 JSON 缺少 accounts[0] 蓝本');
  }

  const accountTemplate = template.accounts[0];
  return {
    ...template,
    accounts: accounts.map(account => {
      const cloned = JSON.parse(JSON.stringify(accountTemplate));
      cloned.name = `${prefix}${randomSuffix()}`;
      if (!cloned.credentials || typeof cloned.credentials !== 'object') {
        throw new Error('模板 accounts[0] 缺少 credentials 对象');
      }
      cloned.credentials.api_key = account.api_key;
      return cloned;
    }),
  };
}

function main() {
  const program = new Command();
  program
    .requiredOption('--csv <file>', '注册脚本生成的 CSV 文件')
    .option('--template <file>', 'JSON 模板文件', config.files.sub2apiTemplate)
    .option('--output <file>', '输出 JSON 文件')
    .option('--name-prefix <prefix>', '生成的账号名前缀', config.sub2api.namePrefix)
    .parse(process.argv);

  const opts = program.opts();
  const csvPath = path.resolve(opts.csv);
  const templatePath = path.resolve(opts.template);
  const outputPath = path.resolve(
    opts.output || `${path.basename(csvPath, path.extname(csvPath))}-sub2api.json`
  );

  const template = JSON.parse(fs.readFileSync(templatePath, 'utf8'));
  const accounts = readAccountsFromCsv(csvPath);
  const outputJson = buildOutputJson(template, accounts, opts.namePrefix);

  fs.writeFileSync(outputPath, JSON.stringify(outputJson, null, 2) + '\n', 'utf8');
  console.log(`已生成：${outputPath}`);
  console.log(`账号数：${outputJson.accounts.length}`);
}

if (require.main === module) {
  main();
}

module.exports = {
  buildOutputJson,
  parseCsv,
  randomSuffix,
  readAccountsFromCsv,
};

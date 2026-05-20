const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync } = require('node:child_process');

test('根据 CSV 和模板生成新的 sub2api 账号 JSON', () => {
  const tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'sub2api-build-test-'));
  const csvPath = path.join(tempDir, 'accounts.csv');
  const templatePath = path.join(tempDir, 'template.json');
  const outputPath = path.join(tempDir, 'output.json');

  fs.writeFileSync(
    csvPath,
    [
      'email,password,api_key',
      'a@example.com,password-1,pio_sk_first_key',
      'b@example.com,password-2,pio_sk_second_key',
    ].join('\n'),
    'utf8'
  );

  fs.writeFileSync(
    templatePath,
    JSON.stringify({
      exported_at: '2026-05-20T09:32:33Z',
      proxies: [],
      accounts: [
        {
          name: 'pioneer',
          platform: 'anthropic',
          type: 'apikey',
          credentials: {
            api_key: 'pio_sk_template',
            base_url: 'https://api.pioneer.ai',
            model_mapping: {
              'gpt-4.1': 'gpt-4.1',
            },
          },
          extra: {
            quota_limit: 200,
          },
          concurrency: 10,
          priority: 1,
          rate_multiplier: 1,
          auto_pause_on_expired: true,
        },
      ],
    }, null, 2),
    'utf8'
  );

  execFileSync(
    'node',
    [
      path.resolve(__dirname, '../src/buildSub2apiAccounts.js'),
      '--csv',
      csvPath,
      '--template',
      templatePath,
      '--output',
      outputPath,
    ],
    { stdio: 'pipe' }
  );

  const output = JSON.parse(fs.readFileSync(outputPath, 'utf8'));
  assert.equal(output.exported_at, '2026-05-20T09:32:33Z');
  assert.deepEqual(output.proxies, []);
  assert.equal(output.accounts.length, 2);

  assert.match(output.accounts[0].name, /^pionner-[a-z0-9]+$/);
  assert.match(output.accounts[1].name, /^pionner-[a-z0-9]+$/);
  assert.notEqual(output.accounts[0].name, output.accounts[1].name);

  assert.equal(output.accounts[0].credentials.api_key, 'pio_sk_first_key');
  assert.equal(output.accounts[1].credentials.api_key, 'pio_sk_second_key');

  assert.equal(output.accounts[0].platform, 'anthropic');
  assert.equal(output.accounts[0].type, 'apikey');
  assert.equal(output.accounts[0].credentials.base_url, 'https://api.pioneer.ai');
  assert.deepEqual(output.accounts[0].credentials.model_mapping, { 'gpt-4.1': 'gpt-4.1' });
  assert.deepEqual(output.accounts[0].extra, { quota_limit: 200 });
  assert.equal(output.accounts[0].concurrency, 10);
  assert.equal(output.accounts[0].priority, 1);
  assert.equal(output.accounts[0].rate_multiplier, 1);
  assert.equal(output.accounts[0].auto_pause_on_expired, true);
});

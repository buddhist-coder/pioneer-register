const test = require('node:test');
const assert = require('node:assert/strict');

const config = require('../src/config');

test('配置文件包含主流程所需关键字段', () => {
  assert.equal(typeof config.auth.defaultPassword, 'string');
  assert.equal(typeof config.tempMail.apiBase, 'string');
  assert.equal(typeof config.tempMail.domain, 'string');
  assert.equal(typeof config.pioneer.authUrl, 'string');
  assert.equal(typeof config.pioneer.apiKeysUrl, 'string');
  assert.equal(typeof config.files.defaultOutputCsv, 'string');
  assert.equal(typeof config.batch.mailTimeoutSec, 'number');
  assert.equal(typeof config.sub2api.namePrefix, 'string');
});

const test = require('node:test');
const assert = require('node:assert/strict');

const { detectSignUpOutcome, normalizePageText } = require('../src/pioneer');

test('normalizePageText 会统一大小写并折叠空白', () => {
  assert.equal(normalizePageText('  Check   Your\nEmail  '), 'check your email');
});

test('detectSignUpOutcome 能识别成功状态文案', () => {
  assert.equal(detectSignUpOutcome('Check your email'), 'success');
  assert.equal(detectSignUpOutcome('Confirmation email sent'), 'success');
  assert.equal(detectSignUpOutcome('Create your organization'), 'success');
});

test('detectSignUpOutcome 能识别限流状态文案', () => {
  assert.equal(detectSignUpOutcome('email rate limit exceeded'), 'rate_limit');
  assert.equal(detectSignUpOutcome('Too many requests, please try again later'), 'rate_limit');
});

test('detectSignUpOutcome 对无关文本返回 null', () => {
  assert.equal(detectSignUpOutcome('Solve the captcha to continue'), null);
});

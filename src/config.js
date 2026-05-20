const fs = require('fs');
const path = require('path');

const CONFIG_PATH = path.resolve(__dirname, '../config.json');
const LOCAL_CONFIG_PATH = path.resolve(__dirname, '../config.local.json');

function isPlainObject(value) {
  return value && typeof value === 'object' && !Array.isArray(value);
}

function mergeConfig(base, override) {
  if (!isPlainObject(base) || !isPlainObject(override)) {
    return override;
  }

  const merged = { ...base };
  for (const [key, value] of Object.entries(override)) {
    merged[key] = isPlainObject(value) && isPlainObject(base[key])
      ? mergeConfig(base[key], value)
      : value;
  }
  return merged;
}

function readJson(filePath) {
  return JSON.parse(fs.readFileSync(filePath, 'utf8'));
}

function loadConfig() {
  if (!fs.existsSync(CONFIG_PATH)) {
    throw new Error(`缺少配置文件：${CONFIG_PATH}`);
  }

  const baseConfig = readJson(CONFIG_PATH);
  if (!fs.existsSync(LOCAL_CONFIG_PATH)) {
    return baseConfig;
  }

  return mergeConfig(baseConfig, readJson(LOCAL_CONFIG_PATH));
}

module.exports = loadConfig();

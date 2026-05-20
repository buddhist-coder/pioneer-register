# Repository Guidelines

## 项目结构与模块组织
这是一个单包 Node.js CLI 项目。核心代码都在 `src/`：`index.js` 是批量注册入口，`runOne.js` 用于单账号探路调试，`tempMail.js` 封装临时邮箱 API，`pioneer.js` 负责 Playwright 自动化，`csvWriter.js` 负责 CSV 追加写入。根目录保留 `README.md`、`package.json` 和运行产物；`accounts.csv`、`failed.log`、`failed-*.png` 属于输出文件，不应作为源码修改目标。

## 构建、测试与开发命令
先安装依赖与浏览器：

```bash
npm install
npx playwright install chromium
```

本地运行主流程用 `npm start -- --count 1`，等价于 `node src/index.js --count 1`。调试注册与邮件链路时用 `npm run explore`。当前仓库没有正式的 `build`、`lint` 或 `test` script；提交前至少运行 `node --check src/index.js`，必要时对其余 `src/*.js` 逐个执行语法检查。

## 代码风格与命名约定
项目使用 CommonJS 与 Node.js 18+ 运行时。现有代码采用 2 空格缩进、分号结尾、`camelCase` 函数名和语义化文件名。新增模块优先保持“单文件单职责”，例如把浏览器流程放在 `pioneer.js`，把纯工具函数放在独立文件。日志、注释和命令帮助文本以中文为主，避免混用多套表达风格。

## 测试指南
当前未发现 `tests/` 目录，也没有 Jest、Vitest 或 Playwright Test 配置。对行为变更请采用两层验证：先做 `node --check` 语法检查，再执行一次最小手工回归，例如 `node src/index.js --count 1 --output /tmp/accounts.csv`，重点确认邮箱创建、人工验证码接管和 CSV 写入路径未被破坏。

## 提交与 Pull Request 约定
当前工作区未包含 `.git` 历史，无法归纳既有提交风格；建议从现在开始使用 Conventional Commits，例如 `feat: add retry flag`、`fix: handle missing verification mail`。PR 说明应包含变更目的、手工验证步骤、涉及的命令，以及 UI 或流程变化对应的截图；如果修改了注册流程，也请标明是否影响 `accounts.csv`、`failed.log` 或截图产物。

## 安全与配置提示
不要提交真实账号、API key、`accounts.csv`、失败日志或故障截图。涉及外部站点自动化时，优先复用 `README.md` 中现有流程，不要擅自加入 stealth、打码服务或未审查的第三方凭据。

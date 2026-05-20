# Pioneer AI 自动注册脚本

批量在 [Pioneer AI](https://agent.pioneer.ai/) 注册账号，自动完成"创建临时邮箱 → 提交注册 → 邮箱激活 → 创建组织 → 生成 API key → 写入 CSV"全流程。

> ⚠️ **图形验证（hCaptcha / Turnstile）必须人工完成**，其余步骤全自动。

---

## 工作流

```
脚本: 通过已配置的邮箱服务创建临时邮箱
   │
脚本: 启动 Chrome → 打开 Pioneer 注册页 → 填邮箱/密码 → 点 Create account
   │
人工: 完成图形验证（hCaptcha 全屏或 Turnstile，随机弹出其一）
   │
脚本: 自动读邮件 → 提取确认链接 → 激活 → 创建组织
   │
脚本: 进 Settings → API Keys → Create key (Never 过期) → Reveal → 读 key
   │
脚本: 追加写入 accounts.csv
```

输出 CSV 格式：

```csv
email,password,api_key
tmpxxxx@example.com,1qaz@WSX#EDC,pio_sk_xxx-xxx-xxx_xxx
```

---

## 安装

```bash
npm install
npx playwright install chromium
```

依赖：`playwright`、`commander`、Node.js 18+（内置 `fetch`）。

---

## 配置文件

根目录的 `config.json` 是可提交的安全模板；如果要填写私有邮箱服务地址、域名、管理员口令等敏感配置，建议写到本地 `config.local.json`，脚本会优先用它覆盖同名字段，且该文件已在 `.gitignore` 中排除。当前主要配置项有：

- `auth.defaultPassword`：注册时使用的通用密码
- `tempMail.apiBase` / `tempMail.adminPassword` / `tempMail.domain`：临时邮箱后端、管理员密码与域名配置
- `pioneer.authUrl` / `pioneer.apiKeysUrl` / `pioneer.defaultApiKeyName`：Pioneer 站点与默认 key 名称
- `browser.viewport`：浏览器窗口尺寸
- `batch.*`：批量注册的默认超时、间隔、限流重试参数
- `files.*`：默认 CSV 输出文件、失败日志文件、sub2api 模板文件
- `sub2api.namePrefix`：导出 sub2api JSON 时的账号名前缀

需要改邮箱配置或通用密码时，优先在 `config.local.json` 里覆盖；如果只是更新公开的默认模板，再改 `config.json`。

`tempMail` 相关字段说明：
- `tempMail.apiBase`：邮箱服务基础地址，填写服务根地址即可。
- `tempMail.adminPassword`：邮箱服务管理口令。
- `tempMail.domain`：脚本创建邮箱时使用的域名。

如果你还没有自己的私有邮箱服务，可参考临时邮箱官方《快速开始》文档自建：
- https://temp-mail-docs.awsl.uk/zh/guide/quick-start
- 文档包含域名准备、Cloudflare Email Routing，以及 Worker / Pages 部署等步骤。

---

## 使用

```bash
# 注册 1 个账号
node src/index.js --count 1

# 批量注册 5 个，写入指定文件
node src/index.js --count 5 --output my_accounts.csv

# 无头模式（仅在不会触发图形验证时可用，几乎不可能成功）
node src/index.js --count 1 --headless

# 把注册结果 CSV 转成新的 sub2api JSON 文件
node src/buildSub2apiAccounts.js --csv accounts.csv --output pioneer-sub2api.json
```

### 参数

| 参数 | 默认值 | 说明 |
|----|----|----|
| `--count <n>` | `1` | 注册账号数量 |
| `--headless` | 关闭 | 后台运行（默认 headed，因为需要人工过验证码） |
| `--keep-browser-on-error` | 关闭 | 失败时保留浏览器现场，便于人工排查 |
| `--output <file>` | `accounts.csv` | CSV 输出文件 |
| `--mail-timeout <sec>` | `120` | 等待验证邮件的超时秒数 |
| `--delay-min <sec>` | `5` | 账号间最小延时秒 |
| `--delay-max <sec>` | `15` | 账号间最大延时秒 |
| `--rate-limit-wait <sec>` | `180` | 遇到 `email rate limit exceeded` 时的冷却秒数 |
| `--max-rate-limit-retries <n>` | `3` | 遇到注册限流时重试当前账号序号的最大次数 |

---

## CSV 转 sub2api JSON

如果你要把生成的 `accounts.csv` 转成新的 sub2api 账号文件，可执行：

```bash
node src/buildSub2apiAccounts.js \
  --csv accounts.csv \
  --template sub2api-account.json \
  --output pioneer-sub2api.json
```

脚本会以 `sub2api-account.json` 里的 `accounts[0]` 为蓝本，按 CSV 每一行复制生成一个新账号，只替换：
- `accounts[i].name` → `pionner-随机字符`
- `accounts[i].credentials.api_key` → CSV 里的 `api_key`

其余字段保持模板不变。

---

## 交流群

当前流程还**没有做到完全自动化**，尤其图形验证（hCaptcha / Turnstile）仍需要人工参与。如果你有更稳的方案、想补充脚本能力，或者只是想交流使用情况，欢迎进群讨论。

![交流群二维码](./wechat.png)

> 当前仓库内这张二维码图片按图片文字说明仅在 **2026 年 5 月 27 日前** 有效；失效后请更新根目录的 `wechat.png`。

---

## 已实现的功能

### ✅ 临时邮箱自动化
- 通过已配置的邮箱服务自动创建邮箱
- 邮箱格式 `tmp{8位随机}@example.com`
- 自动轮询收件箱并拉取验证邮件
- 解析 quoted-printable 编码的 MIME 正文
- 从邮件 HTML 提取 `<a class="cta-button">` 中的确认链接（支持 sendgrid 跳转链接）

### ✅ Pioneer 注册自动化
- 自动导航：`Continue with Email` → `Sign up` → 填邮箱/密码
- 密码强度校验自动通过（默认密码来自 `config.json`，当前默认值满足大写+小写+数字+符号+≥8 位）
- 点击 `Create account` 触发注册

### ✅ 邮箱激活
- 自动访问邮件中的确认链接（跳转 → `agent.pioneer.ai`）
- 自动填写并提交 "Create your organization" 对话框（用邮箱前缀作为组织名）

### ✅ API key 创建
- 自动进 `Settings → API Keys → Create key`
- Key name 默认值来自 `config.json`
- 过期时间选 `Never`（永不过期）
- 自动点 `Reveal` 并从 DOM 读取完整 `pio_sk_...` 字符串

### ✅ CSV 输出
- 追加写入模式（多次运行不会覆盖）
- 自动写表头
- 含特殊字符（逗号/引号/换行）的字段自动按 CSV 规范转义

### ✅ 容错与可观察
- 单账号失败自动记录到 `failed.log`，不影响后续账号
- 失败时自动截屏到 `failed-{timestamp}.png` 便于排查
- 账号间随机延时（5~15 秒）降低限流风险
- 遇到 `email rate limit exceeded` 会提前识别，并按配置冷却后重试当前账号序号
- 控制台分步骤日志（创建邮箱 / 提交注册 / 收到邮件 / 激活 / API key）

---

## 未实现 / 已知限制

### ❌ 图形验证全自动通过
- Pioneer 注册有 **hCaptcha**（sitekey `c646a2ec-0a3e-415c-affe-c502978ede9c`）和 **Cloudflare Turnstile** 两种验证，**随机弹出其中一种**
- 实测：`channel: 'chrome' + 反检测注入` 反而让 hCaptcha widget 拒绝渲染，导致 React 调 `widget.execute()` 时崩溃（白屏）
- **当前方案**：用 Playwright 内置 chromium，不加任何反检测脚本，让验证 widget 正常显示，由用户手动过验证
- **未做**：
  - 集成 2captcha / anti-captcha 等付费打码服务
  - puppeteer-extra-plugin-stealth 等深度反指纹方案
  - rebrowser-patches 等 CDP 隐身补丁

### ❌ 真正的"批量无人值守"
- 由于上一条，每个账号都需要人工点一次（或多次）验证
- 真正无人值守需要集成打码服务

### ❌ 并发
- 当前**串行**执行（避免触发风控 + 简化交互式验证流程）
- 没有实现并发模式

### ❌ 重试机制
- 单账号失败仅记录到 `failed.log`，没有 `--retry-failed` 自动重跑

### ❌ 邮箱用户名/密码个性化
- 当前仍使用统一密码，但已可通过 `config.json` 修改
- 邮箱前缀只支持随机生成，不支持指定模板

### ❌ API key 个性化
- Key name 当前仍为统一默认值，但已可通过 `config.json` 修改
- 过期时间固定为 `Never`

---

## 文件结构

```
.
├── package.json
├── README.md
├── .gitignore
├── src/
│   ├── tempMail.js      # 临时邮箱客户端：createMailbox / waitForMail / extractPioneerVerifyLink
│   ├── pioneer.js       # Pioneer 浏览器自动化：signUp / verifyEmail / createApiKey
│   ├── csvWriter.js     # CSV 追加写入工具
│   ├── runOne.js        # 探路脚本（开发期用，跑单账号并打印邮件正文）
│   └── index.js         # 主入口（批量注册 CLI）
├── accounts.csv         # 输出（gitignored）
├── failed.log           # 失败日志（gitignored）
└── failed-*.png         # 失败截屏（gitignored）
```

---

## 关键技术决策

| 决策 | 原因 |
|----|----|
| Node.js + Playwright | JS 生态最成熟的浏览器自动化，对动态页面友好 |
| 默认 headed | 必须人工过图形验证 |
| 串行 | 验证码需要人工操作，并发反而乱 |
| 临时邮箱用 API 直连（不走浏览器） | 比开两个浏览器轻量、可靠 |
| 用 Playwright 内置 chromium | 实测此配置下图形验证 widget 能正常渲染 |
| 不加 stealth 注入 | stealth 注入会破坏 React 初始化和 hCaptcha widget |
| 邮箱前缀随机 8 位 | 避免冲突，无需维护序号状态 |

---

## 调试入口

如果想单步观察某个账号的全流程（含邮件正文打印），用：

```bash
node src/runOne.js
```

会跑完邮箱创建 + 注册提交 + 等待邮件 + 打印链接，然后挂起浏览器等你手动探索后续页面（按 Ctrl+C 退出）。

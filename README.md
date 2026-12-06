# 港策通

港策通帮助计划来港读书、毕业留港、来港工作或办理港澳通行证及签注的人，核对政策条件、查找官方要求和办理经验，并把下一步加入个人计划。

**在线体验（免费试用）**：<https://gangcetong.app.workbuddy.host/?sharecode=6ORLC47B4P>

[产品说明计划书](docs/PRD.md)

> **免费试用，禁止商用。** 本项目以 [PolyForm Noncommercial License 1.0.0](LICENSE) 发布：可自由阅读、使用、修改、分享，**不得用于任何商业目的**。商业授权请在本仓库开 Issue 联系作者。

## 功能

- **三步政策匹配**。选择一个或多个目标、填写个人情况，再核对匹配结果。规则引擎逐项标注「已满足／待确认／未满足」，政策详情提供判断依据和官方链接。
- **看山 AI 助手**。把一段个人描述整理成待复核的问卷答案，也可以结合当前路线、核对结果和经验来源进行流式问答。
- **相似经历与办事指南**。按政策或办理事项查看经验关键词、知乎原帖和官方指引。办事指南可单独浏览，事项可以直接加入计划。
- **我的计划**。按路线管理待办、截止日期和注释，查看最近动态。配置提醒中继后，用户可启用截止提醒。
- **Outlook 邮件更新**。只读同步补件、面试或改期等通知，用户确认后将建议写入计划。
- **使用导览**。用示例资料体验匹配、政策详情、个人计划和邮件确认流程。首页可进入导览，也可直接打开 `/tour`。

资格核对结果由服务端规则引擎生成。AI 可辅助整理用户输入和解释核对结果。

## 界面截图

截图来自本地生产构建。政策详情和我的计划使用导览的示例资料。

![港策通首页](docs/screenshots/home.png)

| 政策详情 | 我的计划 |
| --- | --- |
| ![来港就读政策详情](docs/screenshots/policy-detail.png) | ![个人计划与准备清单](docs/screenshots/plan.png) |

## 收录政策

| 政策 | 类别 |
| --- | --- |
| 来港就读签证／进入许可 | 学习 |
| 非本地毕业生留港／回港就业安排（IANG） | 毕业留港 |
| 一般就业政策（GEP） | 来港工作 |
| 输入内地人才计划（ASMTP） | 来港工作 |
| 高端人才通行证计划（TTPS A/B/C） | 人才入境 |

每条政策在 `server/policies.js` 中标注核对日期（`verifiedOn`）与官方 `source` 链接。**政策会变，上线或使用前请重新核对入境处原文。**

## 快速开始

需要 Node.js 20.12+。

```bash
npm ci
npm run dev          # 打开 http://localhost:3001（页面与 /api 同端口）
```

生产模式：

```bash
npm run build        # 构建 dist/，同时生成 brotli/gzip 预压缩文件
npm start            # 读取 dist/，默认监听 0.0.0.0:3000
npm run start:local  # 先构建，再在本地 3001 运行生产版本
npm test             # 规则匹配、计划、邮件、提醒及静态资源测试
```

`npm run dev` 将 Express 挂进 Vite，页面和 API 共用 `localhost:3001`。修改服务端代码后重启进程。生产构建先发布资源，再替换 HTML，旧哈希文件保留给已经打开的页面。`/api/health` 返回进程启动时间、服务端版本和当前前端入口文件，可用来验收更新。

## 环境变量

| 变量 | 说明 |
| --- | --- |
| `PORT` | `npm start` 的监听端口，默认 `3000`。开发和本地生产验收命令固定使用 3001 |
| `HOST` | 监听地址，默认 `0.0.0.0`；只允许本机访问可设 `127.0.0.1` |
| `GCT_DATA_DIR` | 会话数据目录，默认使用项目下的 `data/` |
| `ZHIHU_ACCESS_SECRET` | 知乎实时检索凭据，仅服务端使用。实时检索不可用时，相关路线可展示已有公开参考或官方指引 |
| `LLM_API_KEY`、`LLM_MODEL`、`LLM_BASE_URL` | 可选的服务端 OpenAI 兼容模型配置，`LLM_BASE_URL` 默认为 `https://api.openai.com/v1` |

见 `.env.example`。不要把任何密钥写进前端代码或提交进仓库。

### 截止日期提醒

在部署环境将 `REMINDER_WORKER_ENABLED` 设为 `1`，配置 `REMINDER_WEBHOOK_TOKEN`，以及邮件或企业微信渠道的 HTTPS 中继 URL 和逗号分隔的收件人白名单。每个会话数据目录只运行一个提醒进程。调度内置于生产服务，原先的 `REMINDER_SCHEDULER_URL` 无需配置。Vite 开发模式与导览不投递。

中继接收 JSON 格式的 `channel`、`recipient`、`date`、`timezone` 和 `message`，用请求头 `Authorization: Bearer …` 校验调用方，并用 `Idempotency-Key` 去重。中继可靠接收后才返回 2xx。服务端记录中继受理或失败，最终送达由中继负责。用户在「我的计划」同意后，服务按香港时间检查今天及明天到期的未完成待办。

### 接入 Outlook 只读同步

Outlook 接入使用 Microsoft Entra ID 免费版和 [Microsoft Graph 标准邮件接口](https://learn.microsoft.com/en-us/graph/api/user-list-messages?view=graph-rest-1.0)，无需绑定 Azure 计费订阅。待办建议在服务端通过关键词识别生成，无需调用外部模型。

1. 在 [Microsoft Entra 应用注册](https://learn.microsoft.com/en-us/graph/auth-register-app-v2) 创建应用，选择支持个人 Microsoft 帐户，平台选 **Web**。本地 3001 的重定向 URI 登记为 `http://localhost:3001/api/plan/email/outlook/callback`。部署时登记实际站点的 HTTPS 回调。
2. 在「API 权限」添加 Microsoft Graph 的**委托权限** `Mail.Read` 与 `User.Read`。在「证书和密码」创建客户端密码，复制 **Value（值）**。授权请求还会申请 `offline_access`，供后续用户手动同步时刷新令牌。
3. 把应用（客户端）ID、密码值、重定向 URI 放在服务端 `.env` 的 `OUTLOOK_CLIENT_ID`、`OUTLOOK_CLIENT_SECRET`、`OUTLOOK_REDIRECT_URI`。运行 `openssl rand -base64 32` 生成 `OUTLOOK_TOKEN_ENCRYPTION_KEY` 并妥善保存；更换该密钥后，旧连接需要重新授权。默认 `OUTLOOK_TENANT=consumers` 用于个人账号；只有注册的应用同时支持组织账号时才改为 `common`。
4. 重启服务后，在「我的计划 → 邮件更新」连接 Outlook。微软授权完成后自动同步一次，检查最近 30 天收件箱里最新的 10 封邮件，识别补件、面试、改期、收件和结果通知。用户核对原文片段并确认后才更新清单或时间线。之后可手动同步。

Outlook 访问令牌和刷新令牌只保存在服务端，且使用独立密钥加密。断开连接会删除本应用保存的令牌。公开部署请使用 HTTPS；当前的计划与邮箱连接仍按本应用的匿名会话保存，同一进程处理授权开始和回调。

## 目录结构

```
index.html              首屏静态骨架 + 启动看门狗（脚本加载失败会提示/重载）
src/
  App.jsx               首页、问卷、匹配结果与看山 AI 助手
  PolicyDetail.jsx      政策详情与相似经历
  Guides.jsx            办事指南
  Plan.jsx              个人计划和邮件更新
  lib/constants.js      步骤、选项、文案
  lib/api.js            请求层（超时、重试、可取消）
server/
  app.js                createApp()：路由与静态资源（生产 serveStatic:true，开发挂中间件）
  index.js              生产入口：createApp() + 监听 PORT/HOST
  policies.js           5 条政策的结构化事实库
  rules.js              三态规则引擎
  plan.js               待办、注释、时间线与邮件确认
  outlook.js            Outlook OAuth 与 Microsoft Graph 同步
  zhihu.js              知乎搜索、过滤与经验快照
shared/                 前后端共用的办事主题、经验来源与字段规则
scripts/
  build.js              构建与发布前端资源
  compress.js           构建产物预压缩
tests/                  规则引擎与接口测试
```

## AI 是怎么接的

前端通过 `/api/parse` 整理个人描述，通过 `/api/chat` 接收流式回答。服务端优先使用环境变量配置的 OpenAI 兼容模型，其次尝试 WorkBuddy 云 SDK。`shared/cloud-config.json` 中的 `publishableKey` 属于 WorkBuddy 公开应用配置，接入需符合云端鉴权要求。模型不可用时仍可手填问卷并查看规则匹配结果。

## 性能

- 首屏使用内联样式与静态骨架。React 运行时单独分包，政策详情、办事指南与我的计划按需加载。
- 静态资源带内容哈希，`immutable` 长缓存；HTML `no-store` 实时读取，不会因为旧 HTML 指向已下线的 hash 而出现「页面看着正常但按不动」。
- 生产环境按 `Accept-Encoding` 直出 brotli / gzip。

## 免责声明

本项目是**信息整理工具**，不构成法律意见，也不是入境处的官方查询渠道。结果显示的是基于已收录条件的初步筛选，**不等同于入境处审批结论**。最终申请资格与结果以香港入境事务处决定为准。作者不对依据本项目做出的任何决定负责。

## 许可

[PolyForm Noncommercial License 1.0.0](LICENSE)

- ✅ 个人学习、研究、自用；非营利组织内部使用；可修改、可分发
- ❌ 任何商业目的，包括但不限于：在公司内部用于商业运营、作为收费服务或 SaaS 提供、打包进商业产品、用于获客变现
- ❌ 不提供任何担保

需要商业授权请联系作者（本仓库 Issue）。

## 设计取舍：为什么不用 GoRules ZEN

GoRules ZEN 适合未来政策数量增长后的可视化决策表。本版的核心需求是逐项输出「已满足／未满足／待确认」并保留判定原因，用直接的三态规则函数更透明，也避免为小规模规则引入额外的原生运行时依赖。规则层（`server/rules.js`）可独立替换，不影响前端与接口契约。

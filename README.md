# 港策通 MVP

Node.js 20+。运行 `npm install`、`npm run dev`，打开终端显示的 Vite 地址。生产运行：`npm run build && npm start`，访问 `http://localhost:3001`。

规则匹配无需模型。可选 AI：复制 `.env.example` 为 `.env`，配置 `AI_API_KEY`、`AI_MODEL`，可替换 `AI_BASE_URL`（OpenAI 兼容 chat completions 接口）。不要将密钥写进前端或提交到仓库。

政策来源与规则位于 `server/policies.js`、`server/rules.js`；模型适配层位于 `server/ai.js`。规则只评估已收录的关键条件，显示的是初步筛选，不是入境处审批结论。上线前需重新核对政策和大学名单，并接入正式模型服务。知乎经验区已预留 `relatedExperiences` 字段，当前无授权内容，不展示。

GoRules ZEN 已评估：它适合未来多政策、大量可视化决策表；本版需要逐项输出“已满足／未满足／待确认”并保留审计原因，使用更直接的三态规则函数，避免在小规模规则中引入额外原生运行时依赖。规则层可独立替换。

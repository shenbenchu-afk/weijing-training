# 未境之事 · 独立 MCP Server

提供 Streamable HTTP 端点 `/mcp`，与同一 Worker 中的 REST API 共用 D1、R2、授权和修订控制。完整网站已内置这个服务。独立包适用于单独验证和部署服务端，不需要再给完整站启动第二个数据库。

解压后保持 `backend` 和 `src/library` 相邻。需要 Node.js 24 与 pnpm 11.25.0。

```sh
cd backend
pnpm install --frozen-lockfile
pnpm test
pnpm run build
pnpm run smoke
```

本机联调在 backend 下按 [.dev.vars.example](backend/.dev.vars.example) 单独配置三个随机值，运行 `pnpm run migrate:local` 和 `pnpm run dev`。另开终端执行 `node bootstrap.mjs http://127.0.0.1:8787`。线上使用 HTTPS，并将三个值各自保管在 Worker Secrets，禁止将密钥放入仓库、客户端或日志。

在网站「设置 → AI 连接」创建独立的只读或读写凭据。客户端使用 `Authorization: Bearer <个人密钥>`，OAuth 客户端的预注册和重定向要求见 [连接说明](backend/MCP.md)。同步密钥只供 Windows 助手使用。

[部署与权限](backend/README.md) · [REST API](backend/API.md) · [统计](backend/stats.md) · [数据恢复](backend/archive.md)

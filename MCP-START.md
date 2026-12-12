# 未境之事 · 独立 MCP Server

提供 Streamable HTTP 端点 `/mcp`，与网站共用 D1、文件存储、授权与修订控制。完整网站已经内置这个服务。独立包可用于单独验证和部署服务端。

## 连接现有网站

使用正式站时，客户端地址为 `https://weijing-mcp.shenbenchu-afk.workers.dev/mcp`。此地址用于 MCP 请求，直接在地址栏打开会因缺少授权而返回 401。浏览源码和下载程序无需登录。连接业务数据需要该站点管理员签发的 AI 密钥。

在网站「设置 → AI 连接」为每个客户端分别创建只读或读写密钥。客户端选 Streamable HTTP，使用 `Authorization: Bearer <个人密钥>`。密钥放在客户端的安全凭据字段中。同步密钥只供 Windows 助手使用。OAuth 客户端的预注册和重定向要求见 [连接说明](backend/MCP.md)。

## 本机验证

解压后保持 `backend` 和 `src/library` 相邻。需要 Node.js 24 与 pnpm 11.25.0。

```sh
cd backend
pnpm install --frozen-lockfile
pnpm test
pnpm run build
pnpm run smoke
```

本机联调在 backend 下按 [.dev.vars.example](backend/.dev.vars.example) 单独配置三个随机值，运行 `pnpm run migrate:local` 和 `pnpm run dev`。另开终端执行 `node bootstrap.mjs http://127.0.0.1:8787`。线上使用 HTTPS，并将三个值各自保管在 Worker Secrets，禁止将密钥放入仓库、客户端或日志。

## 在自建网站旁部署独立入口

1. 先按 [部署说明](backend/README.md) 建立完整站点并初始化管理员。独立入口使用单独的 Worker 名称，指向相同的 D1、私有存储和已应用的数据库迁移。请勿将已有业务库重新初始化。
2. 在 `backend` 目录设置 `WORKER_NAME`、`D1_DATABASE_ID` 和 `D1_DATABASE_NAME`。按站点实际存储设置 `FILES_KV_ID` 或 `R2_BUCKET`，使用两种存储时两者都填。设置 `MCP_ONLY=1` 后，外部只可访问 MCP、OAuth 和健康检查。
3. 执行 `node configure.mjs`，再执行 `pnpm exec wrangler deploy --dry-run --config wrangler.generated.json` 核对绑定。确认目标后去掉 `--dry-run` 部署。完整站点的 `MCP_ENDPOINT` 填入新入口的 HTTPS 地址，含末尾的 `/mcp`。
4. 检查两个服务的 `/api/health` 版本是否一致。在完整站点管理授权，用只读密钥执行 `tools/list` 和 `list_accounts` 验证连接。自动发布整站时，这两个服务由主工作流一起更新。

[部署与权限](backend/README.md) · [REST API](backend/API.md) · [统计](backend/stats.md) · [数据恢复](backend/archive.md)

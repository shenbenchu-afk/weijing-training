# 未境之事远程 MCP

在完整项目或独立包的 `backend` 目录按 [部署文档](README.md) 安装和构建。独立源码包带后端、迁移、锁文件、测试、图鉴及图标。Worker 的 `/mcp` 和 `/api/*` 使用同一个 business 分派器、D1、R2 及权限检查。完整网站已经包含此服务。同一站点可以连接多个 AI 客户端。

## 静态 Bearer

1. 登录新站的管理员设置页，为每个 AI 客户端单独创建 read 或 read_write 密钥。只在创建时显示一次。将完整值放进客户端的安全凭据字段或系统密钥库，不要粘贴到模型对话、URL、代码或日志。
2. 远程传输选 Streamable HTTP。URL 使用 `https://你的域名/mcp`，附 `Authorization: Bearer <该客户端的 AI 密钥>`。服务端每次请求重新验证，无状态 JSON 响应，支持 2025-11-25、2025-06-18 和 2025-03-26。POST 支持 initialize、ping、notifications/initialized、tools/list、tools/call。独立 SSE 流及会话 DELETE 返回 405。浏览器直连只允许同源，第三方托管客户端由服务端发起。
3. 用 list_accounts 获取 account，再调用 list_matches。read 不列出写工具，强行调用也会被拒绝。管理页撤销后当前连接下一次请求立即失效。sync 密钥和后台 Cookie 不提供 MCP 权限。

支持环境变量插值的客户端可参考以下结构。实际字段名和密钥插值语法以客户端版本为准。

```json
{
  "mcpServers": {
    "weijing": {
      "type": "http",
      "url": "https://site.example/mcp",
      "headers": { "Authorization": "Bearer ${WEIJING_MCP_KEY}" }
    }
  }
}
```

Node 24 和官方 SDK 的可执行示例见 `test/mcp.test.mjs`。执行 `node --test test/mcp.test.mjs` 会在回环地址启动临时服务，分别测试读、写和撤销，不会连接个人站点。

## OAuth 客户端

可选的预注册 OAuth 2.1 授权码流程。每个 Worker 配置一个受信客户端。先在客户端界面取得实际回调地址和客户端 ID，再用 Wrangler secrets 设置 MCP_CLIENT_ID、MCP_REDIRECT_URI（完整规范 HTTPS URL，精确匹配）。机密客户端还设置 MCP_CLIENT_SECRET，使用 client_secret_basic 或 client_secret_post。公共客户端省略该密钥。多个 AI 可分别使用 Bearer。需要多个 OAuth 客户端时可部署额外独立入口并绑定同一 D1 和 R2。配置不同客户端 ID 与回调，保持各入口授权受众隔离。

| 配置 | 值 |
| --- | --- |
| Issuer | 站点 HTTPS origin |
| Protected resource metadata | `/.well-known/oauth-protected-resource/mcp` |
| Authorization server metadata | `/.well-known/oauth-authorization-server` |
| 授权页 / 交换令牌 | `/oauth/authorize` / `/oauth/token` |
| scope | mcp |
| resource | 完整 HTTPS MCP URL，授权、交换及刷新都发送 |
| 授权参数 | response_type=code、client_id、redirect_uri、resource、code_challenge_method=S256、code_challenge |
| state | 推荐每次生成随机值，在回调中逐字核对。S256 PKCE 强制启用，可兼容未发送 state 的 SDK 客户端。提供时为 1 至 2048 字符 |

浏览器在站点自己的授权页核对回调和客户端，再填专为此 AI 创建的只读或读写密钥。授权页仅接受同源提交。权限取决于该密钥，OAuth scope 不可提权。同步凭据无法授权。授权码只用一次，有效 90 秒。

交换和刷新令牌均向 `/oauth/token` 发送 `application/x-www-form-urlencoded` 表单。每个字段仅发一次。交换令牌传 `grant_type=authorization_code`、`code`、`redirect_uri`、`resource`、`code_verifier`。刷新传 `grant_type=refresh_token`、`refresh_token`、`resource`。两种请求都需按注册方式附上客户端身份。

| 认证方式 | 客户端身份 |
| --- | --- |
| 公共客户端 | 表单传 `client_id` |
| client_secret_post | 表单传 `client_id` 和 `client_secret` |
| client_secret_basic | 通过 HTTP Basic 请求头传入，表单省略 `client_id` 和 `client_secret`。支持 RFC 6749 的分项表单编码和官方 SDK 的原始字符写法 |

预注册公共客户端在登录时必须指定完整的 `resource`。若令牌交换或刷新时省略该字段，服务器沿用原授权绑定的唯一资源，仍校验站点、客户端和回调。显式提交其他资源会失败。公共客户端的认证方式选 `none`，OAuth 客户端密钥留空。AI 密钥仅在站点授权页输入。

管理员可在「设置 → AI 连接」点「刷新状态」，按密钥查看最近一次 OAuth 授权进度。已签发授权码、已签发令牌与客户端已请求工具列表是三个阶段。状态只记录阶段、时间及对应的站内密钥编号。撤销密钥时一并清除。客户端请求到工具列表后，还需实际调用工具来核实访问。

访问令牌限 `/mcp`，有效 1 小时。刷新令牌有效 30 天，每次成功刷新后替换旧令牌。并发交换同一授权码或刷新令牌仅一方能成功。撤销原密钥同时撤销所有派生授权。请确认站点访问日志不会记录授权参数、回调代码或表单。

在 `backend` 目录运行 `node --test test/access-oauth.test.mjs` 可用官方 SDK 复核元数据发现、S256、令牌交换与刷新、MCP 工具权限和撤销。测试把 SDK 请求交给本地 Worker 处理，使用独立内存数据库并模拟授权表单提交。实际浏览器和第三方平台回调需在部署域名上验收。

不提供匿名客户端动态注册，也不支持无 PKCE 的旧流程。只接受动态注册、特殊客户端元数据或不发送 resource 的平台需使用支持预注册客户端的网关。可让可信网关按平台要求处理 OAuth 和令牌受众，再由网关用独立的最低权限 Bearer 访问此站。禁止将第三方 access token 直接转发给后端。各 AI 品牌的托管连接器需在上线后逐个验证。

## 工具对应关系

`tools/list` 返回每个工具的 JSON Schema 和说明。按声明传 JSON 类型，例如 `page: 2` 用整数，`range: "20"` 用字符串，`raw: true` 用布尔值。省略未指定的选填字段，仅在 Schema 允许时传 null。

成功响应包含 structuredContent 与文本 JSON。get_media 返回 image 内容块。业务错误为 isError=true，文本是带 status、code、message 的 JSON。JSON-RPC 错误 -32601 表示方法不存在，-32602 表示参数错误、工具不存在或无权调用。认证失效为 HTTP 401。字段、单位和分页沿用 [REST](API.md) 和 [统计说明](stats.md)。

| 功能 | 读取 | 读写凭据新增的工具 |
| --- | --- | --- |
| 战绩 | list_accounts、list_matches、get_match、list_snapshots | correct_match、delete_match、delete_snapshot。新增由助手同步 |
| 训练 | get_training_cycle、list_training_cycles | save_training_cycle、next_training_cycle |
| 数据分析 | get_stats、get_rank、get_preferences | set_preferences |
| 资料 | list_heroes、search_catalog | 固定资料只读 |
| 文章、攻略和配置 | list_articles、get_article、list_builds、get_build | create、update、delete 分别配 _article 或 _build |
| 基准和点评 | list_benchmarks、get_benchmark、list_analyses、get_analysis | create、update、delete 分别配 _benchmark 或 _analysis |
| 媒体 | list_media、get_media | upload_media、delete_media |

添加对位攻略时，在 create_article 中提供 section=matchups、champion、opponent 和 role。可选分路为 top、jungle、mid、bot、support。list_articles 可按 role 筛选。修改分路时，先用 get_article 读取最新正文、引用和 revision，再用 update_article 提交完整内容与目标分路。未指定分路的旧稿按标题和已有对位归类，明确传入 role 后以该值为准。

示例工具参数为 `{"name":"get_stats","arguments":{"account":"档案 ID","range":"20","hero":"Sylas","position":"中路","historyStart":50,"historyEnd":80}}`。写入前先读最新 revision。建立复盘按 upload_media → create_article（section 为 reviews，matchIds 使用本站 UUID）→ get_match 复核。AI 点评调用 create_analysis，由后端保存当时证据。隐藏分只作估计。密钥、管理员、下载和恢复均不提供 MCP 工具。

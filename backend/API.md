# PC、手机和同步助手共用的 HTTP 接口

统一地址为同源 HTTPS。GET 传 UTF-8 查询参数，其余请求传 JSON 对象，DELETE 也可带 JSON。按页查询均从 1 开始。时间输出为 ISO 8601 UTC。ID 请当作字符串，绝不将对局 ID 转 JS Number。

## 身份与错误

| 身份 | 能力 |
| --- | --- |
| 未携带凭据的访客 | 公开战绩、阵容、段位和统计、训练安排、文章、英雄及已知 URL 的图片 |
| 管理员 | 登录后的浏览器使用 HttpOnly Cookie，管理全部业务、授权、归档和恢复。写入必须同源，携带 `X-WJ-Request: 1` |
| AI 的 `read` | 以 `Authorization: Bearer …` 读取业务及脱敏 raw、媒体清单与图片内容 |
| AI 的 `read_write` | 在只读基础上维护业务、训练、媒体、基准和分析。没有登录管理、发证、归档和恢复权 |
| `sync` | 仅可用 `GET /api/sync/status` 检查连接、`POST /api/sync/matches` 与 `POST /api/sync/snapshots` 写入。管理员 Cookie 或 AI 密钥无法访问同步接口 |

浏览器调用使用 `credentials:'same-origin'`，禁止跨域代发。服务端调用凭据放 Authorization 头。无效、过期或撤销的凭据不会退回访客身份。OAuth access token 限定在 `/mcp`。会话接口只接受浏览器 Cookie 或访客，携带有效 Bearer 访问返回 403。助手的本地临时凭据不得传给任何网页或后端。公开内容包括账号显示名、稳定的去标识账号 ID、战绩及所有已发文章。请勿在正文、图片元数据、分析或显示名写入私人信息。

失败返回 `{ "code":"ambiguous_match", "message":"对局标识、时间或已知表现存在冲突。请核对原始记录后再提交。" }`。400 字段或数据不完整，401 未认证，403 权限或来源错误，404 不存在，405 方法错误，409 重复、修订号或关联冲突，413 过大，415 类型错误，422 签名或内容损坏，429 限流，5xx 服务或配置异常。列表和读操作可重试，409 先重新查询。非幂等的新增文章、方案及点评在响应丢失时先用列表核对。

## 设置页

| 请求 | 参数和返回 |
| --- | --- |
| GET `/api/health` | `{ok,release}`，只检查进程和发布标识 |
| GET `/api/session` | `{role:'guest',permissions:[],local:false}` 或 admin、username、expiresAt 和权限数组 |
| POST `/api/session/setup` | 仅第一次，`{username:'admin',password}` 及 `X-Bootstrap-Token`。使用部署工具，密码 12 至 128 字符 |
| POST `/api/session` | `{username,password}`，返回会话及 8 小时 Secure、SameSite=Strict Cookie。同一 IP 每分钟最多 8 次失败尝试 |
| DELETE `/api/session` | 服务端注销当前令牌，清除 Cookie。旧下载地址也失效 |
| GET `/api/admin/mcp` | `{endpoint,keys:[{id,name,scope,suffix,createdAt}]}`，只展示末六位 |
| POST `/api/admin/mcp/keys` | `{name,scope}`，名称至多 48 字，scope 为 read、read_write 或 sync。201 返回 `{key,secret}`，仅此时复制 |
| DELETE `/api/admin/mcp/keys/:id` | 204，撤销该密钥和派生的 OAuth 授权 |
| POST `/api/admin/exports` | `{kind:"source"|"data"|"full"}`，201 返回 url、filename、expiresAt 等。用同一 Cookie GET url |
| POST `/api/admin/restore` | 仅允许签名归档和 empty-only，使用 [恢复 CLI](archive.md)，归档操作均为管理员专用 |

## 同步和档案

助手先用专用凭据请求 `GET /api/sync/status`，成功返回 `{ok:true,scope:"sync",queueId:420,release}`。检查连接不会读写任何战绩。

`POST /api/sync/matches` 每请求一场。管理员或读写 API 客户端核实数据后也可用 `POST /api/matches`。网站不提供截图录入。下列数据仅演示字段，不参与初始化。

```json
{
  "account":"example_account", "region":"HN1", "season":"2026", "displayName":"示例",
  "queueId":420, "gameId":"12345678901", "time":"2026-02-01T10:05:00.500+08:00",
  "duration":1650, "champion":"Sylas", "win":true, "role":"中路", "patch":"16.2.1",
  "kills":4, "deaths":2, "assists":5, "cs":205, "gold":12000,
  "damage":23000, "teamDamage":85000, "raw":{"provider":"LCU","gameDuration":1650}
}
```

### 请求字段

- 必填 account、region、season、queueId、time、duration、champion、win。助手按 `SHA-256(平台代码 + ":" + 规范化 PUUID)` 生成 account，具体规范化见助手 Game.cs。一个账号 ID 只能对应一个大区。region 为大写平台代码，不能用 TENCENT 泛称或昵称。season 为赛季字符串，displayName 用于展示。queueId 只接受数值 420。time 为带时区的实际开局时间，duration 为 1 至 86400 的整秒，win 为布尔值。gameId 取服务器 ID 数字部分，按字符串发送，缺失可省略。分路为上路、打野、中路、下路、辅助。未知统计留空。
- `participants` 可省略或只传已核实的部分阵容。每人必填 team（blue/red）、champion、isSelf。全场英雄唯一，每方最多 5 人，须恰有一位本人。可补 name、role、autofill、kills、deaths、assists、damage、gold、cs、items（最多六个装备 ID，可用 null 留空位）、trinket、keystone、secondary、spells（至多两个不同的技能 ID）、rankAtMatch（rank、division、lp，仅保存当时段位）。
- 传阵容时，本人英雄、队伍 selfTeam、分路、补位状态 autofill 和各项统计须与顶层已知值一致。服务端从本人席位补全缺失字段。只有己方五人 damage 齐全时才自动计算 teamDamage，并核对同时传入的团队伤害。
- 逐局 `rankSettlement` 需要 gameId，含整数 deltaLP（−1000 至 1000）、可追溯的 source、可选 kind（regular 或 special），以及可核实的赛后 rank、division、lp。缺少结算证据整项省略，真实零变化可传 0。不能把当前段位或独立观测伪装成结算。多次同步出现特殊结算标记时保留 special。
- `raw` 为至多 384 KiB 的脱敏对象。禁止客户端授权信息、PUUID、summonerId、accountId。助手使用 `provider:"LCU"`，服务端会核对可用的 gameId、queueId、gameCreation（秒或毫秒时间戳）、gameDuration 和实际结算字段。原始 participants 有 selfSeat 时，按 participantId 找到本人，核对可用的英雄、队伍、胜负、击杀、死亡、助攻、伤害、经济、补刀及逐局 LP。单次提交内部矛盾返回 400。

### 判重与增补

成功返回 `{id,action,revision}`。action 为 created、updated 或 skipped。训练、文章和页面链接始终使用本站 UUID 即 id。网络失败后可原样重试。

1. region 与 gameId 标识比赛，account 区分个人表现。同一比赛不同账号共享开局秒数和时长约束，各自保存本人的表现。不同账号或大区不会只凭英雄和时间合并。
2. 至少一方没有 gameId 时，须同时匹配账号、平台、420 队列、开局时间向下取整的 UTC 秒、本人英雄与整数时长。保留首次时间到毫秒。补齐 gameId 后保留原 UUID 和所有关联。必要字段不足返回 400。
3. 同一账号同一秒出现不同 ID、候选不唯一、赛季或已知表现冲突时返回 409。至少一方没有 ID 时，另检查从各自开局起算的区间重叠情况，每场按实际时长与 120 秒的较大值计算，结束时刻不含在内。区间重叠且无法完全匹配也返回 409。
4. 后续同步只增补缺失信息。阵容按英雄核对并保留原队伍及本人标记，装备按槽位增补，单个已知技能可由包含它的一对技能补全。raw 保留首次证据并增补缺失键，LCU 席位按 participantId 或英雄和队伍匹配，数组顺序无关。相同数据重发返回 skipped，revision 不变。
5. 数据库唯一约束、触发器及条件写入共同保护并发同步。竞争时服务端重新读取并核对，每次请求最多尝试写入三次。收到 409 应先核对原始记录，确需更正可由授权用户携带最新 revision 使用 PATCH。

### 独立段位观测

助手使用 `POST /api/sync/snapshots`，管理员和读写 API 使用 `POST /api/snapshots`。提交 account、region、season、time（实际观测时刻）、rank、lp、source，另可传 displayName、gameId。普通段位需 division（I 至 IV）且 lp 为 0 至 99，超凡大师以上可省略 division。

返回 `{id,action}`。同一账号同一 UTC 毫秒只保存一次。首次为 created，重发为 skipped。若后续核实了该观测对应的 gameId，可在原观测上补入 gameId 与对应 source，返回 updated。不同 gameId、段位、胜点或归属冲突返回 409。关联 gameId 不会写入逐局结算，也不会用观测差额推断历史加扣 LP。

| 请求 | 参数和结果 |
| --- | --- |
| GET `/api/accounts` | `accounts[]` 的 id、region、displayName、season、version、updatedAt。首次同步建立档案，未同步返回空数组 |
| GET `/api/matches` | 必传 account。可传 page、season、region、champion、role、gameId、from、to、status（全部、待复盘、已复盘）。起止时间含两端。`{matches,page,pageSize:8,total}`，按开局时间倒序 |
| GET `/api/matches/:id` | 正式记录和 revision、reviewIds、reviewStatus，带授权可加 raw=1。status 固定 formal，queue 为单双排。没有候补状态 |
| PATCH `/api/matches/:id` | 带 revision，仅改核实过的赛季、分路、统计、阵容、胜负、版本或结算等。不能改原始时间、账号、比赛 ID、时长及英雄。修改本人统计要同时保持阵容一致 |
| DELETE `/api/matches/:id` | 带 revision，被训练或文章引用时 409 |
| GET `/api/snapshots` | account 必填，season、page 可选。`{snapshots,page,hasMore}`，每页 100 条，按观测时间倒序 |
| DELETE `/api/snapshots/:id` | 删除核实错误的独立快照 |

## 训练

GET `/api/training-cycle?account=…` 返回 `{id,account,round,matchIds,slots,revision,filled,reviewed,progress,closedAt}`。未选场返回第 1 轮、revision 0、三个 null。PUT 同路径提交 `{account,round:12,matchIds:[id3,id1,id2],revision:0}`。轮次范围 1 至 999999，允许保留空位。每次替换、改号和换序均提交最新 revision 与全部三个位置。非空 ID 必须属于该档案且互异。

`POST /api/training-cycle/next` 传 account、revision，三场选齐后可主动归档，即使复盘未满。返回编号加一的空轮。`GET /api/training-cycle/history` 传 account、page，每页 20 轮。进度始终读取有效复盘关系，删除最后一篇关联复盘后该局回到待复盘。完成复盘和写入新战绩都不会切轮。

## 阅读及研究

`GET /api/articles` 必传 account，可选 section、champion、opponent、role、matchId、q、page，返回 `{articles,page,hasMore}`，每页 20 篇。POST 同路径新增，PUT `/api/articles/:id` 按完整正文替换，DELETE 带 revision。GET 单篇包含 matches、matchIds、mediaIds、createdAt、updatedAt、date（北京时间）、status=completed。写入立即公开，只有 reviews 参与进度。编辑时漏传的引用会移除。

```json
{"account":"example_account","section":"reviews","title":"先锋团","format":"markdown","body":"## 决策\n先看兵线。","matchIds":["本站战绩 UUID"],"mediaIds":[]}
```

title 至多 160 字，body 至多 180 KiB，format 默认 markdown，另可为 text。summary、source、version 可选。每篇最多关联同账号 12 场和 24 张图片。reviews 至少关联一场，insights 无分类，heroes 需 champion，matchups 需 champion 和 opponent。正文只存内容，图示和美术由当前主题处理。

对位文章的 `role` 使用 top（上路）、jungle（打野）、mid（中路）、bot（下路）或 support（辅助）。新增时请明确传入，旧客户端省略时默认为中路，编辑时省略则保留原分路。同一对手可在不同分路分别保存多篇文章。旧记录读取时优先参考标题标注，再按已知的上路对位和中路默认值归类，不改动原文。传入明确的分路即可校正。

对线目录使用 `GET /api/articles?account=…&section=matchups&champion=Sylas&view=lane`，可追加 `&role=mid`。每页最多 100 条，返回 id、title、opponent 和 role。按 hasMore 翻页，选中后再读正文。

支持 Markdown 表格、公式源文本、mermaid、dot、graphviz、svg、chart、rift 围栏。拒绝正文 HTML、危险协议、事件属性、交互式图示及未经托管的图片。静态 SVG 仅允许基础图形围栏。前端仍应保持 Markdown-it 禁用 HTML、DOMPurify、严格图示沙箱和不执行不受信任指令的数学渲染。不得将正文直接插入 innerHTML。公式是否排版取决于前端阅读器。

`GET /api/heroes` 固定返回八名英雄。`GET /api/heroes/Sylas` 含技能。`GET /api/catalog?kind=item&q=3152&page=1` 查官方 champion、skill、spell、rune 或 item，每页 20 条。返回 source、version、entries、total 和相对 icon。资料随前端发布，版本 16.24.1。

`GET /api/builds` 必填 account，可选 champion、role、system、variant、page。每页 40 套。`GET /api/builds/:id` 单套。POST 新增，PUT 按 ID 完整替换，DELETE 带 revision。同账号、英雄、分路、system、variant 唯一。role 为 mid、top、bot、jungle、support。主副系须不同，碎片可重复。items 顺序就是购买顺序。spells 和 spellCondition 兼容旧模板的首选组合，所有组合用 spellSets。

```json
{
  "account":"example_account","champion":"Sylas","role":"mid","system":"conqueror","variant":"standard",
  "name":"示例配置","version":"16.24.1","primary":[8010,8009,9105,8299],"secondary":[8473,8451],
  "shards":[5005,5008,5001],"spellSets":[{"spells":["SummonerFlash","SummonerDot"],"condition":"说明"}],
  "starters":[1056,2003],"skills":["W","E","Q"],"items":[3152,3020,3100,3157,3089,3135],
  "alternatives":[[3165,"条件"]],"vs":"对线条件","comp":"阵容条件","note":"玩法说明"
}
```

## 图片

`POST /api/media` 仅接受 `{base64}`，无 data URL 前缀。静态 PNG 与 JPEG 限 4 MiB、单边 8192、总像素 8388608。校验文件结构和尺寸，返回 id、mime、width、height、size、sha256、crc32、url。正文用 `![说明](/api/media/<id>)`，服务器自动建立引用，也可在 mediaIds 补充。并发写入相同图片会复用一个 URL，原文件丢失时可重新提交相同内容修复。`GET /api/media` 授权分页查询，每页 32 张。`GET /api/media/:id` 返回图片，已授权可用 base64=1 取 JSON。DELETE 同一路径只允许无引用图片。R2 清理失败返回 503 cleanup_pending，重试同一个 DELETE。若异常中断导致 cleanup_busy 一直存在，先停用旧 Worker 流量，确认没有进行中的删除，仅清除该 ID 的 media_deletions.owner 后再重试。清理未完成时不允许恢复。

[八维、段位、基准与 AI 点评接口](stats.md) · [MCP 接入](MCP.md) · [备份和恢复](archive.md)

## 浏览器读取方式

- `GET /api/matches?account=…&view=list` 每页 8 场，详情通过 `/api/matches/:id` 单独读取。
- `GET /api/articles?account=…&section=reviews&view=directory&page=1` 返回 `page,pageSize,total,hasMore,articles`。每页 12 篇摘要，条目含 `id,title,date,summary,matchCount`。英雄研究和关联阅读使用 `view=list` 批量读取标题与关联标识。
- 统计的 `view=chart` 见 [统计口径](stats.md)。
- 仅管理员会话可使用 `HEAD /api/admin/helper` 查询当前版本，`GET /api/admin/helper` 下载 Windows x64 EXE。同步密钥与两类 MCP 密钥均不能下载。

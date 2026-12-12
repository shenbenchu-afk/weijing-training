# 训练统计、段位与分析

`GET` 接口公开，管理端会话与 `read_write` 密钥可写。`read` 只能读取，`sync` 只能使用同步接口。参数放在 GET 查询串或写请求的 JSON 对象里。表格中的 `account` 是 `GET /api/accounts` 返回的稳定 ID。账号确定大区。所有计算只统计已结束的排位单双排（队列 420）。正式库不会预置段位基准。

## 接入训练首页

```http
GET /api/stats?account=<id>&range=10&hero=Sylas&position=中路&historyStart=50&historyEnd=80
GET /api/rank?account=<id>&season=2026
GET /api/stats/preferences?account=<id>
```

实际请求用 URLSearchParams 编码中文。能力图、趋势和明细共用第一条响应。账号曲线、逐局 LP 与隐藏分估计用第二条，切换能力筛选时无需重取。第三条返回跨设备保存的筛选默认值。访客用查询参数暂时覆盖，管理端可单独保存。

`/api/stats` 和 `/api/rank` 返回本次计算的业务修订号 `dataRevision`。计算过程会核对账号、筛选偏好、对局和适用基准所依据的修订号。期间发生并发修改时，读取报告或新增分析会返回 HTTP 409 和 `stats_changed`。本次分析未写入，请刷新后重试。分页加载若看到修订号变化，也应从第一页重取。

| 路径 | 参数及结果 |
| --- | --- |
| `GET /api/stats` | 必填 `account`，选填下表筛选条件、`season` 和 `page`。返回 `asOf`、`filters`、`metrics`、`series`、`matches`、`historyRange`、`historyIds`、`winRate` 百分数或 null、`page`、`pageSize`、`total`。 |
| `GET /api/stats/preferences` | 只传 `account`。首次读取为最近 10 场、全部英雄与位置、历史第 1 至 10 场。 |
| `PUT /api/stats/preferences` | 必填 `account` 及至少一个筛选条件。按提交的字段原子合并。设置历史区间时可同时提供两个端点。 |
| `GET /api/rank` | 必填 `account`，选填 `season` 和 `page`。始终覆盖该账号指定赛季全部英雄和位置。 |
| `GET /api/benchmarks` | 可选 `region`、`rank`、`page`。每页 20 条。 |
| `GET /api/analyses` | 必填 `account`，可选 `kind`、`season`、`page`。每页 20 条。 |

| 筛选字段 | 可选值及含义 |
| --- | --- |
| `hero` | `all`、`pool`（固定八位）或资料库英文 ID，例如 `Syndra`。区分大小写。 |
| `position` | `all`、上路、打野、中路、下路、辅助。位置未知的记录可进入全部位置。 |
| `range` | `10`、`20`、`100`、`season`、`all`。只有 `season` 截取指定赛季，省略 `season` 参数时使用账号最新赛季标记。 |
| `historyStart`、`historyEnd` | 1 到 100 的闭区间，起点不能大于终点。只传起点表示单场。只传终点、倒序、越界、非整数返回 400。 |

先筛账号、大区、英雄和位置，按实际开局时间从新到旧编号，最近一场为 1。在这条序列上独立取当前窗口和历史区间。历史范围不会随当前窗口切换而被裁短，允许跨赛季或与当前重叠。可用 80 场时第 50 至 80 场有 31 个样本。可用 60 场时只有 11 个样本。实际不足 50 场时两项实际边界都是 `null`。`historyRange` 含 `requestedStart`、`requestedEnd`、`actualStart`、`actualEnd` 和 `availableCount`（最多 100）。`historyIds` 为取到的对局 ID。以下两个请求按任意顺序保存，结果一致。

```http
PUT /api/stats/preferences
Content-Type: application/json

{"account":"<id>","historyStart":50,"historyEnd":80}
```

```http
PUT /api/stats/preferences
Content-Type: application/json

{"account":"<id>","range":"season"}
```

`series` 顺序为 `self`、`rank-platinum`、`rank-emerald`、`rank-diamond`、`rank-master`、`rank-grandmaster`、`rank-challenger`、`history`。与 PC 端现有图例一致。每组给出 `values`、`normalized`、`counts`、`sampleCount`、`expectedCount`、`reason`、`reference`。个人和历史组还给出 `validCount`（至少一个维度有效的场数）、`period`（最早开局到最晚结束的 ISO UTC 时间，空样本为 null）。`matches` 包含当前窗口逐场原始字段、`values` 和 `normalized`。每页 100 场，第一页从最新开始，`total` 和 `series` 始终覆盖完整窗口。多页加载时可在账号完成同步后一次读取，期间如有增删应刷新，避免页码偏移。

## 八维公式与单位

每场先计算，再按单场等权取算术平均。每项独立剔除缺失字段和分母为 0 的样本，保留真实 0。某一维没有有效样本时该项为 null，绘图时保留缺口。`counts` 给出各维有效分母。每局分钟数为 `duration / 60`，保留小数。百分数按 0 到 100 的显示习惯返回，例如 25 表示 25%。伤害转化可高于 100%。所有系列同一尺度，雷达半径为原始值除以刻度上限后截入 [0,1]，生存能力再取 1 减该值。仅限制绘图半径。表格与详情使用原值。

| ID | 计算 | 单位 | 刻度上限 |
| --- | --- | --- | --- |
| kda | (kills + assists) / max(1, deaths) | 比值 | 8 |
| dpm | damage / 分钟数 | 对英雄伤害 / 分钟 | 1300 |
| cspm | cs / 分钟数 | 补刀 / 分钟 | 12 |
| gpm | gold / 分钟数 | 金币 / 分钟 | 620 |
| share | damage / teamDamage × 100 | 全队对英雄伤害占比 % | 45 |
| conversion | damage / gold × 100 | 伤害转化 % | 340 |
| survival | deaths | 次死亡 / 场，反向刻度 | 12 |
| ka | kills + assists | 次击杀与助攻 / 场 | 25 |

## 账号段位与隐藏分估计

`/api/rank` 的 `total`、`winRate` 为赛季场数和胜率百分数。`matches` 由新到旧，每页 100，`rankSettlement.deltaLP` 保留有来源的实际单局结算。未知结算为 null。`trendSnapshots` 每页最多 100 个段位节点，第一页取最近一批，各页内部从旧到新。加载更早的页时把结果放到已有节点之前。`snapshotTotal` 给出全部节点数。两条序列独立翻页，均以 `page=1` 起算。

- `timeBasis=snapshot` 采用实际采集时间，只有明确的 gameId 与本账号、同大区、同赛季、观测时已结束的单双排对局（420）匹配时才关联 `matchId`。未匹配的观测仍保留在账号曲线中。
- `timeBasis=gameEnd` 用于有实际结算段位与胜点的单局。节点横轴取该局结束时间。若同局另有段位、小段和胜点均相同的关联快照，曲线保留快照的实际采集时间。两份原始记录独立保存。不会以相邻节点的分差填补逐场 LP。
- `current` 是最近的实际段位记录。`score` 是曲线坐标，黑铁 IV 以 0 起算，每小段加 100，超凡大师至最强王者采用 2800 加胜点。`ranked.net` 取首末坐标差，节点不足两个为 null。
- `ranked.points` 列出最近最多 20 场证据，按时间正序排列，含对局 ID、英雄、时间、胜负和 `settlement`。此处 `settlement.lp` 为带正负号的 LP 变化量，`rankSettlement.lp` 为赛后胜点，两者含义不同。零变化、特殊结算和胜负方向不符的变动只展示。 `wins`、`losses` 只对常规胜场正增与常规败场负减取绝对值均值。
- 胜负各至少三场常规结算且覆盖至少一半窗口，并有真实段位记录时，才讨论隐藏分与当前段位的关系。均值差绝对值低于 3 LP 视为接近。单一结果有至少四场时比较等大的前后两组，奇数场舍去中间场，变化至少 2 LP 提示方向。近期信号与全窗口相反时保留判断。
- `lobby` 只汇总已知的当场参赛者段位。与本人当场段位比较后，每侧至少六人次、三场、三分之二同方向时才作辅助依据。`ranked.verdict` 是基于记录的文字估计，`estimateOnly=true`，无法读取官方隐藏分。

## 来源与保存

`POST /api/benchmarks` 每次维护一个段位。必填 `rank`（铂金、翡翠、钻石、超凡大师、傲世宗师、最强王者之一）、`region`、`version`（精确匹配对局 patch）、`date`（北京时间 YYYY-MM-DD）、`source`（可核对的 HTTPS 链接，不含登录信息、查询串和片段）、`scope`（样本范围、来源说明和计算口径）、`hero`、`position`、`values`（八维 ID 到数值，缺项为空）。可选 `sampleCount`、`counts`、`range`、`season`。固定 `queueId=420`、`aggregation=per-game-mean`。管理者或授权 AI 需先核验原始出处和统计口径，服务只检查结构与适用范围，不会访问外部链接核实数值。跨版本、版本缺失、范围不符或无来源均不补值。多个适用来源取采样日期最近者。没有预装任何铂金或其他段位样本。

`POST /api/analyses` 必填 `account` 和 `kind`（`rank` 或 `stats`），可选 `season` 与 `comment`（最多 4000 字纯文本）。`stats` 还接收能力筛选字段。服务端当场重算并冻结 `evidence`。AI 只提供点评。证据中的 ID 是采样时的引用，后续清理源记录不会重写既有结论，前端跳转遇到已删除的来源时应提示不可用。

```json
{"account":"<id>","kind":"rank","season":"2026","comment":"继续记录常规胜负结算，再比较近期加扣分。"}
```

两类资源列表均返回 `items`、`page`、`pageSize` 和 `hasMore`。详情用 `GET /api/benchmarks/:id` 或 `GET /api/analyses/:id`。同路径 `PUT` 分别接受完整基准或仅 `comment`。删除用 `DELETE`。编辑和删除建议携带当前 `revision`，冲突返回 409。新建时每次提交都会生成新记录。请求结果不明确时先读列表核对。错误遵循主 API 的 `{code,message}` 约定，输入错误 400，账号或记录不存在 404。

本地复核命令为 `node --test test/stats.test.mjs test/access-boundaries.test.mjs`（在 backend 目录）。仅测试加载构造的隔离记录。

## PC 与手机的统计读取

前端通过 `stats-client.mjs` 读取同源 REST。训练页调用 `loadComparisonReport` 与 `loadRankReport`，传入 `{signal,view:'chart'}`。图表模式每页至多 500 项，保留完整指标和结算节点，段位概况单独提供 `known` 与 `wins`。后续页只读取剩余曲线数据，客户端合并时核查总数与 `dataRevision`，有变化时拒绝拼接并提示重新读取。常规 REST 和 MCP 的明细页仍使用原有分页方式。空档案不会填入演示战绩。

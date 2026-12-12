# 管理员备份与迁移

导出包含个人战绩、原始采集信息和媒体。ZIP 没有加密。请将下载文件存放在有访问控制的加密磁盘或密码库中。校验摘要可以发现损坏，不能替代保密措施。

## 首次配置

1. 在密码管理器生成独立的 32 字节以上安全随机密钥，例如 64 位十六进制，离线另存。用 `pnpm exec wrangler secret put ARCHIVE_SECRET` 输入该值。每份数据包都需要对应时期的签名密钥才能恢复。**不要将密钥放入 ZIP、仓库或网页。** 这个密钥只用于备份签名，与登录密码、API 令牌、PASSWORD_PEPPER 和 Cloudflare 凭据相互独立。
2. 在整合后的仓库中，从 `backend` 目录运行 `pnpm run release`。脚本从当前 Git 提交生成完整源码、独立 MCP 包和清单。发布脚本 `node publish.mjs` 先核对文件长度、SHA-256 及提交，再上传至私有 R2 的 `releases/<RELEASE>/source.zip` 和同版本 Windows 助手 `WJSync.exe`，最后上传同目录的 `source.json`。在切换 Worker 前完成上传，同一提交的文件保持不可变。R2 不开放公共网关、域名或直接下载地址。
3. 应用 D1 的 `0001_core.sql`、`0002_archives.sql` 及后续增量迁移。签名密钥和 RELEASE 都配置好后，管理员可以使用设置页的三种 ZIP 下载和 Windows 助手下载。

清单必须含发布提交 `release`、字节数 `size`、小写十六进制 `sha256` 和无符号整数 `crc32`。源码或完整备份请求会核对清单中的提交和 Worker 的 `RELEASE`。缺包或版本不匹配会返回 503 `NO_RELEASE`。创建下载凭证时记录 R2 对象的 ETag，读取源码时再次比对，避免下载过程中换包。R2 提供 SHA-256 时也会核对该摘要。ETag 仅用于识别对象是否变化，下载后请用 `verify` 核对完整文件内容。

## 三种 ZIP

| kind | 内容 |
| --- | --- |
| source | `project/source.zip` 是发布版本的项目源码，内有独立 MCP 源码包。 |
| data | `data/<业务表>/<起始行>.json` 和 `media/<媒体 ID>` 包含结构化记录及实际图片。 |
| full | 同一个 ZIP 同时包含上述源码、业务数据和图片。 |

三种包均有 `manifest.json` 和 `RESTORE.md`。清单包含格式版本 `wj-v1`、提交、UTC 导出时间、数据修订号、表行数、文件路径、字节数、CRC32 和 SHA-256。业务数据包含账号、战绩及原始数据、段位快照、训练轮次及顺序、全部文章和对局关联、出装、媒体及引用、统计偏好、段位参照和诊断。账号凭据、管理员、会话、授权密钥、登录尝试、临时任务均不在白名单内。游戏图鉴等静态资源跟随项目源码。旧浏览器提交的 `profiles` 不参与导出。

## 命令行导出与校验

在项目 `backend` 目录使用 Node.js 24。以下站点地址仅作示例。使用交互式终端输入管理员密码，密码不进入命令行历史。仅支持 HTTPS 站点根地址，localhost 和 127.0.0.1 可用 HTTP 本地调试。

```sh
node restore.mjs export site.zip https://site.example admin full
node restore.mjs export data.zip https://site.example admin data
node restore.mjs export source.zip https://site.example admin source
node restore.mjs verify site.zip
```

命令行逐页下载、逐文件写盘，拒绝覆盖同名文件。成功后完整回读校验，失败时清理本次未完成的文件。离线 `verify` 检查 ZIP 目录、格式版本、所有成员的 CRC32 与 SHA-256、数据页顺序、行数、媒体记录和图片的一一对应。签名以及业务关联由目标环境在恢复时校验。保留原始 ZIP，无需解压数据，不要重新压缩或编辑。为避免导出期间跨版本混合，请暂缓同步、编辑、发布。发生 409 或下载中断时，保留上一个已验证的备份，排除原因后重新生成。

## 恢复到新环境

1. 先校验归档。完整包可单独解压内层 `project/source.zip`，使用该提交的迁移和恢复工具。只有数据包时取兼容 `wj-v1` 的源码。不要从不可信备份运行程序。
2. 新建独立的空 D1 和私有 R2，绑定并完成迁移。使用全新的账号初始化凭据和密码保护密钥。目标 Worker 的 ARCHIVE_SECRET 须与导出时相同，由保管者另行设置。**先初始化新管理员**，暂不开放其他写入。已有业务记录的站点不会被合并、清空或覆盖。要切换服务器，请先在新环境核对，保留旧站回退路径。
3. 执行恢复命令。CLI 会先做完整校验，使用新环境管理员登录，上传签名数据页和对应图片，最后请求原子提交。

```sh
node restore.mjs verify site.zip
node restore.mjs restore site.zip https://new-site.example admin
```

4. 对照 `restored` 行数，抽查历史战绩、当前轮次和进度、复盘的关联对局与图片、英雄配置及段位快照。媒体使用 `/api/media/<id>` 相对路径，保留 ID 即可换域名。目标站管理员与导入前一致。为 AI 和助手分别创建新的授权密钥，更新客户端地址。若要轮换 ARCHIVE_SECRET，请保留每个旧包对应的密钥。
5. 若提交时连接中断，先核对目标库。完整数据可能已经提交，禁止先清空再试。空库可直接重试。密码或密钥未配置、授权失效、文件签名不符、关系不完整、目标库非空、R2 已有不同内容、容量不足都会阻止提交。

## 网页对接与平台限制

网页应优先使用下文的分段下载，尤其是源码和完整备份。分段模式让 Worker 直接转发 R2 源码对象的流，客户端负责打包，可以减少 Worker 的 CPU 开销。较小归档也可使用下面的普通下载入口。两种方式都需要同源管理员会话及 `X-WJ-Request: 1`。POST 均需 Origin。

```js
const response = await fetch('/api/admin/exports', {
  method: 'POST', headers: {'Content-Type':'application/json','X-WJ-Request':'1'},
  body: JSON.stringify({kind:'full'})
})
const result = await response.json()
if (!response.ok) throw new Error(result.message)
const link = document.createElement('a')
link.download = result.filename
link.href = result.url
link.click()
```

返回 201，含 `url`、`filename`、`expiresAt`。普通链接必须在 60 秒内由同一有效会话开始下载，只能使用一次。分段下载会话为两小时。退出、换会话或过期即无法使用。令牌包括读写 MCP 都无权申请或下载。Worker 流式发送包，不把整个源码读进内存。使用 STORE，跨 4 GiB 的偏移与大量成员自动写 ZIP64。清单放在末尾，缺少尾部目录会被 `verify` 拒绝。

每页最多 24 行，JSON 按 UTF-8 编码后最多 1,800,000 字节。D1 按字节预算截取连续记录，保留大字段完整内容。普通下载预计超过 34 个数据页或 30 个媒体时，返回 413 `PAGED_EXPORT_REQUIRED`。若实际拆页超过 36 页，或发现媒体丢失、图片摘要不符、发布对象已变化，下载流会中断。请排查存储异常，保留上一个已验证的备份，大包改用 CLI 或浏览器分段方案。

Cloudflare 免费版的每次调用 CPU、D1 查询数、内存和子请求都有上限。网站的三种管理员归档都采用分段方式，每次请求仅读一页或一个对象，逐次鉴权。源码在接收过程中核对长度和 CRC32，数据页和图片核对 SHA-256，导出结束前再次核对数据版本。浏览器支持 File System Access 时直接分段写入所选文件，否则使用浏览器的 Blob 存储，全部校验通过后才触发保存。空间有限的手机或超大备份建议使用电脑上的命令行工具。单次直接下载接口仍可用，Worker 经原生流传输已核对版本的源码，适用于较小的业务库。

```js
import {downloadArchive} from './archive-browser.mjs'
async function save(kind) {
  const file = await window.showSaveFilePicker({suggestedName: 'wj-' + kind + '.zip'})
  await downloadArchive(kind, await file.createWritable())
}
```

分段导出使用 `POST /api/admin/exports` 且 `delivery="paged"`，随后按票据地址追加 `/source`、`/rows/<表名>/<偏移>`、`/media/<id>` 和 `/complete`。客户端模块逐页核对 SHA-256，逐张检查图片字节数和 SHA-256，每张图片上限 4 MiB。只允许获取该次导出修订号下已登记的媒体。当数据发生变化时，触发器维护的修订号阻止导出混合数据。

每张表的首页从偏移 0 开始。下一页偏移累加响应头 `X-WJ-Count` 的实际行数，若存在 `X-WJ-Next-Cursor`，同时在下一次请求中追加 `?after=<编码后的游标>`。浏览器模块和 CLI 自动处理，无需业务页面拆解游标。游标的签名绑定本次导出、表名、下一页偏移和最后一行的 SQLite rowid。跨任务、跨表、修改位置或签名均会被拒绝。连续读取时 D1 从上一页末尾继续，避免从表头重复扫描。旧客户端仍可仅传偏移，旧 Worker 缺少游标时新客户端也会按偏移继续请求。归档内容与 `wj-v1` 恢复格式不变。

恢复工具调用 `POST /api/admin/restore` 并指定 `mode="empty-only"`、`header` 和 `signature`。服务端以 HMAC-SHA256 验证索引和每页的随机归档标识、表名、起始行及内容摘要。仅允许原包签名页进入临时表。媒体按已签名记录重新校验内容类型、尺寸和摘要，私有 R2 只允许新建或复用相同字节。提交时在一个 D1 batch 事务内重新检查业务库为空，逐表插入，校验唯一性、复合外键、数量和媒体覆盖，失败整批回滚。恢复过程中请预留临时数据页及最终表的双份 D1 空间和索引开销，另预留 R2 媒体空间。接近免费数据库容量或事务时限前，请迁至容量合适的新实例并做试恢复。

上传恢复图片时，CLI 在 `/media/<id>` 后附加 `?offset=<对应媒体页的起始行>`，D1 可直接定位已签名的数据页。错误位置无法通过图片 ID 和摘要校验。旧客户端省略这一参数时，服务端会在本次恢复的媒体页中逐页查找。

CLI 会重试可安全重放的查询和上传。出错时尝试撤销暂存任务。过期的 D1 任务在下一次申请时清理。R2 和 D1 没有跨服务事务，未提交的私有媒体可在重试时复用。若彻底放弃恢复，可弃用专为此次恢复新建的空环境，避免直接删除共享桶内任何文件。

- [Workers 限制](https://developers.cloudflare.com/workers/platform/limits/)
- [D1 限制](https://developers.cloudflare.com/d1/platform/limits/)
- [R2 限制](https://developers.cloudflare.com/r2/platform/limits/)

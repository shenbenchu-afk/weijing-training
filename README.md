# 未境之事

[打开正式网站](https://weijing.shenbenchu-afk.workers.dev/) · [站内项目下载](https://weijing.shenbenchu-afk.workers.dev/#/settings/backup) · [GitHub 发行版](https://github.com/shenbenchu-afk/weijing-training/releases/latest) · [部署说明](backend/README.md)

任何人都可以浏览代码、克隆仓库或下载下方三个文件，无需登录。要在本地运行带有完整备份功能的网站，请使用发行版的 **source.zip**。GitHub 自动生成的仓库快照中没有发行清单和独立服务压缩包。

| 下载 | 用途 |
| --- | --- |
| [source.zip](https://github.com/shenbenchu-afk/weijing-training/releases/latest/download/source.zip) | 完整网站、电脑和手机界面、美术、后端、MCP 和助手源码，包含独立服务包和本机发布清单 |
| [weijing-mcp.zip](https://github.com/shenbenchu-afk/weijing-training/releases/latest/download/weijing-mcp.zip) | 可单独部署的 MCP Server |
| [WJSync.exe](https://github.com/shenbenchu-afk/weijing-training/releases/latest/download/WJSync.exe) | Windows 10 / 11 x64 同步助手，未签名 |
| [SHA256SUMS.txt](https://github.com/shenbenchu-afk/weijing-training/releases/latest/download/SHA256SUMS.txt) | 三个文件的 SHA-256 校验值 |

公开下载不含线上业务数据、管理员密码和授权密钥。使用本站的 MCP 连接需要站点管理员签发的专用密钥。自建站点请使用自己的域名和密钥。校验下载文件时，可在 Windows PowerShell 运行 `Get-FileHash -Algorithm SHA256 .\WJSync.exe`，将结果与对应版本的 SHA256SUMS.txt 对照。

个人英雄联盟国服单双排训练档案。PC 和手机打开同一网址，共用 D1 数据库、文件存储以及同一套 REST 和 MCP 业务逻辑。两端均支持未境、绮梦、逐星、极简浅色和极简深色。电脑端另有「源计划 · A-01」。新站没有预置账号、战绩、攻略或授权密钥。

## 在本机打开

1. 解压完整网站源码。保留根目录的 `RELEASE.json`、`weijing-mcp.zip` 和所有子目录。请使用可写目录，避免直接在压缩包内运行。
2. 使用 Node.js 24 和 pnpm 11.25.0。Windows x64 构建助手还需系统自带的 Windows PowerShell 5.1 和 .NET Framework 4.8。没有 pnpm 时可先运行 `npm install -g pnpm@11.25.0`。
3. Windows 双击 **启动网站.cmd**。其他系统在根目录运行 `node scripts/start.mjs`。首次需联网安装锁定依赖。看到终端提示后访问 [本机网站](http://127.0.0.1:4180/)，关闭服务用 Ctrl+C。修改代码后重新启动以更新生产构建。
4. 在电脑本机的「全局设置」选择「管理员登录」，首次设置管理员 `admin` 的密码，长度 12～128 个字符。仅本机首次初始化可在网页完成。正式域名使用 [后端部署流程](backend/README.md) 初始化。
5. 在「AI 连接」为每个客户端分别创建只读、读写或同步密钥。Windows 助手只用同步密钥。资料写入后，到「游戏档案」刷新并选择档案。

本机服务默认只监听回环地址。要用手机预览，请停止普通启动的服务，双击 **手机局域网预览.cmd**，电脑和手机在同一可信局域网打开终端显示的内网地址。HTTP 内网入口仅供访客阅读，手机管理、安装与受保护的连接请使用正式 HTTPS 地址。不要把本机服务器暴露到公网。

### 数据位置

- 本机业务数据、图片和随机私密配置保存在源码目录外。Windows 默认位置为 `%LOCALAPPDATA%\.weijing-training`，其他系统为 `~/.weijing-training`。设置 `WJ_HOME` 可以指定其他私有目录。首次运行前选好位置，重启时沿用同一目录。
- `private.json` 中的密钥应保存在个人加密备份中。不要提交或分享此文件。迁移业务数据需要原来的 `ARCHIVE_SECRET`，请单独保管。线上使用 Cloudflare Worker Secrets。
- 从正式源码包启动时，首次下载源码会按发布清单逐文件校验并生成本地发布副本。修改过的文件要重新从 Git 发布。下载只对应已发布的提交，不会打包本机工作目录中的其他文件。
- 打开网站、登录或同步都不会加载测试库。自动验证只向新建的临时数据库写入合成记录。

## 日常使用

- **训练首页** 按档案查看段位、赛季场次、胜率和积分变化。八维能力分析单独按英雄、位置和样本筛选。雷达支持放大和多选，历史区间按相同筛选条件下从新到旧的第 1～100 场计数，以真实可用场数为限。
- **排位记录** 每页 8 场。管理员从历史中挑选三场，修改轮次、替换对局、调序或开启下一轮。复盘文章关联实际对局后计入进度。新增战绩不会自动编入训练。
- **复盘中心** 包含对局复盘和游戏理解，支持关联战绩、图片、表格、流程图和峡谷图。目录每页 12 篇。文章与研究内容可通过已授权的 MCP 或 REST 写入。
- **英雄研究** 保留八位英雄。按英雄理解、对线博弈、出装与天赋组织内容。实际分路和基石决定可选方案，点击图标看详情。没有记录的栏目保留空状态。
- **主题与音乐** 支持换肤、减少动态效果和桌面安装。未境、逐星仅从网站总首页进入栏目时展示开场。手机支持上滑，电脑可点画面或双箭头。
- **双线配乐** 首次访问默认关闭。点顶栏喇叭播放或暂停，点旁边的 A/B 图标切换并播放，长按图标暂停。A 线为原配乐，B 线为主题曲。一首播完会自动切到另一条线。界面只显示线路和状态。
- **播放偏好** 在「设置 → 主题与音乐」调节音量或直接选线。当前浏览器记住播放开关、音量和各主题最后手选的线路。自动轮换不覆盖手选，浏览器限制自动播放时可点按恢复。「重置默认」将全部主题恢复为 A 线，保留音量和开关。
- **源计划 · A-01** 在支持鼠标悬停且窗口宽度至少为 900 像素的电脑上，从主题菜单选择，或在站点根地址后加 `?theme=project#/` 临时预览。点击封面后，左上进入训练，右下进入战斗档案，可查看排位记录和复盘中心。此主题隐藏英雄研究，切换到其他主题即可访问。
- **训练壁纸** 在源计划训练页点击英雄名，从 12 张壁纸中选图，也可以用左右方向键切换。点击背景查看完整壁纸，按 Esc 返回八维卡。卡片右上角可以筛选、查看排位与趋势、放大雷达图。
- **数据备份** 访客可下载公开发行版。管理员另可下载业务数据和完整备份。恢复前先校验，只向已初始化管理员的空环境写入。业务备份不含密码、会话、授权密钥和服务端密钥，ZIP 本身未加密。

## 部署和连接

| 工作 | 说明 |
| --- | --- |
| 首次配置域名、D1、R2、Secrets 与 GitHub Actions | [Cloudflare 部署](backend/README.md) |
| 从主分支自动发布、保护生产数据与切换文件存储 | [自动发布](docs/自动发布.md) |
| MCP 地址、密钥、可用操作和 OAuth | [独立服务快速启动](MCP-START.md) · [MCP](backend/MCP.md) |
| 国服助手安装、连接、判重、异常重试 | [Windows 战绩同步助手](helper/README.md) |
| REST、统计口径、数据迁移 | [接口](backend/API.md) · [统计](backend/stats.md) · [备份恢复](backend/archive.md) |
| 分辨率、立绘和场景分配 | [美术清单](docs/美术清单.md) |
| 资源、首屏、缓存策略及验证数据 | [性能与验收](docs/性能与验收.md) |

完整网站的公开内容由 `scripts/build-site.mjs` 构建。请勿把源码目录直接作为静态文件目录。完整站内置 MCP。正式环境另有独立的 [MCP 入口](https://weijing-mcp.shenbenchu-afk.workers.dev/mcp)，仅接受专用授权。正式站使用 D1 和私有 KV，原生 R2 适配保留。自动上线仅在显式配置了发布端的仓库生效。

## 开发与验证

```sh
pnpm --dir backend install --frozen-lockfile
node --test "tests/*.test.*"
pnpm --dir backend test
pnpm --dir backend run build
pnpm --dir backend run smoke
node scripts/build-site.mjs
```

浏览器验收另需在根目录执行 `pnpm install --frozen-lockfile`，用 `CHROME_PATH` 指向已安装的 Chrome 或执行 `pnpm exec playwright install chromium`。然后运行 `pnpm run test:all`。可用 `WJ_MEASURE` 指定测速 JSON 的输出路径。Windows 在 PowerShell 中使用 `./helper/Build.ps1 -Test` 编译并检查助手，然后回到根目录运行 `node helper/verify-site.mjs`。

主入口在 `src/app.js`，移动端适配在 `src/mobile/`，业务图表和阅读器在 `src/performance/`、`src/library/`。前后端共享定义和统计函数在 `src/shared/`。新增接口统一经过 `backend/worker.mjs` 的鉴权分派。扩展数据库时在 `backend/migrations/` 新增有序迁移，不改已经应用的文件。打包命令和验证顺序见部署说明。

# 未境之事 · Cloudflare 部署

完整站点使用一个 Worker 提供静态页面、REST、授权和 MCP。D1 绑定为 `DB`，私有 R2 绑定为 `BUCKET`。手机和电脑使用同一域名。独立 MCP ZIP 可单独运行后端，不含首页与 Windows 程序。

[接口](API.md) · [统计](stats.md) · [MCP](MCP.md) · [备份恢复](archive.md) · [助手](../helper/README.md)

## 本地开发

使用 Node.js 24 和 pnpm 11.25.0，Wrangler 版本随锁文件安装。完整网站在根目录运行 `node scripts/start.mjs`。本机首次设置、管理和访客预览由该入口处理。后端的独立验证命令在 `backend` 内运行。

```sh
pnpm install --frozen-lockfile
pnpm test
pnpm run build
pnpm run smoke
```

`smoke` 启动两套隔离 workerd、D1 和 R2，验证同步、REST、MCP、下载、异库恢复和拒绝重复恢复。设置 `WJ_TEST_RELEASE` 为同版 `backend/.local/release` 的绝对路径时还会用真实源码包检查源码和完整备份。

独立开发可复制 `.dev.vars.example` 为 `.dev.vars`，只填写临时开发值。执行 `pnpm run migrate:local` 和 `pnpm run dev`。另开终端在该目录运行 `node bootstrap.mjs http://127.0.0.1:8787`。本机调试用默认配置，若另行生成配置请留空 `PUBLIC_HOST`，以免开发服务器将本机 HTTP 请求改写成正式域名。Wrangler 的模拟存储和整站启动器的本机数据各自隔离。

## 准备生产资源

为这个网站单独创建空 D1、私有 R2 桶与 Worker。禁用 R2 公开访问及匿名自定义域名。不要使用已有站点的数据库做试部署。部署前在私有 GitHub 仓库及 Cloudflare 设置下表内容，所有真实值与源码分开保存。

| 配置位置 | 名称 | 用途 |
| --- | --- | --- |
| GitHub Actions Variables | `WORKER_NAME`、`D1_DATABASE_ID`、`D1_DATABASE_NAME`、`R2_BUCKET` | Worker 名、D1 UUID、数据库名、桶名 |
| GitHub Actions Variables | `PUBLIC_HOST`、`ZONE_NAME` | 可选。域名如 training.example.org，区域如 example.org。需要已代理的 Cloudflare DNS。这两项留空则使用 workers.dev |
| GitHub Actions Variables | `WJ_DEPLOY` | 仅值为 `true` 时允许 main 发布。环境名为 production |
| GitHub Actions Secrets | `CLOUDFLARE_ACCOUNT_ID`、`CLOUDFLARE_API_TOKEN` | 限目标账号的 Worker Scripts、D1、R2 写入和所用区域的路由权限，按需附读取权限。请勿使用全局密钥 |
| GitHub Actions Secrets | `R2_ACCESS_KEY_ID`、`R2_SECRET_ACCESS_KEY` | 仅源码包达到 300,000,000 字节时需要，供 AWS CLI v2 分段上传使用，限目标私有桶 |
| Worker Secrets | `PASSWORD_PEPPER`、`ARCHIVE_SECRET`、`BOOTSTRAP_TOKEN` | 三个独立的 32 随机字节值，推荐分别编码成 64 位十六进制。依次保护管理员密码、签名备份及首次初始化 |
| Worker Secrets | `MCP_CLIENT_ID`、`MCP_REDIRECT_URI`、`MCP_CLIENT_SECRET` | 只在启用预注册 OAuth 时配置，详见 MCP.md |

Worker 密钥在 Cloudflare 管理面板或通过 `pnpm exec wrangler secret put 名称 --config wrangler.generated.json` 交互输入。不要把密钥值写进命令行、Git、静态文件或工作流日志。保留签名密钥的安全离线备份，恢复时需要同一时期的值。直接更换密码保护密钥会导致旧密码失效。生产访问日志应避免记录请求头、Cookie、请求正文和 OAuth 回调参数。

## 完整站点首次上线

1. 将完整源码解压到私有项目。保留 `.github`、`.gitignore`、`.gitattributes`、锁文件与素材。根目录 `RELEASE.json` 和 `weijing-mcp.zip` 属于发行附加文件，已由 Git 忽略。检查 `git status` 和暂存清单，确认没有私密文件、数据库或历史压缩包，再将源码提交到 main。不要把源码根目录作为静态根目录。
2. 在 GitHub 配置变量、Secret 和 production 部署环境。默认只验证。设置 `WJ_DEPLOY=true` 后从 main 手动运行工作流，或推送已验证的 main 提交。首次部署前后配置 Worker Secrets，初始化令牌缺失时服务会拒绝创建管理员。
3. 用可信电脑在 `backend` 执行 `node bootstrap.mjs https://你的站点`，按隐藏提示输入初始化令牌和管理员密码。确认完成后从 Worker 移除 `BOOTSTRAP_TOKEN`。生产域名的网页不提供开放注册。
4. 打开 `/api/health` 核对 release 与 Git 提交 SHA 一致。首次 `/api/accounts` 为空。登录管理页，分别为每个 AI 客户端和同步助手生成专用授权。实际验证域名、触屏、桌面安装、下载与异库恢复。

`.github/workflows/task-c.yml` 使用 Linux 运行单元测试、构建、Worker 冒烟测试和浏览器验收。Windows 构建并检查同步助手，以合成数据验证 HTTP 传输。发布作业在两端通过后，从同一提交生成源码、MCP 和 EXE，校验发布物并在空环境恢复一次，依次上传私有发布物、执行 D1 增量迁移、切换 Worker 和静态资源。发布任务串行，自动部署只使用平台配置的凭据。

## 手工发布与独立服务

手工发布完整站点需要完整 Git 检出和同一提交的 `helper/dist/WJSync.exe`。Windows 在单独的 PowerShell 进程中运行 `./helper/Build.ps1 -Test`。在根目录执行 `node scripts/build-site.mjs` 后进入 `backend`。用环境变量传入上表的部署参数，并以有权限的 Wrangler 登录。前三条仅生成配置和发布文件并校验，第四条仅预演部署。最后三条会实际写入远程资源，先核对目标环境。

```sh
node configure.mjs
pnpm run release
node publish.mjs --check
pnpm exec wrangler deploy --dry-run --config wrangler.generated.json
node publish.mjs
pnpm exec wrangler d1 migrations apply DB --remote --config wrangler.generated.json
pnpm exec wrangler deploy --config wrangler.generated.json
```

`configure.mjs` 生成不入库的 `wrangler.generated.json`，根据完整站或独立包选择静态资源及路由。独立 MCP 包只需生成配置、预演、迁移和部署，跳过 `release` 与 `publish`。独立包没有同版本的网页源码发布物和 EXE，完整下载服务由完整站提供。整合站已经包含 MCP，常规部署无需再启动另一套服务。

## 版本、回退和容量

- 发布脚本以 Git 提交打包并检查文件字节是否与提交一致，拒绝常见敏感路径、站点密钥和取回失败的 Git LFS 指针。源包包含 `RELEASE.json` 及独立服务。私有 R2 的 `releases/<SHA>/` 存放源码、助手和清单。请保留当前及回退所需版本，避免给业务媒体设置过期规则。
- 数据库只追加迁移。升级前先做可恢复备份，切换版本时使用与数据库兼容的 Worker。文章、战绩和图片恢复只写入已初始化的空环境，不能覆盖已有记录。
- 预估容量时分别核对 [Workers](https://developers.cloudflare.com/workers/platform/limits/)、[D1](https://developers.cloudflare.com/d1/platform/limits/) 及 [R2](https://developers.cloudflare.com/r2/platform/limits/) 限制。源码单包须小于 4 GiB，业务完整备份支持 ZIP64。较大媒体、密码校验和恢复事务需在真实套餐下测试。遇到限额可改用分段导出或扩容。

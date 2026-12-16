# Calendar Studio

日历商城、生日贺卡、婚礼请柬、我的创作和收藏共用一个入口。商城展示 30 套全年日历，每套有 12 个可编辑的月份，支持单月、选月和全年解锁。

## 本地运行

使用 Node.js 24。在新克隆的目录运行 `npm ci`、`npm test`、`npm start`，访问 [Calendar Studio](http://127.0.0.1:8001/apps/calendar/)。根地址会跳转到新版商城。若需要完整字体选择器，在启动前用 `bash deploy/install-fonts.sh` 恢复带许可文本的 2,009 个字体家族。已有字体的工作目录可直接沿用。

## 单机部署

生产入口为 `https://calendarstudio.top`。请在有 Docker Compose 的新服务器上使用独立目录。仅将 HTTP 和 HTTPS 端口对外开放。确认域名已解析到服务器且 80 和 443 端口未被占用后启动代理。首次安装先恢复字体，压缩分卷和解压文件合计约需 5 GB 空间。

```sh
bash deploy/install-fonts.sh deploy/runtime/assets/fonts
docker compose -f deploy/compose.yaml up -d --build
docker compose -f deploy/compose.yaml ps
curl -fsS https://calendarstudio.top/api/calendar/state
```

升级时保留 `deploy/runtime` 和 Compose 数据卷，重新构建并启动服务。SQLite 和 TLS 证书独立持久化。支付默认关闭，图片生成需要单独配置服务密钥。运营与验收细节见 [运行和验收](Calendar-Launch.md)。

## 原单张创作室的静态预览

在项目根目录运行 `python3 -m http.server 8000 --bind 127.0.0.1`。打开 [首页](http://localhost:8000/) 进入 Calendar Studio 的静态预览。下列目录仍为贺卡工作台和旧模板提供支持。

| 目录                | 内容                                                         |
| ------------------- | ------------------------------------------------------------ |
| `apps/mobile/`      | 手机首页、分类、底部导航、分组编辑栏及样式                   |
| `apps/desktop/`     | 桌面首页、目录、编辑侧栏及样式                               |
| `packages/core/`    | 模板库、编辑和历史记录、收藏和草稿、解锁规则、SVG 与导出数据 |
| `packages/browser/` | 两端的操作接线、存储迁移、图片处理与下载                     |

两个入口在同一个浏览器、同一站点地址下共享草稿、收藏和模拟解锁记录。首次读取时会合并同源下的旧版数据。同 ID 的草稿采用更新时间较新的一条，原始记录保留。旧版若从本地文件打开、运行在另一个域名或端口，浏览器会将它的存储与此站点隔离。

原单张创作室保留本地草稿和模拟解锁。它的本地记录与 Calendar Studio 付费账号独立。

## 冬青水彩日历

从首页或「个性日历」打开「冬青水彩」。这款模板支持顶部插画和全幅照片、独立的标题与日期样式、星期起始日、重要日期标记、纸纹和局部模糊。全幅照片默认直接显示，日期区模糊可手动开启。导出包括 1080 × 1920 的 PNG / JPG、自带插画的 SVG 和全年可打印 HTML。

- `packages/core/calendar.mjs` 定义画布、插画位、排版参数、默认值和水彩风格，也负责生成公历月份数据。
- `packages/core/calendar-art.mjs` 将模板配置和草稿渲染为同一份 SVG，供实时预览与下载使用。
- `packages/browser/calendar-panel.mjs` 提供图片、文字、日历、效果四组编辑控件。手机和桌面共用控件和草稿数据。

### 连接千问图片生成服务

使用 Node.js 22 或更新版本。通过本机环境变量提供 `DASHSCOPE_API_KEY`，从项目目录运行 `node server.mjs` 后打开 [本地生成版](http://127.0.0.1:8001/)。也可以把 `DASHSCOPE_API_KEY` 放在站点目录以外的私有文件里，用 `node --env-file=/path/to/qwen.env server.mjs` 启动。

默认使用千问 AI 平台的 `qwen-image-2.1-turbo`。使用百炼签发的密钥时，可通过 `DASHSCOPE_BASE_URL` 指定密钥所属地域的 DashScope 地址，包含 `/api/v1`。可通过 `LITTLE_RITUALS_IMAGE_MODEL` 更换支持同步 Base64 输出的千问图像模型。

在「冬青水彩」上传照片，选择「顶部插画位」，点击「转成植物水彩」。每次点击只向千问请求一张图。服务端从 `packages/server/calendar-style.mjs` 按 `styleId` 选取提示词和参考插画。用户预览后点击「应用到日历」，可以在原图和生成图之间切换。选「整页背景」时直接显示上传原图。

通过 `python3 -m http.server` 运行或打开离线体验文件时，可以使用原图编辑、预览和导出。图片生成走 Node.js 服务的 `/api/calendar-style`。

## 自动化字体库

手机和电脑共用字体选择器。日历的月份标题、日期网格、寄语可以分别设置。其他模板的字体入口位于文字样式中。平台字体按 ID、版本、样式与字重保存，旧版草稿的系统字体也能正常打开。

`scripts/sync_fonts.py` 独立于网站运行。同步时生成 `assets/fonts/catalog.json`、版本化 WOFF2 字符分片、矢量预览和原始授权。网页只读取活动目录和预览图，选中字体或打开已有作品后按实际字符加载文件。Node 本地服务对版本目录使用长期缓存，对目录文件重新验证。CDN 可为同一路径配置相同策略。

```sh
python3 -m venv .font-venv
.font-venv/bin/python -m pip install -r scripts/font-requirements.txt
.font-venv/bin/python scripts/sync_fonts.py
```

- 默认运行 Google Fonts GitHub、Fontsource、Google Fonts Developer API、Windfonts 字体及授权仓库、中文网字计划、猫啃网。Google Developer 源需要环境变量 `GOOGLE_FONTS_API_KEY`。GitHub API 可使用 `GITHUB_TOKEN` 提高读取限额。
- 用 `--source` 选择来源，可重复传入。离线导入用 `--source local --local DIR`，每个字体子目录放上游字体原件、原始 `OFL.txt` 和只有来源 URL 的 `source.txt`。
- 从 OpenFont Manager 下载 ZIP 时勾选「include licence texts」，然后用 `.font-venv/bin/python scripts/sync_fonts.py --openfont-zip /path/to/openfont-bundle.zip` 导入。同步逐家族校验许可和字体文件，允许仅支持其他文字的家族，并保留每个家族附带的授权文本。下载包可能缺少部分字体，导入结果见 `scripts/font-inventory.json`。
- 可把上述同步命令放到定时任务中运行。同步使用文件锁、HTTP 缓存和版本指纹。部分来源失败时会保留已发布资源、输出报告并返回非零退出码。旧版本目录仍供已有作品使用。
- 自动上线需要原始 OFL 1.1 授权、允许嵌入的字体文件、完整英文字母及数字、至少 95% 的 GB2312 一级汉字或 Big5 常用字覆盖，以及默认中文预览所需字符。其他授权、授权冲突或材料缺失进入待审核。明确禁止所需使用方式的字体会被拒绝。Coverage 指标按实际字体字符映射计算。
- 每次同步将完整候选、审批状态、覆盖率、来源错误及公开清单写入 `scripts/font-inventory.json`。已发布字体的具体字重、样式、可变轴、Unicode 范围和上游文件哈希见对应版本的 `font.json`。字体风格标签按字体名称、元数据及来源分类推断。
- 导出 SVG 或全年日历时会嵌入图中实际使用的字体分片和版权信息。PNG、JPG 和当前页打印/PDF 在字体加载后生成。自托管字体缺字或加载失败时会显示原因并暂停导出。

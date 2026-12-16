# Calendar Studio 运行与上线检查

本项目保留原有单张、贺卡和请柬入口。新增服务采用 Node.js 和 SQLite，适用于一台服务实例、一个持久化磁盘、一个 HTTPS 域名。管理员上传的图片和预览存为数据库中的 WebP。备份同时包含账号、会话、个人照片、事件、订单和插画，请限制访问并加密保存。多个应用节点不能共享本地文件副本。

## 首次运行

建议使用 Node.js 24，已在 Node.js 22.15.0 运行后端测试。请在原工程目录操作。迁移包省略了原有的大体积字体库，部署时沿用项目中的 assets/fonts 目录及授权文件。

```sh
npm ci
npm test
npm start
```

打开 http://127.0.0.1:8001/apps/calendar/ 。无 CALENDAR_DATA_DIR 时为本机临时数据库，重启后清空。仅使用 Python 静态站点时可逐张试编辑所有系列月份、保存本机草稿、编辑并下载基础日历，也可从商城直接打开 34 张单张日历。缺图月份保留空白插画位。试编辑不发放使用权，正式应用和导出仍需解锁。照片与排版会自动保存在本机，访客草稿在同一浏览器内可见，共用设备请在编辑结束后清除本月草稿。正式数据库、私钥、备份和环境文件必须放在任何静态站点服务范围以外。不要把用户主目录作为线上站点根目录。

持久化时，设置 CALENDAR_DATA_DIR 为私有绝对目录。运行服务和管理命令必须使用同一目录、同一 PAYMENT_MODE。先注册账号，核对用户名确由运营人员持有，再由服务器管理员执行以下命令授予或撤销后台权限。变更会注销该账号已有会话。

```sh
npm run admin -- operator_name grant
npm run admin -- operator_name revoke
```

正式页面由反向代理提供 HTTPS 并原样转发 Host，设置 PUBLIC_ORIGIN 为不含尾斜线的源地址，应用只允许该站点发起写请求。生产环境配置请求频率限制、上传上限 13 MB、120 秒以上的图片转换超时、日志脱敏及告警。应用仅在明确配置 PUBLIC_ORIGIN 后使用 BIND_HOST。容器部署可使用 Dockerfile，持久卷挂在 /data，确保 node 用户可写，仅让代理访问内部 8001 端口。容器配置尚未实机构建验证。

## 收款配置

单张模板、三个内置系列的已有月份默认按 9.90 元销售。按月销售时，其他月份通过审核后即可单卖。整套及组合包仍需对应的完整系列发布。静态页面可在本机保留待付款记录，同一来源接通服务后可到订单页提交。服务端未开启支付渠道时可以下单、查看或取消待付款订单，接通渠道后可继续支付。确认到账前不会发放新授权。

PAYMENT_MODE 默认 off。sandbox 使用独立的 sandbox.sqlite，仅配置 Stripe 测试和支付宝沙箱。live 和 off 使用 calendar.sqlite。禁止用真实资料做测试。密钥只放服务器环境或只读密钥挂载中。重启后生效。所有商品目前用人民币分存储，后台以元配置，首批默认单月 9.90 元、整套 69.90 元、三套组合 199 元。已有月份与整套重叠时会提示全价，不自动抵扣。订单按购买时的金额和月份范围快照发放，完整退款撤销该订单授权，部分退款暂保留原权限。退款由商户后台发起，本站处理通知和查单。

| 渠道 | 环境变量 | 回调路径 | 实现范围 |
|---|---|---|---|
| Stripe Checkout | STRIPE_SECRET、STRIPE_WEBHOOK | /api/calendar/hook/stripe | 托管收银台。订阅 checkout.session.completed、checkout.session.async_payment_succeeded、checkout.session.expired、charge.refunded、refund.updated、refund.created。使用相同模式的密钥和 Webhook 密钥 |
| 支付宝 | ALI_APP_ID、ALI_SELLER_ID、ALI_PRIVATE_FILE、ALI_PUBLIC_FILE | /api/calendar/hook/alipay | 电脑网站和手机网站，RSA2 公钥模式。私钥文件为应用私钥，公钥文件为支付宝公钥。沙箱用独立配置 |
| 微信支付 | WX_APP_ID、WX_MCH_ID、WX_SERIAL、WX_PRIVATE_FILE、WX_PUBLIC_ID、WX_PUBLIC_FILE、WX_V3_KEY | /api/calendar/hook/wechat | 直连商户 Native 二维码，商户证书序列号、商户私钥、微信支付公钥 ID 和文件、32 字节 API v3 密钥。另在商户侧配置退款成功通知。当前代码仅 live 开启微信，未接 JSAPI 或 H5 唤起 |

回调地址为 PUBLIC_ORIGIN 拼接上表路径。代理需保留原始报文、签名请求头、查询参数和请求体编码。订单页支持查询与继续支付。微信查单返回退款状态时仍需核对实际退款成功通知，不能据此推断全额退款。授权基于商户返回的验签结果，前端支付跳转页面不发放权限。单张日历的购买入口与日历商城共用结算和账号授权。单张和系列月份为独立商品，三张系列插画也有单张版本。现有单张库素材和字体的外部发布权仍应逐项确认。

## 发布验收

1. 查看 Calendar-Assets.md。管理员补齐各系列 12 个月并确认权利来源，检查实际版式和日期区域，配置各商品。已有订单的月份不能原地替换。下架只停止新销售，已购用户仍可使用。
2. 运行 npm test。这里的渠道测试使用本地证书与模拟响应，无法代替商户验收。单张旧版入口为 /apps/desktop/ 与 /apps/mobile/。在原浏览器和原域名下复核既有草稿、收藏、照片裁切、字体、标记、撤销、打印和导出。
3. 在专用 HTTPS 沙箱数据库发布一套已审核的测试系列。安装 Playwright 浏览器后执行下列命令。脚本检查 sandbox 标志，注册一次性账号并打开真实测试收银台，由测试人员完成渠道测试付款。脚本继续检查权限、换月、闰日事件、刷新和两种 PNG 下载。脚本不使用真实扣款凭证。

```sh
npx playwright install chromium
CALENDAR_E2E_ORIGIN=https://test.example.com E2E_PROVIDER=stripe npm run test:browser
CALENDAR_E2E_ORIGIN=https://test.example.com E2E_PROVIDER=alipay npm run test:browser
```

4. 补做真实渠道单月、组合包、退款、重复通知、中断后查单、取消订单、越权、多人跨设备保存及 12 页打印验收。微信需使用商户可用的正式联调方式单独验收，不得用本地签名测试冒充微信沙箱。若未验收，保持渠道关闭。不要把测试订单导入生产数据。
5. 确认账号找回与客服处理、商用授权、隐私与用户条款、退款说明、经营主体、税务及上线地区相关要求。当前账号使用用户名和密码，尚无自助找回、二次验证或邮件通知。正式运营前需明确账号恢复机制。启用图片转换还需配置 DASHSCOPE_API_KEY，向用户说明数据流向并核对用量及隐私设置。
6. 按需执行 npm run backup -- /private/backup/unique-name.sqlite。脚本要求新路径并校验备份。恢复时先在独立空目录用副本测试，确认账号、授权、事件和图片可读，复核之后的支付流水和会话失效情况。生产切换前保存当前数据并停止写入。
7. npm run check:release 将读取当前目录配置和数据库，存在缺项时退出码为 1。它无法判定签约资格、图片原创性、真实支付或安全审核结果。以上各项均通过后再对外开放。

# Calendar Studio 运行与上线检查

本项目保留原有单张、贺卡和请柬入口。新增服务采用 Node.js 和 SQLite，适用于一台服务实例、一个持久化磁盘、一个 HTTPS 域名。管理员上传的图片和预览存为数据库中的 WebP。备份同时包含账号、会话、个人照片、事件、订单和插画，请限制访问并加密保存。多个应用节点不能共享本地文件副本。

## 首次运行

建议使用 Node.js 24，已在 Node.js 22.15.0 运行后端测试。请在原工程目录操作。迁移包省略了原有的大体积字体库，部署时沿用项目中的 assets/fonts 目录及授权文件。

```sh
npm ci
npm test
npm start
```

打开 http://127.0.0.1:8001/apps/calendar/ 。无 CALENDAR_DATA_DIR 时使用临时数据库，重启后清空。仅使用静态站点时可以试编辑、保存本机草稿和待付款记录，无法收款。商城提供 30 套全年日历。

持久化时，设置 CALENDAR_DATA_DIR 为私有绝对目录。运行服务和管理命令必须使用同一目录、同一 PAYMENT_MODE。先注册账号，核对用户名确由运营人员持有，再由服务器管理员执行以下命令授予或撤销后台权限。变更会注销该账号已有会话。

```sh
npm run admin -- operator_name grant
npm run admin -- operator_name revoke
```

正式页面由反向代理提供 HTTPS 并原样转发 Host，设置 PUBLIC_ORIGIN 为不含尾斜线的源地址，应用只允许该站点发起写请求。生产环境配置请求频率限制、上传上限 13 MB、120 秒以上的图片转换超时、日志脱敏及告警。应用仅在明确配置 PUBLIC_ORIGIN 后使用 BIND_HOST。容器部署可使用 Dockerfile，持久卷挂在 /data，确保 node 用户可写，仅让代理访问内部 8001 端口。

## PayPal 海外收款

生产站选择 `PAYMENT_PROVIDER=paypal`。默认 `PAYMENT_MODE=off`，展示美元价格，允许保存待付款订单。单月 US$2.99，全年 US$19.99，选月按月累加，补齐全年按原有的剩余月数比例计算。原人民币订单继续按人民币显示，无法直接改成美元扣款。人民币后台调价只影响原人民币价目表。美元价格独立维护在 `packages/core/pricing.mjs`。

1. 在 [PayPal 中国](https://www.paypal.cn/) 注册企业卖家，核实数字日历类别、全球收单、REST API 和美元收款权限。在 [开发者后台](https://developer.paypal.com/dashboard/applications) 为正确的收款账户创建应用，分别管理测试与正式凭据。
2. 在同一应用中添加 Webhook。正式地址为 `https://calendarstudio.top/api/calendar/hook/paypal`，沙箱使用独立测试域名。订阅 `CHECKOUT.ORDER.APPROVED`、`CHECKOUT.PAYMENT-APPROVAL.REVERSED`、`PAYMENT.CAPTURE.COMPLETED`、`PAYMENT.CAPTURE.PENDING`、`PAYMENT.CAPTURE.DECLINED`、`PAYMENT.CAPTURE.REFUNDED` 和 `PAYMENT.CAPTURE.REVERSED`。保留原始通知和全部 PayPal 签名头。
3. 使用独立测试站配置 `PAYMENT_MODE=sandbox`、`PAYMENT_PROVIDER=paypal`、HTTPS 的 `PUBLIC_ORIGIN` 和独立的 `CALENDAR_DATA_DIR`。通过安全渠道为 `PAYPAL_CLIENT_ID`、`PAYPAL_SECRET`、`PAYPAL_WEBHOOK_ID`、`PAYPAL_MERCHANT_ID` 配置沙箱值或同名加 `_FILE` 的只读路径，每项仅选一种。不要把密钥提交到代码库或聊天中。测试买家与卖家必须分开，切勿用真实银行卡测试。
4. 通过 PayPal 账户开通访客结账。独立卡按钮需商户具备相应能力，并设置 `PAYPAL_CARD=on`。Google Pay 需先向 PayPal 申请高级版及支付方式权限，并在 [Google Pay 控制台](https://pay.google.com/business/console) 提交真实商家和网站进行审核。获批后设置 `PAYPAL_GOOGLE_PAY=on` 和 `GOOGLE_PAY_MERCHANT_ID`。两个按钮分别经过平台和设备资格检查，不符合条件时仍可使用 PayPal 托管结账。
5. 验收单月、多选、补齐和全年。验证取消再支付、扣款回跳与通知的到达顺序、部分及全额退款。支付页只向本站发送订单 ID，卡资料和钱包凭据由对应平台处理。服务器按收到的买家批准发起幂等收款，只有核验订单、收款方、币种和已完成的扣款金额后才解锁。查询交易本身不会扣款。

### 生产启用

在服务器项目目录外的 `/etc/calendarstudio/paypal/` 分别保存 `client-id`、`secret`、`webhook-id` 和 `merchant-id`，各文件只存一行正式值。容器中的 node 用户需能读取文件。密钥通过只读挂载传入，严禁把文件放进网页或镜像。先确认账户、签名和退款测试都通过。以下配置检查只检验格式，不会代替真实平台验证。

```sh
docker compose -f deploy/compose.yaml -f deploy/compose.paypal.yaml run --rm --no-deps studio node scripts/check-release.mjs --paypal
docker compose -f deploy/compose.yaml -f deploy/compose.paypal.yaml up -d --build --wait
```

启用后确认 `/api/calendar/state` 仅显示 `paypal`，币种为 `USD`，`sandbox` 和 `temporary` 均为 false。后续发布保留两个配置文件。只用基础 Compose 会关停真实支付和通知入口。切换或停用前须核对未结清订单。禁止将测试数据库覆盖正式数据卷。

## 备用 Stripe Checkout

选择备用配置时仅启用 Stripe 托管收银台，使用银行卡单次付款。钱包是否显示由 Stripe 根据账户、设备和购买环境决定。商品以人民币分计价，默认单月 9.90 元，全年 69.90 元，多选和补齐全年由服务器重新计价。上线前确认账户可以按 CNY 收款，覆盖最小订单金额。贺卡和请柬仍沿用本机模拟解锁。

- 默认 `off` 可保存、查看和取消待付款订单。开启后可在订单页继续支付。只有服务端确认支付才发放账号权益。
- 测试用独立 HTTPS 站点和数据目录，设置 `PAYMENT_MODE=sandbox`，使用 `sandbox.sqlite` 和测试密钥。生产站禁止切到测试数据库。
- `live` 和 `off` 共用 `calendar.sqlite`。服务器只需 Stripe API 密钥及对应环境的 Webhook 签名密钥。优先用受限密钥，允许创建、读取和列出 Checkout Sessions，并允许读取相关 PaymentIntents、Charges 和 Refunds。验证权限时使用沙箱。不要把密钥放入代码、网站、日志、聊天或命令历史。
- 在 [Stripe Workbench](https://dashboard.stripe.com/webhooks) 添加本账户的标准快照事件通知。正式地址为 `https://calendarstudio.top/api/calendar/hook/stripe`。测试站换为测试域名。启用 `checkout.session.completed`、`checkout.session.expired`、`checkout.session.async_payment_succeeded`、`checkout.session.async_payment_failed`、`charge.refunded`、`refund.created`、`refund.updated`。代理须保留原始请求体和 Stripe-Signature。
- 支付返回页仅触发当前账号已知订单的核对。关闭收银台可继续付款，过期后先由服务器向 Stripe 查证。由商家在 Stripe 发起退款，全额退款撤销对应订单权益，部分退款保留权益。重复事件不重复授权。

### 在服务器上启用 Stripe

基础 Compose 默认不开启收款。完成沙箱验收后，通过服务器的安全文件传输渠道，在项目目录之外分别放入 `/etc/calendarstudio/stripe/api-key` 和 `/etc/calendarstudio/stripe/webhook-secret`。每个文件仅一行密钥值，允许容器 node 用户读取并限制其他用户访问。确认密钥、签名和事件端点属于同一 Stripe 账户及环境。两文件以只读方式挂载，启用前先执行检查。

```sh
docker compose -f deploy/compose.yaml -f deploy/compose.stripe.yaml run --rm --no-deps studio node scripts/check-release.mjs --stripe
docker compose -f deploy/compose.yaml -f deploy/compose.stripe.yaml up -d --build --wait
```

`--stripe` 只检查配置格式。启用后确认 `/api/calendar/state` 仅返回 `channels: ["stripe"]` 且 `sandbox` 为 false。后续发布保留两个 -f 参数。只使用基础 Compose 重新启动将关闭收款和回调，停用前核对未完成交易，恢复后补发期间的事件。无容器时可指定 `STRIPE_SECRET_FILE` 和 `STRIPE_WEBHOOK_FILE`，或由密钥管理器注入 `STRIPE_SECRET` 和 `STRIPE_WEBHOOK`。每一项只选一种来源。

## 发布验收

1. 查看 Calendar-Assets.md。核对内置系列的 12 个月插画、日期区域、商品和授权。管理员上传的系列另行完成发布审核。已有订单的月份不能原地替换。下架只停止新销售，已购用户仍可使用。
2. 运行 npm test。这里的渠道测试使用本地证书与模拟响应，无法代替商户验收。单张旧版入口为 /apps/desktop/ 与 /apps/mobile/。在原浏览器和原域名下复核既有草稿、收藏、照片裁切、字体、标记、撤销、打印和导出。
3. 在专用 HTTPS 沙箱数据库发布一套已审核的测试系列。安装 Playwright 浏览器后执行下列命令。脚本检查 sandbox 标志，注册一次性账号并打开真实测试收银台，由测试人员完成渠道测试付款。脚本继续检查权限、换月、闰日事件、刷新和两种 PNG 下载。脚本不使用真实扣款凭证。

```sh
npx playwright install chromium
CALENDAR_E2E_ORIGIN=https://test.example.com E2E_PROVIDER=paypal npm run test:browser
```

4. 补做真实渠道单月、组合包、退款、重复通知、中断后查单、取消订单、越权、多人跨设备保存及 12 页打印验收。若未验收，保持渠道关闭。不要把测试订单导入生产数据。
5. 确认账号找回与客服处理、商用授权、隐私与用户条款、退款说明、经营主体、税务及上线地区相关要求。当前账号使用用户名和密码，尚无自助找回、二次验证或邮件通知。正式运营前需明确账号恢复机制。启用图片转换还需配置 DASHSCOPE_API_KEY，向用户说明数据流向并核对用量及隐私设置。
6. 按需执行 npm run backup -- /private/backup/unique-name.sqlite。脚本要求新路径并校验备份。恢复时先在独立空目录用副本测试，确认账号、授权、事件和图片可读，复核之后的支付流水和会话失效情况。生产切换前保存当前数据并停止写入。
7. npm run check:release 将读取当前目录配置和数据库，存在缺项时退出码为 1。它无法判定签约资格、图片原创性、真实支付或安全审核结果。以上各项均通过后再对外开放。

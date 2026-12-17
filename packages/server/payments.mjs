import { createHmac, timingSafeEqual, sign, verify, createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js';
import { key, check, digest } from './database.mjs';
import { paypal } from './paypal.mjs';

const now = () => Math.floor(Date.now() / 1000);
const signed = (data, pem) => sign('sha256', Buffer.from(data), pem).toString('base64');
function verifyRSA(data, sig, pem) {
  check(sig && verify('sha256', Buffer.from(data), pem, Buffer.from(sig, 'base64')), '支付签名无效', 403);
}
function timely(timestamp) {
  check(Math.abs(now() - Number(timestamp)) <= 300, '回调已过期', 403);
}
const cents = (value) => {
  check(/^\d+(\.\d{1,2})?$/.test(String(value)));
  return Math.round(Number(value) * 100);
};
const pending = (id, status = 'pending') => ({ id, status });
const receipt = (id, payment, amount, refund = 0) => ({
  id,
  payment,
  amount,
  refund,
  status: refund >= amount ? 'refunded' : refund > 0 ? 'partial' : 'paid',
});
async function send(fetcher, url, options) {
  const response = await fetcher(url, {
    ...options,
    redirect: 'error',
    signal: AbortSignal.timeout(12000),
  });
  check(response.ok, '支付渠道暂时不可用，请稍后在订单页重试', 502);
  return response;
}
function qr(code) {
  check(/^weixin:\/\/wxpay\//.test(code));
  const q = new QRCode(-1, 0);
  q.addData(code);
  q.make();
  const path = q.modules
    .flatMap((row, y) => row.map((on, x) => (on ? 'M' + x + ' ' + y + 'h1v1h-1z' : '')))
    .join('');
  return (
    'data:image/svg+xml;base64,' +
    Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg" viewBox="-4 -4 ' +
        (q.moduleCount + 8) +
        ' ' +
        (q.moduleCount + 8) +
        '"><rect x="-4" y="-4" width="100%" height="100%" fill="white"/><path d="' +
        path +
        '"/></svg>',
    ).toString('base64')
  );
}

export function stripe({ secret, webhook, origin, fetcher = fetch }) {
  const live = /^(?:sk|rk)_live_/.test(secret);
  const endpoint = 'https://api.stripe.com/v1/checkout/sessions';
  const headers = { Authorization: 'Bearer ' + secret };
  const paymentOf = (s) => s.payment_intent?.id ?? s.payment_intent;
  const matches = (s) =>
    s?.livemode === live &&
    s.mode === 'payment' &&
    s.currency === 'cny' &&
    typeof s.id === 'string' && s.id.startsWith('cs_') &&
    typeof s.client_reference_id === 'string' && s.client_reference_id.length > 0 &&
    s.metadata?.order === s.client_reference_id;
  function verifyOrder(s, o) {
    check(
      matches(s) && s.client_reference_id === o.id && s.amount_total === o.amount &&
        (!o.checkout || s.id === o.checkout),
      'Stripe 收银台与订单不匹配',
      409,
    );
  }
  function session(s, failed = false) {
    const id = s.client_reference_id;
    check(matches(s) && Number.isSafeInteger(s.amount_total) && s.amount_total > 0);
    if (s.payment_status !== 'paid') {
      const status = failed || s.status === 'expired' ? 'closed' : 'pending';
      return { ...pending(id, status), checkout: s.id };
    }
    const payment = paymentOf(s);
    check(typeof payment === 'string' && payment.startsWith('pi_') && !failed && s.status !== 'expired');
    const charge = s.payment_intent?.latest_charge;
    const refunds = charge?.refunds?.data;
    // A newly created refund can still fail. Only revoke access after it succeeds.
    let refund = !refunds && charge?.refunded ? s.amount_total : 0;
    for (const r of refunds || []) {
      if (r.status !== 'succeeded') continue;
      check(Number.isSafeInteger(r.amount) && r.amount > 0 && (!r.currency || r.currency === s.currency));
      refund += r.amount;
    }
    check(refund <= s.amount_total);
    return { ...receipt(id, payment, s.amount_total, refund), checkout: s.id };
  }
  return {
    async start(o) {
      const body = new URLSearchParams({
        mode: 'payment',
        'payment_method_types[0]': 'card',
        client_reference_id: o.id,
        'metadata[order]': o.id,
        'payment_intent_data[metadata][order]': o.id,
        'line_items[0][price_data][currency]': 'cny',
        'line_items[0][price_data][unit_amount]': o.amount,
        'line_items[0][price_data][product_data][name]': o.name,
        'line_items[0][quantity]': 1,
        success_url: origin + '/apps/calendar/?return=stripe&order=' + encodeURIComponent(o.id) + '#orders',
        cancel_url: origin + '/apps/calendar/?return=cancel#orders',
        expires_at: Math.floor(o.created / 1000) + 3600,
      });
      const s = await (
        await send(fetcher, endpoint, {
          method: 'POST',
          body,
          headers: { ...headers, 'Idempotency-Key': o.id },
        })
      ).json();
      verifyOrder(s, o);
      check(new URL(s.url).origin === 'https://checkout.stripe.com');
      return { link: s.url, checkout: s.id };
    },
    async findOrder(payment) {
      if (typeof payment !== 'string' || !payment.startsWith('pi_')) return null;
      const url = endpoint + '?' + new URLSearchParams({ payment_intent: payment, limit: 2 });
      const { data, has_more } = await (await send(fetcher, url, { headers })).json();
      if (has_more || data?.length !== 1) return null;
      const s = data[0];
      return matches(s) && paymentOf(s) === payment ? s.client_reference_id : null;
    },
    async query(o) {
      check(o.checkout, '请先重新打开收银台');
      const s = await (
        await send(
          fetcher,
          endpoint +
            '/' +
            encodeURIComponent(o.checkout) +
            '?expand[]=payment_intent.latest_charge.refunds',
          { headers },
        )
      ).json();
      verifyOrder(s, o);
      // Expanded lists only include the first page of refunds.
      const charge = s.payment_intent?.latest_charge;
      let page = charge?.refunds;
      while (page?.has_more) {
        const cursor = page.data.at(-1)?.id;
        check(charge.id && cursor, 'Stripe 退款记录不完整', 502);
        const params = new URLSearchParams({ charge: charge.id, starting_after: cursor, limit: 100 });
        page = await (await send(fetcher, 'https://api.stripe.com/v1/refunds?' + params, { headers })).json();
        check(page.data.at(-1)?.id !== cursor, 'Stripe 退款记录不完整', 502);
        charge.refunds.data.push(...page.data);
      }
      return session(s);
    },
    notify(raw, h) {
      const parts = (h['stripe-signature'] || '').split(',').map((p) => p.trim());
      const t = parts.find((p) => p.startsWith('t='))?.slice(2);
      timely(t);
      const mac = createHmac('sha256', webhook)
        .update(t + '.' + raw)
        .digest();
      check(
        parts.some(
          (p) => /^v1=[a-f0-9]{64}$/.test(p) && timingSafeEqual(mac, Buffer.from(p.slice(3), 'hex')),
        ),
        '签名无效',
        403,
      );
      const event = JSON.parse(raw),
        s = event.data.object;
      check(event.livemode === live && typeof event.id === 'string' && event.id.length > 0);
      const refundEvents = ['charge.refunded', 'charge.refund.updated', 'refund.updated', 'refund.created'];
      if (refundEvents.includes(event.type)) {
        const payment = paymentOf(s);
        if (typeof payment !== 'string' || !payment.startsWith('pi_')) return null;
        return { payment, query: true, event: event.id };
      }
      if (!s.metadata?.order) return null;
      if (
        ![
          'checkout.session.completed',
          'checkout.session.async_payment_succeeded',
          'checkout.session.async_payment_failed',
          'checkout.session.expired',
        ].includes(event.type)
      )
        return null;
      if (event.type === 'checkout.session.expired') check(s.status === 'expired');
      return { ...session(s, event.type === 'checkout.session.async_payment_failed'), event: event.id };
    },
  };
}

export function wechat({
  app,
  merchant,
  serial,
  privateKey,
  publicKey,
  publicId,
  v3,
  origin,
  fetcher = fetch,
}) {
  function signature(raw, h) {
    const t = h['wechatpay-timestamp'],
      n = h['wechatpay-nonce'];
    timely(t);
    check(h['wechatpay-serial'] === publicId && n);
    verifyRSA([t, n, raw, ''].join('\n'), h['wechatpay-signature'], publicKey);
  }
  async function request(path, payload) {
    const body = payload ? JSON.stringify(payload) : '',
      method = payload ? 'POST' : 'GET',
      t = now(),
      n = key();
    const sig = signed([method, path, t, n, body, ''].join('\n'), privateKey);
    const authorization =
      'WECHATPAY2-SHA256-RSA2048 mchid="' +
      merchant +
      '",nonce_str="' +
      n +
      '",timestamp="' +
      t +
      '",serial_no="' +
      serial +
      '",signature="' +
      sig +
      '"';
    const res = await send(fetcher, 'https://api.mch.weixin.qq.com' + path, {
      method,
      body: body || undefined,
      headers: {
        Authorization: authorization,
        'Content-Type': 'application/json',
        Accept: 'application/json',
        'Wechatpay-Serial': publicId,
      },
    });
    const raw = await res.text();
    signature(raw, Object.fromEntries(res.headers));
    return JSON.parse(raw);
  }
  function trade(s) {
    check(s.mchid === merchant && s.appid === app);
    if (!['SUCCESS', 'REFUND'].includes(s.trade_state))
      return pending(
        s.out_trade_no,
        ['CLOSED', 'REVOKED', 'PAYERROR'].includes(s.trade_state) ? 'closed' : 'pending',
      );
    check(s.amount.currency === 'CNY');
    if (s.trade_state === 'REFUND') return { ...pending(s.out_trade_no), review: true };
    return receipt(s.out_trade_no, s.transaction_id, s.amount.total);
  }
  return {
    async start(o) {
      const result = await request('/v3/pay/transactions/native', {
        appid: app,
        mchid: merchant,
        description: o.name.slice(0, 38),
        out_trade_no: o.id,
        time_expire: new Date(o.created + 3600000)
          .toISOString()
          .replace('.000Z', '+00:00')
          .replace(/\.\d{3}Z$/, '+00:00'),
        notify_url: origin + '/api/calendar/hook/wechat',
        amount: { total: o.amount, currency: 'CNY' },
      });
      return { link: qr(result.code_url) };
    },
    async query(o) {
      return trade(await request('/v3/pay/transactions/out-trade-no/' + o.id + '?mchid=' + merchant));
    },
    notify(raw, h) {
      signature(raw, h);
      const event = JSON.parse(raw),
        r = event.resource;
      check(r.algorithm === 'AEAD_AES_256_GCM');
      const cipher = Buffer.from(r.ciphertext, 'base64');
      const decipher = createDecipheriv('aes-256-gcm', Buffer.from(v3), r.nonce);
      decipher.setAAD(Buffer.from(r.associated_data || ''));
      decipher.setAuthTag(cipher.subarray(-16));
      const s = JSON.parse(Buffer.concat([decipher.update(cipher.subarray(0, -16)), decipher.final()]));
      if (event.event_type === 'REFUND.SUCCESS') {
        check(s.mchid === merchant && s.refund_status === 'SUCCESS' && s.refund_id);
        return {
          ...receipt(s.out_trade_no, s.transaction_id, s.amount.total, s.amount.refund),
          increment: true,
          event: 'refund-' + s.refund_id,
        };
      }
      if (event.event_type !== 'TRANSACTION.SUCCESS') return null;
      return { ...trade(s), event: event.id };
    },
  };
}

function canonical(params) {
  return Object.keys(params)
    .sort()
    .filter((k) => params[k] !== '' && k !== 'sign')
    .map((k) => k + '=' + params[k])
    .join('&');
}
export function alipay({ app, seller, privateKey, publicKey, origin, live, fetcher = fetch }) {
  const gateway = live
    ? 'https://openapi.alipay.com/gateway.do'
    : 'https://openapi-sandbox.dl.alipaydev.com/gateway.do';
  const shanghai = (t) => new Date(t + 28800000).toISOString().slice(0, 19).replace('T', ' ');
  function params(method, biz, extra = {}) {
    const p = {
      app_id: app,
      method,
      charset: 'utf-8',
      sign_type: 'RSA2',
      timestamp: shanghai(Date.now()),
      version: '1.0',
      format: 'JSON',
      biz_content: JSON.stringify(biz),
      ...extra,
    };
    return new URLSearchParams({ ...p, sign: signed(canonical(p), privateKey) });
  }
  function trade(s) {
    const id = s.out_trade_no;
    if (s.trade_status === 'TRADE_CLOSED' && !Number(s.refund_fee)) {
      if (s.send_pay_date || s.gmt_payment)
        return receipt(id, s.trade_no, cents(s.total_amount), cents(s.total_amount));
      return pending(id, 'closed');
    }
    if (!['TRADE_SUCCESS', 'TRADE_FINISHED', 'TRADE_CLOSED'].includes(s.trade_status)) return pending(id);
    return receipt(id, s.trade_no, cents(s.total_amount), cents(s.refund_fee || 0));
  }
  return {
    async start(o, mobile) {
      const p = params(
        mobile ? 'alipay.trade.wap.pay' : 'alipay.trade.page.pay',
        {
          product_code: mobile ? 'QUICK_WAP_WAY' : 'FAST_INSTANT_TRADE_PAY',
          out_trade_no: o.id,
          subject: o.name,
          total_amount: (o.amount / 100).toFixed(2),
          time_expire: shanghai(o.created + 3600000),
        },
        {
          notify_url: origin + '/api/calendar/hook/alipay',
          return_url: origin + '/apps/calendar/?return=alipay',
        },
      );
      return { link: gateway + '?' + p };
    },
    async query(o) {
      const raw = await (
        await send(fetcher, gateway, {
          method: 'POST',
          body: params('alipay.trade.query', { out_trade_no: o.id }),
        })
      ).text();
      const envelope = JSON.parse(raw);
      const content = raw.match(
        /^\s*\{\s*"alipay_trade_query_response"\s*:\s*(\{[\s\S]*\})\s*,\s*"sign"\s*:\s*"[^"]+"\s*\}\s*$/,
      )?.[1];
      check(content, '查单响应无效', 502);
      verifyRSA(content, envelope.sign, publicKey);
      const s = JSON.parse(content);
      if (s.sub_code === 'ACQ.TRADE_NOT_EXIST' && Date.now() - o.created > 3900000)
        return pending(o.id, 'closed');
      check(s.code === '10000' && s.out_trade_no === o.id, '暂未查到交易', 409);
      return trade(s);
    },
    notify(raw) {
      const entries = new URLSearchParams(raw),
        p = Object.fromEntries(entries);
      check(
        entries.size === Object.keys(p).length &&
          p.sign_type === 'RSA2' &&
          p.app_id === app &&
          p.seller_id === seller,
      );
      delete p.sign_type;
      verifyRSA(canonical(p), p.sign, publicKey);
      return { ...trade(p), event: p.notify_id || digest(raw) };
    },
  };
}

export function paymentChannels(env, origin) {
  const mode = env.PAYMENT_MODE || 'off';
  if (mode === 'off') return {};
  check(mode === 'live' || mode === 'sandbox', 'PAYMENT_MODE 仅支持 off、sandbox 或 live');
  check(
    origin?.startsWith('https://') && URL.canParse(origin) && new URL(origin).origin === origin,
    '支付需要配置 HTTPS PUBLIC_ORIGIN',
  );
  function credential(name) {
    const file = env[name + '_FILE'];
    check(!(env[name] && file), name + ' 与对应的密钥文件只能配置一项');
    check(env[name] || file, '缺少 ' + name + ' 或对应的密钥文件');
    if (!file) return env[name].trim();
    try {
      return readFileSync(file, 'utf8').trim();
    } catch {
      throw new Error('无法读取 ' + name + ' 密钥文件');
    }
  }
  if (env.PAYMENT_PROVIDER === 'paypal') {
    const clientId = credential('PAYPAL_CLIENT_ID');
    const merchantId = credential('PAYPAL_MERCHANT_ID');
    const webhookId = credential('PAYPAL_WEBHOOK_ID');
    const secret = credential('PAYPAL_SECRET');
    check([clientId, merchantId, webhookId].every(id => /^[A-Za-z0-9_-]+$/.test(id)) &&
      secret && secret !== clientId, 'PayPal 商户配置无效');
    const googleEnabled = env.PAYPAL_GOOGLE_PAY === 'on';
    const googleMerchantId = env.GOOGLE_PAY_MERCHANT_ID?.trim() || '';
    check(!googleEnabled || mode === 'sandbox' || /^[A-Za-z0-9_-]{6,64}$/.test(googleMerchantId),
      '请配置 Google Pay 正式商家 ID');
    const channel = paypal({ origin, clientId, merchantId, webhookId, secret, live: mode === 'live' });
    // Only public SDK parameters may cross the API boundary.
    channel.publicOptions = { clientId, merchantId, cardEnabled: env.PAYPAL_CARD === 'on',
      googleEnabled, googleMerchantId: googleEnabled ? googleMerchantId : '' };
    return { paypal: channel };
  }
  check(!env.PAYMENT_PROVIDER || env.PAYMENT_PROVIDER === 'stripe', '不支持的支付渠道');
  const secret = credential('STRIPE_SECRET');
  const webhook = credential('STRIPE_WEBHOOK');
  const keyMode = /^(?:sk|rk)_(live|test)_[a-zA-Z0-9_]+$/.exec(secret)?.[1];
  check(keyMode === (mode === 'live' ? 'live' : 'test'), 'Stripe 密钥格式或环境不正确');
  check(/^whsec_[a-zA-Z0-9_-]+$/.test(webhook), 'Stripe Webhook 签名密钥格式不正确');
  return { stripe: stripe({ origin, secret, webhook }) };
}

import { createHmac, timingSafeEqual, sign, verify, createDecipheriv } from 'node:crypto';
import { readFileSync } from 'node:fs';
import QRCode from 'qrcode-terminal/vendor/QRCode/index.js';
import { key, check, digest } from './database.mjs';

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
  const live = secret.startsWith('sk_live_');
  const endpoint = 'https://api.stripe.com/v1/checkout/sessions';
  const headers = { Authorization: 'Bearer ' + secret };
  function session(s) {
    const id = s.client_reference_id;
    check(
      s.livemode === live && s.metadata?.order === id && s.currency === 'cny' && s.mode === 'payment',
    );
    if (s.payment_status !== 'paid') return pending(id, s.status === 'expired' ? 'closed' : 'pending');
    const pi = s.payment_intent;
    const charge = pi?.latest_charge;
    const refund = charge?.refunded
      ? s.amount_total
      : (charge?.refunds?.data
          ?.filter((r) => r.status === 'succeeded')
          .reduce((sum, r) => sum + r.amount, 0) ?? 0);
    return { ...receipt(id, pi.id || pi, s.amount_total, refund), checkout: s.id };
  }
  return {
    async start(o) {
      const body = new URLSearchParams({
        mode: 'payment',
        client_reference_id: o.id,
        'metadata[order]': o.id,
        'payment_intent_data[metadata][order]': o.id,
        'line_items[0][price_data][currency]': 'cny',
        'line_items[0][price_data][unit_amount]': o.amount,
        'line_items[0][price_data][product_data][name]': o.name,
        'line_items[0][quantity]': 1,
        success_url: origin + '/apps/calendar/#orders',
        cancel_url: origin + '/apps/calendar/#orders',
        expires_at: Math.floor(o.created / 1000) + 3600,
      });
      const s = await (
        await send(fetcher, endpoint, {
          method: 'POST',
          body,
          headers: { ...headers, 'Idempotency-Key': o.id },
        })
      ).json();
      check(s.livemode === live && s.id && new URL(s.url).origin === 'https://checkout.stripe.com');
      return { link: s.url, checkout: s.id };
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
      return session(s);
    },
    notify(raw, h) {
      const parts = (h['stripe-signature'] || '').split(',');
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
      check(event.livemode === live);
      if (
        ['charge.refund.updated', 'refund.updated', 'refund.created'].includes(event.type) &&
        s.payment_intent
      )
        return { payment: s.payment_intent, query: true, event: event.id };
      if (!s.metadata?.order) return null;
      if (
        event.type === 'charge.refunded' ||
        event.type === 'charge.refund.updated' ||
        event.type === 'refund.updated'
      ) {
        return { id: s.metadata.order, query: true, event: event.id };
      }
      if (
        ![
          'checkout.session.completed',
          'checkout.session.async_payment_succeeded',
          'checkout.session.expired',
        ].includes(event.type)
      )
        return null;
      return { ...session(s), event: event.id };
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
  const live = env.PAYMENT_MODE === 'live',
    channels = {};
  if (!['sandbox', 'live'].includes(env.PAYMENT_MODE)) return channels;
  check(origin?.startsWith('https://'), '支付需要配置 HTTPS PUBLIC_ORIGIN');
  const read = (file) => readFileSync(file, 'utf8');
  if (env.STRIPE_SECRET && env.STRIPE_WEBHOOK) {
    check(env.STRIPE_SECRET.startsWith(live ? 'sk_live_' : 'sk_test_'), 'Stripe 环境与密钥不一致');
    channels.stripe = stripe({ origin, secret: env.STRIPE_SECRET, webhook: env.STRIPE_WEBHOOK });
  }
  if (env.ALI_APP_ID && env.ALI_SELLER_ID && env.ALI_PRIVATE_FILE && env.ALI_PUBLIC_FILE)
    channels.alipay = alipay({
      origin,
      live,
      app: env.ALI_APP_ID,
      seller: env.ALI_SELLER_ID,
      privateKey: read(env.ALI_PRIVATE_FILE),
      publicKey: read(env.ALI_PUBLIC_FILE),
    });
  if (
    live &&
    env.WX_APP_ID &&
    env.WX_MCH_ID &&
    env.WX_SERIAL &&
    env.WX_PUBLIC_ID &&
    env.WX_V3_KEY &&
    env.WX_PRIVATE_FILE &&
    env.WX_PUBLIC_FILE
  ) {
    check(Buffer.byteLength(env.WX_V3_KEY) === 32);
    channels.wechat = wechat({
      origin,
      app: env.WX_APP_ID,
      merchant: env.WX_MCH_ID,
      serial: env.WX_SERIAL,
      publicId: env.WX_PUBLIC_ID,
      v3: env.WX_V3_KEY,
      privateKey: read(env.WX_PRIVATE_FILE),
      publicKey: read(env.WX_PUBLIC_FILE),
    });
  }
  return channels;
}

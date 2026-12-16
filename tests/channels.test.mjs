import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createCipheriv, sign, verify, randomBytes } from 'node:crypto';
import { alipay, wechat, paymentChannels } from '../packages/server/payments.mjs';

const merchant = generateKeyPairSync('rsa', { modulusLength: 2048 });
const gateway = generateKeyPairSync('rsa', { modulusLength: 2048 });
const config = {
  privateKey: merchant.privateKey,
  publicKey: gateway.publicKey,
  app: 'calendar-test',
  origin: 'https://example.test',
};
const signed = (text) => sign('sha256', Buffer.from(text), gateway.privateKey).toString('base64');
const order = { name: '二月', amount: 990, id: '762dab00b96d09e267a181166162d0b9', created: Date.now() };
const canonical = (entries) =>
  Object.keys(entries)
    .sort()
    .map((k) => k + '=' + entries[k])
    .join('&');
test('no channels by default, incompatible keys and non-HTTPS origins blocked', () => {
  assert.deepEqual(paymentChannels({}, ''), {});
  assert.throws(() => paymentChannels({ PAYMENT_MODE: 'live' }, 'http://example.test'));
  assert.throws(() =>
    paymentChannels(
      { PAYMENT_MODE: 'live', STRIPE_SECRET: 'sk_test_example', STRIPE_WEBHOOK: 'test' },
      config.origin,
    ),
  );
  assert.deepEqual(paymentChannels({ PAYMENT_MODE: 'sandbox', WX_APP_ID: 'test' }, config.origin), {});
});
test('Alipay desktop and mobile signed requests, notification, refund and query', async () => {
  const data = {
    out_trade_no: order.id,
    trade_no: '100',
    total_amount: '9.90',
    trade_status: 'TRADE_SUCCESS',
  };
  const provider = alipay({
    ...config,
    seller: 'test-seller',
    fetcher: async () => {
      const raw = JSON.stringify({ ...data, code: '10000' });
      return new Response(
        JSON.stringify({ alipay_trade_query_response: JSON.parse(raw), sign: signed(raw) }),
      );
    },
  });
  for (const mobile of [true, false]) {
    const params = Object.fromEntries(new URL((await provider.start(order, mobile)).link).searchParams);
    const signature = params.sign;
    delete params.sign;
    assert.equal(params.method, mobile ? 'alipay.trade.wap.pay' : 'alipay.trade.page.pay');
    assert.equal(JSON.parse(params.biz_content).total_amount, '9.90');
    assert.ok(
      verify(
        'sha256',
        Buffer.from(canonical(params)),
        merchant.publicKey,
        Buffer.from(signature, 'base64'),
      ),
    );
  }
  const notice = (extra = {}) => {
    const p = { ...data, seller_id: 'test-seller', app_id: config.app, ...extra };
    return new URLSearchParams({ ...p, sign_type: 'RSA2', sign: signed(canonical(p)) }).toString();
  };
  assert.equal(provider.notify(notice()).amount, 990);
  assert.equal(
    provider.notify(notice({ trade_status: 'TRADE_CLOSED', refund_fee: '9.90' })).status,
    'refunded',
  );
  assert.throws(() => provider.notify(notice().replace('9.90', '0.90')));
  assert.throws(() => provider.notify(notice({ seller_id: 'else' })));
  assert.equal((await provider.query(order)).status, 'paid');
});
test('WeChat native order, local QR, signed response, authenticated notification, refund and invalid signature', async () => {
  const v3 = randomBytes(16).toString('hex');
  const data = {
    appid: config.app,
    mchid: 'test-shop',
    out_trade_no: order.id,
    transaction_id: '123',
    trade_state: 'SUCCESS',
    amount: { currency: 'CNY', total: 990 },
  };
  const headers = (body) => {
    const t = String(Math.floor(Date.now() / 1000));
    return {
      'wechatpay-timestamp': t,
      'wechatpay-nonce': 'x',
      'wechatpay-serial': 'pub',
      'wechatpay-signature': signed([t, 'x', body, ''].join('\n')),
    };
  };
  const provider = wechat({
    ...config,
    v3,
    serial: 'merchant-cert',
    publicId: 'pub',
    merchant: data.mchid,
    fetcher: async (url, opts) => {
      const params = Object.fromEntries(
        [...opts.headers.Authorization.matchAll(/(\w+)="([^"]+)"/g)].map((m) => [m[1], m[2]]),
      );
      const payload = [
        opts.method,
        url.replace('https://api.mch.weixin.qq.com', ''),
        params.timestamp,
        params.nonce_str,
        opts.body || '',
        '',
      ].join('\n');
      assert.ok(
        verify(
          'sha256',
          Buffer.from(payload),
          merchant.publicKey,
          Buffer.from(params.signature, 'base64'),
        ),
      );
      const body = JSON.stringify(opts.body ? { code_url: 'weixin://wxpay/bizpayurl?pr=test' } : data);
      return new Response(body, { headers: headers(body) });
    },
  });
  assert.match((await provider.start(order)).link, /^data:image\/svg\+xml;base64/);
  assert.equal((await provider.query(order)).amount, 990);
  function payload(type, detail) {
    const nonce = randomBytes(6).toString('hex');
    const cipher = createCipheriv('aes-256-gcm', Buffer.from(v3), nonce);
    cipher.setAAD(Buffer.from('transaction'));
    const ciphertext = Buffer.concat([
      cipher.update(JSON.stringify(detail)),
      cipher.final(),
      cipher.getAuthTag(),
    ]).toString('base64');
    return JSON.stringify({
      id: 'wx',
      event_type: type,
      resource: { algorithm: 'AEAD_AES_256_GCM', ciphertext, nonce, associated_data: 'transaction' },
    });
  }
  const paid = payload('TRANSACTION.SUCCESS', data);
  assert.equal(provider.notify(paid, headers(paid)).amount, 990);
  assert.throws(() => provider.notify(paid + ' ', headers(paid)));
  const refund = payload('REFUND.SUCCESS', {
    ...data,
    amount: { total: 990, refund: 990 },
    refund_id: 'r1',
    refund_status: 'SUCCESS',
  });
  assert.equal(provider.notify(refund, headers(refund)).status, 'refunded');
});

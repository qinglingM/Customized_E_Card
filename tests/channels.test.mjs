import test from 'node:test';
import assert from 'node:assert/strict';
import { generateKeyPairSync, createCipheriv, createHmac, sign, verify, randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { alipay, stripe, wechat, paymentChannels } from '../packages/server/payments.mjs';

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
const stripeConfig = { origin: config.origin, secret: 'rk_test_fixture', webhook: 'whsec_fixture' };
const checkout = {
  id: 'cs_fixture',
  client_reference_id: order.id,
  metadata: { order: order.id },
  amount_total: order.amount,
  currency: 'cny',
  livemode: false,
  mode: 'payment',
  payment_status: 'unpaid',
  url: 'https://checkout.stripe.com/c/pay/cs_fixture',
};
test('Stripe is the only active provider and checks mode, origin and mounted secrets', (t) => {
  const dir = mkdtempSync(join(tmpdir(), 'calendar-stripe-'));
  t.after(() => rmSync(dir, { recursive: true, force: true }));
  const secret = join(dir, 'key'), webhook = join(dir, 'hook');
  const env = { PAYMENT_MODE: 'sandbox', STRIPE_SECRET_FILE: secret, STRIPE_WEBHOOK_FILE: webhook };
  const setup = (changes = {}) => paymentChannels({ ...env, ...changes }, config.origin);
  assert.deepEqual(paymentChannels({}, ''), {});
  assert.deepEqual(setup({ PAYMENT_MODE: 'off' }), {});
  assert.throws(() => setup(), (e) => /STRIPE_SECRET/.test(e.message) && !e.message.includes(dir));
  writeFileSync(secret, stripeConfig.secret + '\n');
  writeFileSync(webhook, stripeConfig.webhook + '\n');
  assert.deepEqual(Object.keys(setup()), ['stripe']);
  assert.throws(() => setup({ PAYMENT_MODE: 'live' }), /密钥格式或环境/);
  assert.throws(() => setup({ STRIPE_SECRET: stripeConfig.secret }), /只能配置一项/);
  assert.throws(() => setup({ STRIPE_WEBHOOK: stripeConfig.webhook }), /只能配置一项/);
  assert.throws(() => setup({ STRIPE_WEBHOOK_FILE: '' }), /缺少 STRIPE_WEBHOOK/);
  assert.throws(() => paymentChannels(env, 'http://example.test'), /HTTPS/);
  assert.throws(() => paymentChannels(env, 'https://example.test/path'), /HTTPS/);
  writeFileSync(webhook, 'invalid');
  assert.throws(() => setup(), /Webhook/);
  const live = {
    PAYMENT_MODE: 'live', STRIPE_SECRET: 'rk_live_fixture', STRIPE_WEBHOOK: stripeConfig.webhook,
    ALI_APP_ID: 'ignored', ALI_SELLER_ID: 'ignored', ALI_PRIVATE_FILE: 'missing', ALI_PUBLIC_FILE: 'missing',
    WX_APP_ID: 'ignored', WX_MCH_ID: 'ignored', WX_SERIAL: 'ignored', WX_PUBLIC_ID: 'ignored',
    WX_V3_KEY: 'ignored', WX_PRIVATE_FILE: 'missing', WX_PUBLIC_FILE: 'missing',
  };
  assert.deepEqual(Object.keys(paymentChannels(live, config.origin)), ['stripe']);
  assert.throws(() => paymentChannels({ ...live, STRIPE_SECRET: 'sk_test_fixture' }, config.origin));
});
test('Stripe Checkout limits payment methods to card and binds the response to the order', async () => {
  let response = checkout;
  const provider = stripe({
    ...stripeConfig,
    fetcher: async (url, { body, headers, redirect }) => {
      assert.equal(url, 'https://api.stripe.com/v1/checkout/sessions');
      assert.equal(redirect, 'error');
      assert.equal(headers['Idempotency-Key'], order.id);
      assert.equal(headers.Authorization, 'Bearer ' + stripeConfig.secret);
      assert.deepEqual([...body].filter(([k]) => k.startsWith('payment_method_types')),
        [['payment_method_types[0]', 'card']]);
      assert.equal(body.get('line_items[0][price_data][currency]'), 'cny');
      assert.equal(body.get('line_items[0][price_data][unit_amount]'), '990');
      assert.equal(body.get('payment_intent_data[metadata][order]'), order.id);
      assert.equal(body.get('success_url'), config.origin + '/apps/calendar/?return=stripe&order=' + order.id + '#orders');
      assert.equal(body.get('cancel_url'), config.origin + '/apps/calendar/?return=cancel#orders');
      return Response.json(response);
    },
  });
  assert.deepEqual(await provider.start(order), { checkout: checkout.id, link: checkout.url });
  for (const changes of [{ amount_total: 1 }, { metadata: {} }, { url: 'https://example.test' }, { livemode: true }]) {
    response = { ...checkout, ...changes };
    await assert.rejects(provider.start(order));
  }
});
test('Stripe signed events bind unpaid and expired sessions, and reject tampering or cross-mode events', () => {
  const provider = stripe(stripeConfig);
  function notify(type, data, age = 0, suffix = '') {
    const raw = JSON.stringify({ id: 'evt', type, livemode: false, data: { object: data } });
    const t = Math.floor(Date.now() / 1000) - age;
    const sig = createHmac('sha256', stripeConfig.webhook).update(t + '.' + raw).digest('hex');
    return provider.notify(raw + suffix, { 'stripe-signature': 't=' + t + ', v1=' + sig });
  }
  const completed = 'checkout.session.completed';
  assert.deepEqual(notify(completed, checkout), {
    id: order.id, checkout: checkout.id, status: 'pending', event: 'evt',
  });
  const expired = notify('checkout.session.expired', { ...checkout, status: 'expired' });
  assert.equal(expired.checkout, checkout.id);
  assert.equal(expired.status, 'closed');
  assert.throws(() => notify('checkout.session.expired', { ...checkout, status: 'complete' }));
  assert.equal(notify('checkout.session.async_payment_failed', checkout).status, 'closed');
  assert.throws(() => notify(completed, checkout, 301));
  assert.throws(() => notify(completed, checkout, 0, ' '));
  for (const changes of [{ client_reference_id: 'other' }, { currency: 'usd' }, { livemode: true },
    { payment_status: 'paid', payment_intent: null }]) {
    assert.throws(() => notify(completed, { ...checkout, ...changes }));
  }
  assert.deepEqual(notify('charge.refunded', { payment_intent: 'pi_fixture' }), {
    payment: 'pi_fixture', query: true, event: 'evt',
  });
});
test('a restricted live key verifies live checkout events and excludes sandbox events', () => {
  const { stripe: provider } = paymentChannels({
    PAYMENT_MODE: 'live', STRIPE_SECRET: 'rk_live_fixture', STRIPE_WEBHOOK: stripeConfig.webhook,
  }, config.origin);
  function deliver(livemode) {
    const object = { ...checkout, livemode, payment_status: 'paid', payment_intent: 'pi_paid' };
    const raw = JSON.stringify({ id: 'evt', type: 'checkout.session.completed', livemode, data: { object } });
    const t = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', stripeConfig.webhook).update(t + '.' + raw).digest('hex');
    return provider.notify(raw, { 'stripe-signature': 't=' + t + ',v1=' + sig });
  }
  assert.equal(deliver(true).status, 'paid');
  assert.throws(() => deliver(false));
});
test('Stripe refund lookup requires one matching intent, and includes all successful refund pages', async () => {
  const payment = 'pi_fixture';
  let rows = [{ ...checkout, payment_intent: payment }];
  const provider = stripe({
    ...stripeConfig,
    fetcher: async (url) => {
      const { pathname, searchParams } = new URL(url);
      if (pathname === '/v1/checkout/sessions') {
        assert.equal(searchParams.get('payment_intent'), payment);
        return Response.json({ data: rows });
      }
      if (pathname === '/v1/refunds') {
        assert.equal(searchParams.get('charge'), 'ch_fixture');
        assert.equal(searchParams.get('starting_after'), 're_2');
        return Response.json({ data: [{ id: 're_1', amount: 500, status: 'succeeded' }], has_more: false });
      }
      assert.equal(searchParams.get('expand[]'), 'payment_intent.latest_charge.refunds');
      const refunds = { has_more: true, data: [
        { id: 're_3', amount: 100, status: 'pending' },
        { id: 're_2', amount: 390, status: 'succeeded' },
      ] };
      return Response.json({
        ...checkout, payment_status: 'paid',
        payment_intent: { id: payment, latest_charge: { id: 'ch_fixture', refunded: true, refunds } },
      });
    },
  });
  assert.equal(await provider.findOrder(payment), order.id);
  rows.push(rows[0]);
  assert.equal(await provider.findOrder(payment), null);
  for (const changes of [{ payment_intent: 'pi_other' }, { livemode: true }, { metadata: { order: 'other' } }]) {
    rows = [{ ...checkout, payment_intent: payment, ...changes }];
    assert.equal(await provider.findOrder(payment), null);
  }
  await assert.rejects(provider.query({ ...order, checkout: 'cs_other' }));
  const result = await provider.query({ ...order, checkout: checkout.id });
  assert.equal(result.status, 'partial');
  assert.equal(result.refund, 890);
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

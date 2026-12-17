import test from 'node:test';
import assert from 'node:assert/strict';
import { paypal } from '../packages/server/paypal.mjs';

const order = { id: 'month-01', name: '一月', currency: 'USD', amount: 149, checkout: '5O190127TN364715T' };
const config = {
  clientId: 'unit-client', secret: 'unit-secret', webhookId: 'test-hook',
  merchantId: 'test-merchant', live: false, origin: 'https://example.test',
};
const api = '/v2/checkout/orders';
const get = api + '/' + order.checkout;
const capture = get + '/capture';
const approval = 'https://www.sandbox.paypal.com/checkoutnow?token=' + order.checkout;
const money = (value = '1.49') => ({ currency_code: order.currency, value });
function state(status = 'APPROVED', paymentStatus) {
  const unit = {
    payee: { merchant_id: config.merchantId }, amount: money(), custom_id: order.id, reference_id: order.id,
  };
  if (paymentStatus) unit.payments = {
    captures: [{ id: 'PAY01', amount: money(), status: paymentStatus, final_capture: true }],
  };
  return { id: order.checkout, status, intent: 'CAPTURE', purchase_units: [unit] };
}

// No network or real credentials. Keep a complete call log so a query cannot silently capture.
function mock(responses, live = false) {
  const requests = [];
  const adapter = paypal({
    ...config, live,
    async fetcher(url, options) {
      const path = new URL(url).pathname;
      requests.push({ url, ...options, path });
      if (path === '/v1/oauth2/token') return Response.json({ access_token: 'mock', expires_in: 3600 });
      const result = responses[path];
      if (result instanceof Response) return result.clone();
      return Response.json(result ?? {}, { status: result ? 200 : 500 });
    },
  });
  return { adapter, requests, calls: path => requests.filter(r => r.path === path) };
}

test('PayPal hosted and SDK orders use one merchant, exact minor units and separate funding flows', async () => {
  for (const sdk of [false, true]) {
    const result = { ...state(sdk ? 'CREATED' : 'PAYER_ACTION_REQUIRED'),
      links: [{ rel: sdk ? 'approve' : 'payer-action', method: 'GET', href: approval }] };
    const { adapter, requests, calls } = mock({ [api]: result });
    assert.deepEqual(await adapter.start(order, false, sdk), { checkout: order.checkout, link: approval });
    await adapter.start(order, false, sdk);
    assert.equal(requests.length, 3);
    assert.equal(requests[0].headers.Authorization, 'Basic ' + Buffer.from('unit-client:unit-secret').toString('base64'));
    assert.equal(requests[0].body, 'grant_type=client_credentials');
    assert.ok(requests.every(r => r.redirect === 'error' && r.url.startsWith('https://api-m.sandbox.paypal.com/')));
    const [first, retry] = calls(api);
    assert.equal(first.headers.Authorization, 'Bearer mock');
    assert.equal(first.headers['PayPal-Request-Id'], retry.headers['PayPal-Request-Id']);
    const b = JSON.parse(first.body);
    assert.equal(b.intent, 'CAPTURE');
    assert.deepEqual(b.purchase_units[0].amount, money());
    assert.equal(b.purchase_units[0].custom_id, order.id);
    assert.equal(b.purchase_units[0].payee.merchant_id, config.merchantId);
    assert.equal(!b.payment_source, sdk);
    const ctx = sdk ? b.application_context : b.payment_source.paypal.experience_context;
    assert.equal(ctx.user_action, 'PAY_NOW');
    assert.equal(ctx.shipping_preference, 'NO_SHIPPING');
    assert.equal(ctx.return_url, config.origin + '/apps/calendar/?return=paypal&order=' + order.id);
    assert.equal(ctx.cancel_url, config.origin + '/apps/calendar/?return=cancel');
  }
});

test('PayPal requires an official approval link for this order in this environment', async () => {
  const create = { id: order.checkout, status: 'CREATED', links: [{ rel: 'approve', method: 'GET' }] };
  const { adapter } = mock({ [api]: create });
  for (const bad of [
    approval + 'AAA', approval + '&token=other', approval.replace('paypal.com', 'paypal.com.example.test'),
    approval.replace('sandbox.', ''), approval.replace('https:', 'http:'), approval.replace('checkoutnow', 'other'),
  ]) {
    create.links[0].href = bad;
    await assert.rejects(adapter.start(order), { status: 409 });
  }
  create.links[0].href = approval.replace('sandbox.', '');
  const live = mock({ [api]: create }, true);
  await live.adapter.start({ ...order, amount: 990, currency: 'CNY' });
  assert.ok(live.requests.every(r => r.url.startsWith('https://api-m.paypal.com/')));
  assert.deepEqual(JSON.parse(live.calls(api)[0].body).purchase_units[0].amount,
    { value: '9.90', currency_code: 'CNY' });
});

test('approval and redirects cannot grant rights or capture before authorization', async () => {
  const responses = { [get]: state(), [capture]: state('COMPLETED', 'COMPLETED') };
  const { calls, adapter } = mock(responses);
  assert.equal((await adapter.query(order)).status, 'pending');
  for (const status of ['PAYER_ACTION_REQUIRED', 'CREATED', 'VOIDED']) {
    responses[get] = state(status);
    assert.equal((await adapter.capture(order)).status, status === 'VOIDED' ? 'closed' : 'pending');
  }
  assert.equal(calls(capture).length, 0);
  responses[get] = state();
  const expected = { id: order.id, checkout: order.checkout, payment: 'PAY01', amount: 149, refund: 0, status: 'paid' };
  assert.deepEqual(await adapter.capture(order), expected);
  // A racing browser return and webhook use the same idempotency key, then reconcile.
  responses[capture] = Response.json({ details: [{ issue: 'ORDER_ALREADY_CAPTURED' }] }, { status: 422 });
  const read = new Response(JSON.stringify(state()), { headers: { 'Content-Type': 'application/json' } });
  let readCount = 0;
  Object.defineProperty(responses, get, { get: () => readCount++ ? state('COMPLETED', 'COMPLETED') : read });
  assert.deepEqual(await adapter.capture(order), expected);
  assert.deepEqual(await adapter.capture(order), expected);
  const [first, second] = calls(capture);
  assert.equal(calls(capture).length, 2);
  assert.ok(first.headers['PayPal-Request-Id']);
  assert.equal(first.headers['PayPal-Request-Id'], second.headers['PayPal-Request-Id']);
});

test('PayPal rejects wrong totals, identities and unsuccessful 3DS before posting a capture', async () => {
  const responses = { [capture]: state('COMPLETED', 'COMPLETED') };
  const { adapter, calls } = mock(responses);
  for (const modify of [
    u => u.payee.merchant_id = 'someone-else', u => u.amount.currency_code = 'EUR',
    u => u.amount.value = '1.490', u => u.amount.value = '1.48',
    u => u.custom_id = 'other', u => u.reference_id = 'other',
  ]) {
    responses[get] = state();
    modify(responses[get].purchase_units[0]);
    await assert.rejects(adapter.capture(order), { status: 409 });
  }
  for (const liability_shift of ['NO', 'UNKNOWN', undefined]) {
    responses[get] = { ...state(), payment_source: { google_pay: { card: { authentication_result: { liability_shift } } } } };
    await assert.rejects(adapter.capture(order), { status: 409 });
  }
  responses[get] = { ...state(), id: 'wrong-checkout' };
  await assert.rejects(adapter.capture(order), { status: 409 });
  assert.equal(calls(capture).length, 0);
  responses[get] = { ...state(), payment_source: { google_pay: { card: { authentication_result: { liability_shift: 'POSSIBLE' } } } } };
  assert.equal((await adapter.capture(order)).status, 'paid');
  assert.equal(calls(capture).length, 1);
});

test('PayPal checks capture amounts, completed refunds and explicit expiration', async () => {
  const responses = { [get]: state('COMPLETED', 'PENDING') };
  const { adapter } = mock(responses);
  assert.equal((await adapter.query(order)).status, 'pending');
  responses[get] = state('COMPLETED', 'COMPLETED');
  responses[get].purchase_units[0].payments.captures[0].amount = money('1.48');
  await assert.rejects(adapter.query(order), { status: 409 });
  responses[get] = state('COMPLETED', 'PARTIALLY_REFUNDED');
  await assert.rejects(adapter.query(order), { status: 502 });
  responses[get].purchase_units[0].payments.refunds = [
    { status: 'COMPLETED', id: 'refund-A', amount: money('0.39') },
    { status: 'PENDING', id: 'refund-B', amount: money('1.10') },
  ];
  assert.equal((await adapter.query(order)).refund, 39);
  responses[get] = state('COMPLETED', 'REFUNDED');
  assert.equal((await adapter.query(order)).refund, 149);
  responses[get] = Response.json({ details: [{ issue: 'ORDER_EXPIRED' }] }, { status: 422 });
  assert.equal((await adapter.query(order)).status, 'closed');
  responses[get] = Response.json({ name: 'RESOURCE_NOT_FOUND' }, { status: 404 });
  await assert.rejects(adapter.query(order), { status: 502 });
});

test('only verified PayPal events request a lookup or capture, refunds resolve the original payment ID', async () => {
  const path = '/v1/notifications/verify-webhook-signature';
  const responses = { [path]: { verification_status: 'FAILURE' } };
  const { adapter, calls } = mock(responses);
  const h = {
    'paypal-transmission-id': 'transmission', 'paypal-transmission-time': new Date().toISOString(),
    'paypal-transmission-sig': 'mock', 'paypal-auth-algo': 'SHA256withRSA',
    'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/CERT-test',
  };
  const event = { id: 'evt-pp-01', event_type: 'CHECKOUT.ORDER.APPROVED', resource: { id: order.checkout } };
  const deliver = (headers = h) => adapter.notify(JSON.stringify(event), headers);
  await assert.rejects(deliver({}), { status: 403 });
  await assert.rejects(deliver({ ...h, 'paypal-cert-url': 'https://example.test/cert' }), { status: 403 });
  assert.equal(calls(path).length, 0);
  await assert.rejects(deliver(), { status: 403 });
  const proof = JSON.parse(calls(path)[0].body);
  assert.deepEqual(proof.webhook_event, event);
  assert.equal(proof.webhook_id, config.webhookId);
  assert.equal(proof.transmission_id, 'transmission');
  responses[path].verification_status = 'SUCCESS';
  assert.deepEqual(await deliver(), { event: event.id, query: true, checkout: order.checkout, capture: true });
  event.event_type = 'PAYMENT.CAPTURE.COMPLETED';
  event.resource = { id: 'PAY01', supplementary_data: { related_ids: { order_id: order.checkout } } };
  assert.deepEqual(await deliver(), { event: event.id, query: true, checkout: order.checkout, payment: 'PAY01' });
  event.event_type = 'PAYMENT.CAPTURE.REFUNDED';
  event.resource = { id: 'refund-1', links: [{ rel: 'up', href: 'https://api.sandbox.paypal.com/v2/payments/captures/PAY01' }] };
  assert.deepEqual(await deliver(), { event: event.id, query: true, payment: 'PAY01' });
  responses['/v2/payments/captures/PAY01'] = { id: 'PAY01', custom_id: order.id };
  assert.equal(await adapter.findOrder('PAY01'), order.id);
  event.event_type = 'BILLING.SUBSCRIPTION.ACTIVATED';
  assert.equal(await deliver(), null);
});

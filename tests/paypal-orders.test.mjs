import test from 'node:test';
import assert from 'node:assert/strict';
import { annuals, choiceId } from '../packages/core/annual.mjs';
import { database } from '../packages/server/database.mjs';
import { orders } from '../packages/server/orders.mjs';
import { paypal } from '../packages/server/paypal.mjs';
import { harness } from './helpers.mjs';

// Verified gateway results are simulated here. No external calls, live credentials or cards.
function setup(t) {
  const store = database(':memory:');
  t.after(() => store.db.close());
  const buyer = { id: 'buyer' };
  const series = annuals.find(c => c.id === 'year-fig-table');
  store.run("INSERT INTO users(id,handle,hash,created) VALUES('buyer','buyer','',0)");
  store.create(series, 'live');
  const paid = o => ({
    id: o.id, checkout: o.checkout, payment: 'capture-' + o.id, status: 'paid',
    amount: o.amount, currency: o.currency, refund: 0,
  });
  const paypal = {
    start: async (o, _mobile, sdk) => {
      assert.equal(sdk, true);
      assert.equal(o.currency, 'USD');
      return { checkout: 'pp-' + o.id, link: 'https://example.test/?token=pp-' + o.id };
    },
    query: async o => ({ id: o.id, checkout: o.checkout, status: 'pending' }),
    capture: async o => paid(o),
    notify: async verified => verified,
  };
  const api = orders(store, { paypal }, 'USD');
  const info = { provider: 'paypal', currency: 'USD', amount: 299, product: series.slots[0].id };
  const buy = (changes = {}) => api.start(buyer, { ...info, ...changes });
  const read = id => store.one('SELECT * FROM calendar_orders WHERE id=?', id);
  const send = event => api.hook('paypal', { query: true, ...event }, {});
  const rights = () => store.owned(buyer.id).sort();
  return { store, buyer, series, api, paypal, info, buy, read, send, paid, rights };
}

test('PayPal prices are in USD and never reprice a prior CNY deferred order', async t => {
  const { store, buyer, api, series, info, buy, read } = setup(t);
  const saved = await orders(store, {}).start(buyer, {
    product: info.product, amount: 990, provider: 'deferred',
  });
  await assert.rejects(buy({ order: saved.id }), { status: 409 });
  for (const override of [
    { currency: 'CNY' }, { currency: undefined }, { amount: 990 }, { amount: 1 },
    { product: series.id, amount: 6990 }, { provider: 'stripe' },
  ]) await assert.rejects(buy(override), { status: 409 });
  const created = await buy();
  assert.notEqual(created.id, saved.id);
  assert.equal(created.checkout, read(created.id).checkout);
  assert.deepEqual(await api.start(buyer, { order: created.id, currency: 'USD' }), created);
  assert.deepEqual(await buy(), created);
  const listed = api.list(buyer.id);
  assert.equal(listed.length, 2);
  assert.ok(listed.some(o => o.provider === 'deferred' && o.currency === 'CNY' && o.amount === 990));
  assert.ok(listed.some(o => o.provider === 'paypal' && o.currency === 'USD' && o.amount === 299));
  assert.equal(read(saved.id).provider, 'deferred');
  await assert.rejects(buy({ product: series.id, amount: 1999 }), { status: 409 });
});

test('USD selections and upgrades are priced on the server, including the original annual discount', async t => {
  const { api, series, buyer, read, buy, rights } = setup(t);
  const ids = series.slots.map(s => s.id);
  const first = choiceId(series, ids.slice(0, 2));
  const rest = choiceId(series, ids.slice(2));
  await assert.rejects(buy({ product: first, amount: 299 }), { status: 409 });
  const pair = await buy({ product: first, amount: 598 });
  assert.equal(read(pair.id).amount, 598);
  await api.capture(buyer, pair);
  assert.deepEqual(rights(), ids.slice(0, 2));
  await assert.rejects(buy({ product: series.id, amount: 1999 }), { status: 409 });
  const upgrade = await buy({ product: rest, amount: 1666 });
  assert.equal(read(upgrade.id).amount, 1666);
  await api.capture(buyer, upgrade);
  assert.deepEqual(rights(), ids);
});

test('only owner approval and a verified PayPal order approval can share a capture', async t => {
  const { api, series, buyer, paypal, buy, rights, paid, send } = setup(t);
  const order = await buy({ product: series.id, amount: 1999 });
  let calls = 0;
  const gate = Promise.withResolvers();
  paypal.capture = async o => { calls++; await gate.promise; return paid(o); };
  await assert.rejects(api.capture(null, order), { status: 401 });
  await assert.rejects(api.capture({ id: 'someone', admin: true }, order), { status: 404 });
  await assert.rejects(api.capture(buyer, { ...order, checkout: 'other' }), { status: 409 });
  await api.refresh(buyer, order.id);
  await send({ checkout: order.checkout, event: 'waiting' });
  await send({ checkout: 'other', capture: true, event: 'unrelated' });
  assert.deepEqual(rights(), []);
  assert.equal(calls, 0);
  const event = { checkout: order.checkout, capture: true, event: 'approved' };
  const requests = [api.capture(buyer, order), send(event), api.capture(buyer, order)];
  gate.resolve();
  assert.deepEqual((await Promise.all(requests))[0], { status: 'paid' });
  await send(event);
  assert.deepEqual(await api.capture(buyer, order), { status: 'paid' });
  assert.equal(calls, 1);
  assert.deepEqual(rights(), series.slots.map(s => s.id));
});

test('PayPal transient failures can retry, but mismatched orders, captures and amounts cannot grant rights', async t => {
  const { api, series, buyer, paypal, buy, read, send, rights, paid } = setup(t);
  const a = await buy(), b = await buy({ product: series.slots[1].id });
  paypal.capture = async () => { throw Error('simulated timeout'); };
  await assert.rejects(api.capture(buyer, a), /timeout/);
  assert.equal(read(a.id).status, 'pending');
  for (const override of [{ id: b.id }, { checkout: b.checkout }, { amount: 1999 }, { currency: 'CNY' }]) {
    paypal.capture = async o => ({ ...paid(o), ...override });
    await assert.rejects(api.capture(buyer, a), { status: 409 });
    assert.deepEqual(rights(), []);
  }
  paypal.capture = async o => paid(o);
  await send({ checkout: a.checkout, capture: true, event: 'approved' });
  paypal.query = async o => paid(o);
  await assert.rejects(send({ checkout: b.checkout, payment: read(a.id).payment }), { status: 409 });
  paypal.capture = async o => ({ ...paid(o), payment: read(a.id).payment });
  await assert.rejects(api.capture(buyer, b), { status: 409 });
  assert.equal(read(b.id).status, 'pending');
  assert.deepEqual(rights(), [series.slots[0].id]);
});

test('PayPal partial and early full refunds reconcile via the capture ID without restoring refunded rights', async t => {
  const { api, series, buyer, paypal, buy, read, send, rights, paid } = setup(t);
  const a = await buy(), b = await buy({ product: series.slots[1].id });
  await api.capture(buyer, a);
  paypal.query = async o => ({ ...paid(o), status: 'partial', refund: 99 });
  await send({ payment: read(a.id).payment, event: 'partial' });
  assert.equal(read(a.id).status, 'partial');
  assert.deepEqual(rights(), [series.slots[0].id]);
  paypal.query = async o => ({ ...paid(o), status: 'refunded', refund: 299 });
  paypal.findOrder = async payment => payment === paid(read(b.id)).payment ? b.id : undefined;
  await send({ payment: paid(read(b.id)).payment, event: 'early' });
  assert.equal(read(b.id).status, 'refunded');
  await send({ checkout: a.checkout, payment: read(a.id).payment, event: 'full' });
  assert.equal(read(a.id).status, 'refunded');
  await send({ checkout: b.checkout, capture: true, event: 'late' });
  assert.deepEqual(await api.capture(buyer, a), { status: 'refunded' });
  assert.deepEqual(rights(), []);
});

test('aging PayPal approvals are queried and reused until the gateway confirms closure', async t => {
  const { store, api, buyer, paypal, buy, read, rights } = setup(t);
  const item = await buy();
  store.run('UPDATE calendar_orders SET created=0 WHERE id=?', item.id);
  assert.deepEqual(await buy(), item);
  paypal.query = async o => ({ id: o.id, checkout: o.checkout, status: 'closed' });
  await assert.rejects(buy(), { status: 409 });
  assert.equal(read(item.id).status, 'closed');
  assert.notEqual((await buy()).id, item.id);
  assert.deepEqual(await api.capture(buyer, item), { status: 'closed' });
  assert.deepEqual(rights(), []);
});

test('PayPal approval through the HTTP listener unlocks only the paid month and reconciles refunds', async t => {
  const gatewayId = 'PPCHECKOUT01';
  let order, captures = 0;
  const provider = paypal({
    origin: 'https://example.test', clientId: 'unit-client', merchantId: 'unit-merchant',
    secret: 'fixture', webhookId: 'unit-hook', live: false,
    async fetcher(url, { method, body }) {
      const path = new URL(url).pathname;
      if (path === '/v1/oauth2/token') return Response.json({ access_token: 'fake', expires_in: 3600 });
      if (path === '/v1/notifications/verify-webhook-signature')
        return Response.json({ verification_status: 'SUCCESS' });
      if (path === '/v2/checkout/orders' && method === 'POST') {
        const input = JSON.parse(body);
        assert.equal(input.purchase_units[0].amount.value, '2.99');
        assert.equal(input.purchase_units[0].amount.currency_code, 'USD');
        order = { ...input, id: gatewayId, status: 'CREATED', links: [
          { rel: 'approve', method: 'GET', href: 'https://www.sandbox.paypal.com/checkoutnow?token=' + gatewayId },
        ] };
      } else if (path === '/v2/checkout/orders/' + gatewayId + '/capture' && method === 'POST') {
        assert.equal(order.status, 'APPROVED');
        captures++;
        order.status = 'COMPLETED';
        const unit = order.purchase_units[0];
        unit.payments = { captures: [{ status: 'COMPLETED', id: 'CAP01', amount: unit.amount, final_capture: true }] };
      } else assert.equal(path, '/v2/checkout/orders/' + gatewayId);
      return Response.json(order);
    },
  });
  provider.publicOptions = { clientId: 'unit-client', merchantId: 'unit-merchant', cardEnabled: true };
  const { client } = await harness(t, { paypal: provider });
  const user = client(), hook = client();
  const product = 'year-fig-table-01', input = { provider: 'paypal', product, amount: 299, currency: 'USD' };
  await user('register', { handle: 'buyer', password: 'test-ce9K-fj08' });
  const quote = await user('paypal-info', { product });
  assert.equal(quote.amount, 299);
  assert.equal(quote.currency, 'USD');
  const o = await user('checkout', input);
  const confirm = { id: o.id, checkout: o.checkout };
  await hook('paypal-capture', confirm, 401);
  assert.deepEqual(await user('paypal-capture', confirm), { status: 'pending' });
  assert.deepEqual((await user('state')).rights, []);
  order.status = 'APPROVED';
  const headers = {
    'paypal-auth-algo': 'SHA256withRSA',
    'paypal-cert-url': 'https://api.sandbox.paypal.com/v1/notifications/certs/test',
    'paypal-transmission-id': 'test',
    'paypal-transmission-sig': 'test',
    'paypal-transmission-time': new Date().toISOString(),
  };
  const approved = { id: 'evt1', event_type: 'CHECKOUT.ORDER.APPROVED', resource: { id: gatewayId } };
  await hook('hook/paypal', approved, 403);
  await hook('hook/paypal', approved, 204, headers);
  await hook('hook/paypal', approved, 204, headers);
  assert.deepEqual(await user('paypal-capture', confirm), { status: 'paid' });
  assert.equal(captures, 1);
  assert.deepEqual((await user('state')).rights, [product]);
  order.purchase_units[0].payments.captures[0].status = 'REFUNDED';
  await hook('hook/paypal', {
    id: 'evt2', event_type: 'PAYMENT.CAPTURE.REFUNDED',
    resource: { id: 'refund', supplementary_data: { related_ids: { capture_id: 'CAP01' } } },
  }, 204, headers);
  assert.deepEqual((await user('state')).rights, []);
  assert.equal((await user('orders', {})).orders[0].status, 'refunded');
});

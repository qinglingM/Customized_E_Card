import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { annuals } from '../packages/core/annual.mjs';
import { database } from '../packages/server/database.mjs';
import { orders } from '../packages/server/orders.mjs';
import { stripe as stripeChannel } from '../packages/server/payments.mjs';

// These fixtures stand in for the verified results of the Stripe adapter.
// No credentials, live accounts or network requests are involved.
function setup(t, channel) {
  const store = database(':memory:');
  t.after(() => store.db.close());
  const buyer = { id: 'buyer' };
  store.run("INSERT INTO users(id,handle,hash,created) VALUES('buyer','buyer','',0)");
  store.create(annuals.find((c) => c.id === 'year-fig-table'), 'live');
  const stripe = channel ?? {
    start: async (o) => ({ checkout: 'cs_' + o.id, link: 'https://example.test/' + o.id }),
    notify: (result) => result,
  };
  const api = orders(store, { stripe });
  const buy = (month = '01') => api.start(buyer, {
    product: 'year-fig-table-' + month, provider: 'stripe', amount: 990,
  });
  const read = (id) => store.one('SELECT * FROM calendar_orders WHERE id=?', id);
  const send = (result) => api.hook('stripe', result, {});
  const paid = (id) => ({
    id, checkout: 'cs_' + id, payment: 'pi_' + id, status: 'paid', amount: 990, refund: 0,
    event: 'evt_' + id,
  });
  return { store, buyer, api, stripe, buy, read, send, paid };
}

test('an existing unpaid month can move to Stripe, and only a verified query grants access', async (t) => {
  const { store, buyer, api, stripe, buy, read, paid } = setup(t);
  const product = 'year-fig-table-01';
  const saved = await orders(store, {}).start(buyer, { product, provider: 'deferred', amount: 990 });
  for (const provider of ['deferred', 'alipay', 'wechat']) {
    await assert.rejects(api.start(buyer, { product, provider, amount: 990 }), { status: 409 });
  }
  const checkout = await buy();
  assert.equal(checkout.id, saved.id);
  assert.equal(read(saved.id).provider, 'stripe');
  assert.deepEqual(await api.start(buyer, { order: saved.id }), checkout);
  assert.equal(api.list(buyer.id).length, 1);
  assert.deepEqual(store.owned(buyer.id), []);
  stripe.query = async () => paid(saved.id);
  await assert.rejects(api.refresh({ id: 'other' }, saved.id), { status: 404 });
  await api.refresh(buyer, saved.id);
  await api.refresh(buyer, saved.id);
  assert.deepEqual(store.owned(buyer.id), [product]);
});

test('Stripe sessions, event IDs and payments cannot be used for another order', async (t) => {
  const { store, buyer, buy, read, send, paid } = setup(t);
  const a = paid((await buy()).id);
  const b = paid((await buy('02')).id);
  await assert.rejects(send({ ...b, status: 'closed', checkout: a.checkout }), { status: 409 });
  await assert.rejects(send({ ...b, checkout: a.checkout }), { status: 409 });
  await assert.rejects(send({ ...b, status: 'failed' }), { status: 409 });
  await send(a);
  await send(a);
  await assert.rejects(send({ ...b, event: a.event }), { status: 409 });
  await assert.rejects(send({ ...b, payment: a.payment }), { status: 409 });
  assert.equal(read(b.id).status, 'pending');
  assert.deepEqual(store.owned(buyer.id), ['year-fig-table-01']);
  // Invalid notifications did not consume this order's event ID.
  await send(b);
  assert.equal(store.owned(buyer.id).length, 2);
});

test('a Stripe refund before the completion webhook is verified and stays revoked', async (t) => {
  const { store, stripe, buyer, buy, read, send, paid } = setup(t);
  const trade = paid((await buy()).id);
  const refund = { payment: trade.payment, query: true, event: 'evt_refund' };
  let lookups = 0;
  stripe.findOrder = async (payment) => {
    assert.equal(payment, trade.payment);
    lookups++;
    return trade.id;
  };
  stripe.query = async () => ({ ...trade, payment: 'pi_unrelated' });
  await assert.rejects(send(refund), { status: 409 });
  assert.equal(read(trade.id).status, 'pending');
  stripe.query = async () => ({ ...trade, status: 'refunded', refund: 990 });
  await send(refund);
  await send(refund);
  await send(trade);
  assert.equal(lookups, 2);
  assert.equal(read(trade.id).status, 'refunded');
  assert.deepEqual(store.owned(buyer.id), []);
});

test('signed Stripe refund resolves a missing payment ID through Checkout and revokes the order', async (t) => {
  const webhook = 'whsec_test_only';
  const requests = [];
  let session;
  const channel = stripeChannel({
    webhook, secret: 'sk_test_fixture', origin: 'https://example.test',
    async fetcher(url, options) {
      const { pathname, searchParams } = new URL(url);
      requests.push(pathname);
      if (options.method === 'POST') {
        const id = options.body.get('client_reference_id');
        session = {
          id: 'cs_test_' + id, metadata: { order: id }, client_reference_id: id, livemode: false,
          mode: 'payment', currency: 'cny', amount_total: 990, url: 'https://checkout.stripe.com/test',
        };
        return Response.json({ ...session, status: 'open', payment_status: 'unpaid' });
      }
      const paid = { ...session, status: 'complete', payment_status: 'paid', payment_intent: 'pi_test' };
      if (pathname === '/v1/checkout/sessions') {
        assert.equal(searchParams.get('payment_intent'), paid.payment_intent);
        return Response.json({ object: 'list', data: [paid], has_more: false });
      }
      assert.equal(pathname, '/v1/checkout/sessions/' + session.id);
      return Response.json({ ...paid, payment_intent: {
        id: paid.payment_intent, currency: 'cny', amount: 990, amount_received: 990, status: 'succeeded',
        latest_charge: { id: 'ch_test', amount: 990, currency: 'cny', refunded: true, amount_refunded: 990 },
      } });
    },
  });
  const { store, buyer, buy, api, read } = setup(t, channel);
  const { id } = await buy();
  const raw = JSON.stringify({
    id: 'evt_refund', type: 'refund.created', livemode: false,
    data: { object: { id: 're_test', payment_intent: 'pi_test', status: 'succeeded' } },
  });
  const time = Math.floor(Date.now() / 1000);
  const sig = createHmac('sha256', webhook).update(time + '.' + raw).digest('hex');
  await api.hook('stripe', raw, { 'stripe-signature': 't=' + time + ',v1=' + sig });
  assert.equal(requests.length, 3);
  assert.equal(read(id).status, 'refunded');
  assert.equal(read(id).refunded, 990);
  assert.deepEqual(store.owned(buyer.id), []);
});

test('an expired Stripe link is reconciled before retrying, even if the webhook is delayed', async (t) => {
  const { store, stripe, buyer, api, buy, read, paid } = setup(t);
  const { id } = await buy();
  store.run('UPDATE calendar_orders SET created=0 WHERE id=?', id);
  stripe.query = async () => ({ id, status: 'pending', checkout: 'cs_' + id });
  await assert.rejects(api.start(buyer, { order: id }), { status: 409 });
  assert.equal(read(id).status, 'pending');
  stripe.query = async () => paid(id);
  await assert.rejects(buy(), { status: 409 });
  assert.equal(read(id).status, 'paid');
  assert.deepEqual(store.owned(buyer.id), ['year-fig-table-01']);
  assert.equal(api.list(buyer.id).length, 1);

  const old = await buy('02');
  store.run('UPDATE calendar_orders SET created=0 WHERE id=?', old.id);
  stripe.query = async (o) => ({ id: o.id, status: 'closed', checkout: o.checkout });
  await assert.rejects(buy('02'), { status: 409 });
  assert.equal(read(old.id).status, 'closed');
  assert.notEqual((await buy('02')).id, old.id);
});

test('a stale, never-delivered Stripe checkout cannot block a new order', async (t) => {
  const { store, buy, read } = setup(t);
  const { id } = await buy();
  store.run('UPDATE calendar_orders SET created=0,link=NULL,checkout=NULL WHERE id=?', id);
  await assert.rejects(buy(), { status: 409 });
  assert.equal(read(id).status, 'closed');
  assert.notEqual((await buy()).id, id);
});

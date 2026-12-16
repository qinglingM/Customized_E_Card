import test from 'node:test';
import assert from 'node:assert/strict';
import { createHmac } from 'node:crypto';
import { readFile, mkdtemp, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import sharp from 'sharp';
import { harness, fixture } from './helpers.mjs';
import { stripe } from '../packages/server/payments.mjs';
import { monthData } from '../packages/core/calendar.mjs';
import { compose, withEvents, starters, months } from '../packages/core/series.mjs';
import { calendarArt } from '../packages/core/calendar-art.mjs';
import { createStudio } from '../packages/core/studio.mjs';
const account = (handle) => ({ handle, password: 'only-in-test-12345' });
const retiredSeries = ['year-paper-botanical','year-tidal-light','year-party-scrapbook','year-misty-lake'];
const availableDesigns = 34 - retiredSeries.length;
const date = { year: 2028, month: 2, collection: 'flora' };
const event = {
  date: '2028-02-29',
  start: '13:00',
  end: '14:00',
  title: '生日',
  color: '#894367',
  description: '预约蛋糕',
};
test('Gregorian day counts, weekday alignment, neighboring dates and legacy rollover', () => {
  for (const year of [1900, 2000, 2026, 2027, 2028, 2099, 2100])
    for (const n of months)
      for (const weekStart of [0, 1]) {
        const { cells, columns } = monthData({ year, month: n - 1, weekStart, locale: 'zh' });
        const days = cells.filter((c) => c.current);
        const leap = year === 2000 || year === 2028;
        assert.equal(days.length, n === 2 ? (leap ? 29 : 28) : [4, 6, 9, 11].includes(n) ? 30 : 31);
        assert.equal(columns[0].text, weekStart ? '一' : '日');
        assert.equal(cells.length % 7, 0);
        assert.ok(cells.length <= 42);
        for (const [i, cell] of cells.entries()) {
          assert.equal(new Date(cell.id).getUTCDay(), (cell.column + weekStart) % 7);
          if (i) assert.equal(Date.parse(cell.id) - Date.parse(cells[i - 1].id), 86400000);
        }
      }
  const studio = createStudio({ load: () => [], save: () => true });
  studio.open('calendar-paper-botanical');
  studio.changeFields({ year: 2026, month: 11 });
  studio.moveMonth(1);
  assert.equal(studio.editing.data.year, 2027);
  assert.equal(studio.editing.data.month, 0);
  studio.historyStep(-1);
  assert.equal(studio.editing.data.year, 2026);
});
test('Calendar Studio serves the white theme, editor styles and brand artwork', async (t) => {
  const { client } = await harness(t);
  const get = client();
  const html = String(await get('/apps/calendar/'));
  assert.match(html, /name="theme-color" content="#ffffff"/i);
  for (const file of ['styles.css', 'detail-cherry.css', 'editor-cherry.css']) {
    assert.ok(html.includes(`href="./${file}`));
    assert.ok((await get('/apps/calendar/' + file)).length);
  }
  for (const asset of ['cherries', 'wordmark', 'masthead', 'stripes']) {
    const file = await get(`/assets/studio/${asset}.webp`);
    assert.equal((await sharp(file).metadata()).format, 'webp');
  }
});
test('store, role checks, original asset gating, uploads, publication guards and static routes', async (t) => {
  const { client, app } = await harness(t);
  const req = client();
  for (const path of [
    '/',
    '/apps/calendar/',
    '/apps/desktop/',
    '/apps/mobile/',
    '/packages/browser/landing.mjs',
    '/apps/calendar/editor.mjs',
    '/apps/calendar/drafts.mjs',
    '/apps/calendar/admin.mjs',
  ])
    assert.ok((await req(path)).length);
  await req('/packages/server/calendar.sql', undefined, 404);
  const cat = await req('state');
  assert.equal(cat.collections.length, availableDesigns + starters.length);
  assert.equal(cat.collections.filter(c=>c.source).length, availableDesigns);
  assert.ok(cat.collections.some(c=>c.id==='year-amber-cup' && c.name==='琥珀雾杯'));
  assert.ok(cat.collections.some(c=>c.id==='year-lighthouse-shore' && c.name==='灯塔听潮'));
  for (const id of retiredSeries) {
    assert.ok(!cat.collections.some(c=>c.id===id));
    assert.ok(!cat.products.some(p=>p.id.startsWith(id)));
  }
  assert.equal(cat.products.filter((p) => p.kind === 'single').length, 0);
  assert.deepEqual(cat.products.filter((p) => !p.id.startsWith('year-')).map((p) => p.id).sort(),
    ['flora-12', 'harvest-09', 'tide-08']);
  assert.ok(cat.products.every((p) => p.price === (p.kind==='series'?6990:990) && p.available));
  for (const c of cat.collections) {
    assert.deepEqual(
      c.slots.map((s) => s.month),
      months,
    );
    if(c.source) { assert.ok(c.slots.every(slot=>cat.products.some(p=>p.id===slot.id))); continue; }
    assert.equal(c.slots.filter((s) => !s.preview).length, 11);
    assert.equal((await sharp(await req(c.cover)).metadata()).format, 'webp');
  }
  await req('art/flora-12', undefined, 401);
  await req('register', account('editor'), 403, { origin: 'https://invalid.example' });
  await req('register', account('editor'));
  await req('admin', { action: 'overview' }, 403);
  await req('art/flora-12', undefined, 403);
  app.store.run('UPDATE users SET admin=1');
  const admin = (action, input = {}, status = 200) =>
    req('admin', { id: 'flora', action, ...input }, status);
  await admin('status', { status: 'live' }, 400);
  await admin('create', { name: 'test', style: 'style', description: 'new', preset: 'paper-botanical' });
  const adminCatalog = (await req('state')).collections;
  assert.equal(adminCatalog.length, 38);
  for (const id of retiredSeries) assert.equal(adminCatalog.find(c=>c.id===id).status,'retired');
  const file = await readFile('assets/calendars/winter-botanical.png');
  await admin('slot', {
    month: 1,
    name: '花',
    preset: 'paper-botanical',
    dx: 0,
    dy: 0,
    hy: 0,
    image: 'data:image/png;base64,' + file.toString('base64'),
    approved: true,
  });
  app.store.run(
    "UPDATE calendar_templates SET approved=1,asset=(SELECT cover FROM calendar_collections WHERE id='flora') WHERE collection='flora'",
  );
  await admin('status', { status: 'live' }, 400);
  await admin('price', { price: 1290, active: false, id: 'flora-01' });
  assert.equal(app.store.one("SELECT price FROM calendar_products WHERE id='flora-01'").price, 1290);
  await req('logout', {});
  await req('admin', { action: 'overview' }, 401);
});
test('event create/read/update/delete across users and persistent restart', async (t) => {
  const dir = await mkdtemp(join(tmpdir(), 'cal-test-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  const path = join(dir, 'test.sqlite');
  const { client } = await harness(t, {}, path);
  const a = client(),
    b = client();
  await a('register', account('anna'));
  await b('register', account('bob'));
  await a('event', { ...event, date: '2027-02-29' }, 400);
  await a('event', event);
  await a('event', { ...event, title: '第二场' });
  const read = async (who) => (await who('month', { year: 2028, month: 2 })).events;
  const list = await read(a);
  assert.equal(list.length, 2);
  assert.equal((await read(b)).length, 0);
  const id = list[0].id;
  await b('event', { ...event, id }, 404);
  await b('delete-event', { id }, 404);
  await a('event', { ...event, id, title: '更新后' });
  await a('logout', {});
  await a('month', date, 401);
  const other = await harness(t, {}, path);
  const restored = other.client();
  await restored('login', account('anna'));
  assert.equal((await read(restored)).find((x) => x.id === id).title, '更新后');
  await restored('delete-event', { id });
  assert.equal((await read(restored)).length, 1);
});
test('signed Stripe fixtures through request listener, single / full / bundle, retry, refund and authorization', async (t) => {
  const sessions = new Map(),
    webhook = 'locally-signed-test-only';
  const provider = stripe({
    origin: 'https://example.test',
    secret: 'sk_test_fixture',
    webhook,
    fetcher: async (url, options) => {
      if (!options.body) return Response.json(sessions.get(url.split('/').at(-1).split('?')[0]));
      const id = options.body.get('client_reference_id');
      const obj = {
        id: 'cs_' + id,
        client_reference_id: id,
        livemode: false,
        mode: 'payment',
        payment_status: 'paid',
        metadata: { order: id },
        currency: 'cny',
        payment_intent: 'pi_' + id,
        amount_total: Number(options.body.get('line_items[0][price_data][unit_amount]')),
        url: 'https://checkout.stripe.com/test',
      };
      sessions.set(obj.id, obj);
      return Response.json(obj);
    },
  });
  const { client, app } = await harness(t, { stripe: provider });
  const a = client(),
    b = client(),
    hook = client();
  await a('register', account('anna'));
  await b('register', account('bob'));
  const checkout = (product, amount, status = 200, confirmOverlap = false) =>
    a('checkout', { product, amount, confirmOverlap, provider: 'stripe' }, status);
  await checkout('flora', 6990, 409);
  await fixture(app.store);
  const { products } = await a('state');
  assert.equal(products.filter((p) => p.kind !== 'single').length, 40 + availableDesigns * 13);
  await checkout('flora-02', 1, 409);
  await a('month', date, 403);
  await a('export', date, 403);
  const buy = await checkout('flora-02', 990);
  assert.equal((await checkout('flora-02', 990)).id, buy.id);
  await checkout('flora', 6990, 409);
  await b('checkout', { order: buy.id }, 409);
  const deliver = async (o, id, extra = {}, status = 204, type = 'checkout.session.completed') => {
    const object = { ...sessions.get('cs_' + o.id), ...extra };
    const raw = JSON.stringify({ id, type, livemode: false, data: { object } });
    const ts = Math.floor(Date.now() / 1000);
    const sig = createHmac('sha256', webhook)
      .update(ts + '.' + raw)
      .digest('hex');
    await hook('hook/stripe', raw, status, { 'stripe-signature': 't=' + ts + ',v1=' + sig });
  };
  await hook('hook/stripe', '{}', 403);
  await deliver(buy, 'bad', { amount_total: 1 }, 409);
  assert.deepEqual((await a('state')).rights, []);
  await deliver(buy, 'evt1');
  await deliver(buy, 'evt1');
  await checkout('flora-02', 990, 409);
  assert.deepEqual((await a('state')).rights, ['flora-02']);
  await a('export', { ...date, year: 2030 });
  await a('export', { ...date, annual: true }, 403);
  await a('art/flora-02');
  await b('art/flora-02', undefined, 403);
  const draft = { slot: 'flora-02', year: 2028, version: 0, data: { title: '我的二月' } };
  await a('save', draft);
  await a('save', draft, 409);
  await b('save', draft, 403);
  assert.equal((await a('month', date)).data.title, draft.data.title);
  assert.equal((await a('month', { ...date, year: 2029 })).data.title, undefined);
  assert.equal((await a('month', { ...date, month: 3 })).slot, null);
  await checkout('flora', 6990, 409);
  const full = await checkout('flora', 6990, 200, true);
  await deliver(full, 'evt2');
  assert.equal((await a('export', { ...date, annual: true })).slots.length, 12);
  const bundle = await checkout(products.find((x) => x.kind === 'bundle').id, 19900, 200, true);
  await a('refresh', { id: bundle.id });
  const rights = async () => (await a('state')).rights;
  assert.equal((await rights()).length, 36);
  const refund = async (o, n, id) => {
    const session = sessions.get('cs_' + o.id);
    session.payment_intent = {
      id: 'pi_' + o.id,
      latest_charge: { refunds: { data: [{ status: 'succeeded', amount: n }] } },
    };
    await deliver(o, id, {}, 204, 'charge.refunded');
  };
  await refund(bundle, 19900, 'evt3');
  assert.equal((await rights()).length, 12);
  await refund(full, 6990, 'evt4');
  assert.deepEqual(await rights(), ['flora-02']);
  await deliver(full, 'late');
  assert.deepEqual(await rights(), ['flora-02']);
  await refund(buy, 990, 'evt5');
  assert.deepEqual(await rights(), []);
  await a('export', date, 403);
  await a('art/flora-02', undefined, 403);
  assert.equal((await b('orders', {})).orders.length, 0);
  assert.equal((await a('orders', {})).orders.length, 3);
});
test('all seeded samples render dynamically with and without events', async () => {
  for (const c of starters) {
    const s = c.slots.find((s) => s.preview),
      t = compose(c, s);
    const d = { ...t.calendar.defaults, year: 2028, month: s.month - 1 };
    const day = '2028-' + String(s.month).padStart(2, '0') + '-08';
    const svg = calendarArt(t, withEvents(d, [{ date: day, title: 'A & B' }]), 'export');
    assert.match(svg, /A &amp; B/);
    assert.doesNotMatch(calendarArt(t, d, 'export'), /A &amp; B/);
    assert.match(svg, /2028/);
  }
});
test('delayed payment, partial refunds, duplicate notifications and cross-channel overlap', async (t) => {
  const local = {
    start: async (o) => ({ link: 'test/' + o.id }),
    notify: (raw) => JSON.parse(raw),
  };
  const { client, app } = await harness(t, { wechat: local, alipay: local });
  await fixture(app.store);
  const user = client(),
    hook = client();
  await user('register', account('chen'));
  const buy = (provider, product, amount, status = 200) =>
    user('checkout', { provider, product, amount, confirmOverlap: true }, status);
  const a = await buy('wechat', 'tide-08', 990);
  await buy('alipay', 'tide', 6990, 409);
  const notify = (provider, o, amount, event, refund = 0, status = 204) =>
    hook(
      'hook/' + provider,
      JSON.stringify({
        id: o.id,
        amount,
        event,
        status: refund ? 'partial' : 'paid',
        payment: 'trade-' + o.id,
        refund,
        increment: provider === 'wechat',
      }),
      status,
    );
  const rights = async () => (await user('state')).rights;
  assert.deepEqual(await rights(), []);
  await notify('alipay', a, 990, 'wrong-channel', 0, 404);
  await notify('wechat', a, 990, 'wx-paid');
  const b = await buy('alipay', 'tide', 6990);
  await notify('alipay', b, 6990, 'ali-paid', 0, 200);
  assert.equal((await rights()).length, 12);
  await notify('wechat', a, 990, 'wx-refund-1', 500);
  await notify('wechat', a, 990, 'wx-refund-1', 500);
  await notify('alipay', b, 6990, 'ali-refund', 6990, 200);
  assert.deepEqual(await rights(), ['tide-08']);
  const partial = (await user('orders', {})).orders.find((o) => o.id === a.id);
  assert.equal(partial.status, 'partial');
  assert.equal(partial.refunded, 500);
  await notify('wechat', a, 990, 'wx-refund-2', 490);
  await notify('wechat', a, 990, 'wx-late');
  assert.deepEqual(await rights(), []);
  await user('art/tide-08', undefined, 403);
});

test('only real calendars remain in the catalog and search', async () => {
  const { templates, findTemplates, templateById } = await import('../packages/core/catalog.mjs');
  assert.equal(templates.length, 44);
  assert.equal(findTemplates({ category: 'calendar' }).length, 34);
  for (let i = 0; i < 5; i++) assert.equal(templateById('calendar-' + i), undefined);
  assert.equal(findTemplates({ query: '柑橘餐桌' }).length, 1);
});

test('no gateway required to order, deferred orders can be resumed, refunded or cancelled', async (t) => {
  const channels = {};
  const { client } = await harness(t, channels);
  const buyer = client(), other = client();
  await buyer('register', account('buyer'));
  await other('register', account('other'));
  const item = { product: 'year-garden-table-03', amount: 990, provider: 'deferred' };
  await buyer('checkout', { ...item, amount: 1 }, 409);
  await buyer('checkout', { ...item, product: 'flora-01' }, 409);
  const month = await buyer('checkout', { ...item, product: 'flora-12' });
  await other('cancel-order', { id: month.id }, 409);
  await buyer('cancel-order', { id: month.id });
  const pending = await buyer('checkout', item);
  assert.ok(pending.pending);
  assert.equal((await buyer('checkout', item)).id, pending.id);
  assert.deepEqual((await buyer('state')).rights, []);
  channels.wechat = { start: async () => ({ link: 'test/qr' }), notify: JSON.parse };
  const resumed = await buyer('checkout', { order: pending.id, provider: 'wechat' });
  assert.equal(resumed.id, pending.id);
  await buyer('cancel-order', { id: resumed.id }, 409);
  const notify = (refund) => client()('hook/wechat', JSON.stringify({
    id: resumed.id, amount: 990, event: 'evt' + refund, status: refund ? 'refunded' : 'paid',
    payment: 'test-trade', refund,
  }), 204);
  await notify(0);
  assert.deepEqual((await buyer('state')).rights, [item.product]);
  assert.deepEqual((await other('state')).rights, []);
  await notify(990);
  assert.deepEqual((await buyer('state')).rights, []);
});

test('34 annual designs render 408 months, selection, upgrade and legacy grants',async t=>{
  const {annuals,choiceId,selection}=await import('../packages/core/annual.mjs');
  const {compose}=await import('../packages/core/series.mjs');
  assert.equal(annuals.length,34);
  assert.equal(new Set(annuals.flatMap(c=>c.slots.map(s=>s.id))).size,408);
  for(const c of annuals) for(const slot of c.slots){
    const tmp=compose(c,slot);
    const output=calendarArt(tmp,{...tmp.calendar.defaults,year:2028,month:slot.month-1},'test');
    assert.ok(!output.includes('NaN') && output.includes('2028') && output.includes(slot.preview),slot.id);
  }
  const {app,client}=await harness(t);
  const req=client();
  await req('register',account('annual'));
  const c=annuals.find(c=>c.status==='live');
  const id=choiceId(c,c.slots.slice(0,2).map(s=>s.id));
  const buy={product:id,provider:'deferred',amount:1980};
  await req('checkout',{...buy,amount:1},409);
  const order=await req('checkout',buy);
  const {run,one}=app.store;
  const uid=one('SELECT id FROM users WHERE handle=?','annual').id;
  run("UPDATE calendar_orders SET status='paid' WHERE id=?",order.id);
  run('INSERT INTO calendar_entitlements(user,orders,slot,granted) SELECT ?,orders,slot,1 FROM calendar_order_items WHERE orders=?',uid,order.id);
  const next=await req('state');
  assert.equal(next.rights.length,2);
  const rest=choiceId(c,c.slots.slice(2).map(s=>s.id));
  const offer=selection(next,rest);
  assert.equal(offer.price,5825);
  await req('checkout',{...buy,product:rest,amount:offer.price});
  const body={collection:c.id,year:2028,month:1,weekStart:0};
  await req('export',body);
  await req('export',{...body,annual:true},403);
  run("INSERT INTO calendar_orders(id,user,product,name,amount,provider,created,status) VALUES('prior',?,?,'prior',990,'deferred',1,'paid')",uid,c.source);
  await req('export',{...body,annual:true});
  assert.equal((await req('month',{...body,month:12})).slot,c.slots[11].id);
  await app.store.seed();
  assert.equal((await req('state')).collections.filter(c=>c.source).length,availableDesigns);
});

test('retired series cannot be purchased after upgrade and historical orders retain all months', async t => {
  const { annualProducts } = await import('../packages/core/annual.mjs');
  const { app, client } = await harness(t);
  const req = client();
  await req('register', account('prior-owner'));
  const { run, one } = app.store;
  const uid = one("SELECT id FROM users WHERE handle='prior-owner'").id;
  for (const id of retiredSeries) run("UPDATE calendar_collections SET status='live' WHERE id=?", id);
  await app.store.seed();
  assert.equal(annualProducts.length, availableDesigns * 13);
  for (const id of retiredSeries) {
    assert.equal(one('SELECT status FROM calendar_collections WHERE id=?', id).status, 'retired');
    assert.ok(!annualProducts.some(p => p.id.startsWith(id)));
    for (const [product,amount] of [[id,6990],[id+'-01',990]]) {
      await req('checkout', {provider:'deferred', product, amount}, 409);
    }
  }
  const id = 'year-paper-botanical';
  run("INSERT INTO calendar_orders(id,user,product,name,amount,provider,created,status) VALUES('old',?,'calendar-paper-botanical','original',990,'deferred',1,'paid')", uid);
  const state = await req('state');
  assert.equal(state.collections.find(c => c.id===id).status, 'retired');
  assert.ok(!state.products.some(p=>p.id.startsWith(id)));
  const exported = await req('export', {collection:id,year:2027,month:1,annual:true});
  assert.equal(exported.slots.length,12);
});

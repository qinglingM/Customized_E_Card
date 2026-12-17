import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, writeFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { paymentChannels } from '../packages/server/payments.mjs';
import { annuals, annualProducts, selection, choiceId } from '../packages/core/annual.mjs';
import { priceCatalog, formatMoney } from '../packages/core/pricing.mjs';
import { harness } from './helpers.mjs';

test('PayPal sees only USD list prices, with legacy CNY left intact', () => {
  const raw = { collections: annuals, products: annualProducts, rights: [] };
  const usd = priceCatalog(raw,'USD');
  assert.equal(usd.products.filter(p=>p.price===299 && p.available).length,360);
  assert.equal(usd.products.filter(p=>p.price===1999 && p.available).length,30);
  const c = annuals.find(x=>x.id==='year-fig-table');
  const months = c.slots.map(s=>s.id);
  assert.equal(selection(usd,choiceId(c,months.slice(0,2))).price,598);
  assert.equal(selection(usd,choiceId(c,months)).price,1999);
  usd.rights = months.slice(0,2);
  assert.equal(selection(usd,choiceId(c,months.slice(2))).price,1666);
  assert.equal(formatMoney(299, 'USD'), 'US$2.99');
  assert.equal(formatMoney(1999, 'USD'), 'US$19.99');
  assert.equal(formatMoney(raw.products.find(p=>p.id===c.id).price,'CNY'),'¥69.90');
  assert.throws(()=>priceCatalog(raw,'EUR'));
});

test('PayPal setup keeps server credentials private and requires opt-in for extra methods', async t => {
  const dir = mkdtempSync(join(tmpdir(),'pp-studio-'));
  t.after(()=>rmSync(dir,{recursive:true,force:true}));
  const env = {PAYMENT_MODE:'sandbox', PAYMENT_PROVIDER:'paypal'};
  for (const [name,value] of Object.entries({CLIENT_ID:'appPublic',MERCHANT_ID:'merchant1',WEBHOOK_ID:'hookPrivate',SECRET:'onlyForServer'})) {
    const path = join(dir,name);
    writeFileSync(path,value+'\n',{mode:0o600});
    env['PAYPAL_'+name+'_FILE'] = path;
  }
  const setup = (extras={})=>paymentChannels({...env,...extras},'https://example.test');
  assert.deepEqual(setup({PAYMENT_MODE:'off'}),{});
  assert.throws(()=>setup({PAYPAL_SECRET_FILE:''}));
  assert.throws(()=>setup({PAYPAL_SECRET:'duplicate'}));
  assert.throws(()=>setup({PAYPAL_GOOGLE_PAY:'on',PAYMENT_MODE:'live'}));
  assert.equal(setup().paypal.publicOptions.googleEnabled,false);
  assert.equal(setup().paypal.publicOptions.cardEnabled,false);
  const channels=setup({PAYPAL_GOOGLE_PAY:'on',PAYPAL_CARD:'on'});
  assert.deepEqual(Object.keys(channels),['paypal']);
  assert.ok(channels.paypal.publicOptions.cardEnabled && channels.paypal.publicOptions.googleEnabled);
  const { client } = await harness(t, channels);
  const buyer = client(), product='year-fig-table-04';
  await buyer('paypal-info',{product},401);
  await buyer('register',{handle:'checkoutbuyer',password:'sandbox-form-test-123'});
  const info=await buyer('paypal-info',{product});
  assert.equal(info.amount,299);
  assert.equal(info.currency,'USD');
  assert.equal(info.clientId,'appPublic');
  assert.doesNotMatch(JSON.stringify([info,await buyer('state')]),/hookPrivate|onlyForServer/);
  await buyer('paypal-info',{product:'year-misty-lake'},409);
  await buyer('paypal-capture',{id:'unknown',checkout:'unknown'},404);
  const html=String(await buyer('/apps/calendar/pay.html'));
  assert.doesNotMatch(html,/__PAY_NONCE__|onlyForServer/);
  assert.match(html,/nonce="[a-z0-9+/]{24}"/i);
  assert.notEqual(html,String(await buyer('/apps/calendar/pay.html')));
  for (const f of ['pay.mjs','pay.css','paypal-sdk.mjs']) assert.ok((await buyer('/apps/calendar/'+f)).length);
  await buyer('/packages/server/paypal.mjs',undefined,404);
  await buyer('/deploy/compose.paypal.yaml',undefined,404);
});

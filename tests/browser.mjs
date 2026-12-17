// Calendar Studio end-to-end test. The tester completes a hosted checkout with test data.
import { chromium } from 'playwright';
import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';

const origin = process.env.CALENDAR_E2E_ORIGIN;
const provider = process.env.E2E_PROVIDER || 'paypal';
assert.ok(['paypal','stripe'].includes(provider), 'Only PayPal or Stripe sandbox is supported');
assert.ok(
  origin && new URL(origin).origin === origin && origin.startsWith('https://') &&
    !['calendarstudio.top', 'www.calendarstudio.top'].includes(new URL(origin).hostname),
  'Set CALENDAR_E2E_ORIGIN to a disposable HTTPS sandbox',
);
const start = origin + '/apps/calendar/';
const stateURL = origin + '/api/calendar/state';
function verifySandbox(state) {
  assert.equal(state.sandbox, true, 'Refusing to use a non-sandbox server');
  assert.deepEqual(state.channels, [provider], 'Unexpected sandbox payment provider');
  return state;
}
const response = await fetch(stateURL, { redirect: 'error' });
assert.ok(response.ok, 'Sandbox state is unavailable');
const state = verifySandbox(await response.json());
const collection = state.collections.find((c) => c.id === 'year-fig-table' && c.status === 'live');
assert.ok(collection, '无花果瓷盘 must be published in the test environment');
const product = state.products.find((p) => p.available && p.kind === 'series' && p.id === collection.id);
assert.ok(product, 'The full year must be available for purchase');
assert.equal(collection.slots.length, 12);
const slots = collection.slots.map((s) => s.id);
assert.deepEqual([...product.slots].sort(), [...slots].sort());
const browser = await chromium.launch({
  headless: false,
  channel: process.env.CHROME_CHANNEL || undefined,
});
try {
  const page = await browser.newPage({ acceptDownloads: true, viewport: { width: 1366, height: 940 } });
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  const button = (text) => page.getByRole('button', { name: text, exact: true });
  const link = (text) => page.getByRole('link', { name: text, exact: true });
  const getState = async () => verifySandbox(await (await page.request.get(stateURL, { maxRedirects: 0 })).json());
  const seriesLink = page.locator('#results .collection[href="#detail/' + collection.id + '"]');
  await page.goto(start + '#store');
  assert.equal(await page.title(), 'Calendar Studio');
  await button('登录').click();
  await page.locator('#toggle').click();
  await page.locator('[name=handle]').fill('qa_' + randomBytes(7).toString('hex'));
  await page.locator('[name=password]').fill(randomBytes(22).toString('hex'));
  await button('注册并登录').click();
  await page.locator('[data-logout]').waitFor();
  await seriesLink.click();
  // The API intentionally omits built-in preview URLs. The client resolves the 12 masters.
  await page.locator('.slots a:nth-child(12) > svg.calendar-art').waitFor();
  assert.equal(await page.locator('.slots a > svg.calendar-art').count(), 12);
  await page.locator('.slots a:nth-child(4)').click();
  await page.locator('.month-actions [data-buy="year-fig-table-04"]').waitFor();
  assert.match(await page.locator('.edit-month').getAttribute('href'), /\/4$/);
  assert.match(await page.locator('.zoom > svg').getAttribute('aria-label'), /April/);
  const frame = await page.locator('.detail .large').boundingBox();
  assert.deepEqual(await page.locator('.zoom > svg').boundingBox(), frame);
  await button('下一年').click();
  await page.locator('[data-buy="' + collection.id + '"]').click();
  const before = await getState();
  assert.ok(before.user && slots.every((id) => !before.rights.includes(id)));
  const pay = page.locator(provider === 'paypal' ? '#wallet' : '#popup [data-provider="stripe"]');
  if (provider === 'paypal') {
    await page.waitForURL(url => url.pathname === '/apps/calendar/pay.html');
    await page.locator('#test').waitFor({ state: 'visible' });
    assert.equal(await page.locator('#amount').innerText(), 'US$19.99');
  } else assert.match(await pay.innerText(), /测试/);
  // Capture the body before the hosted checkout navigation discards the previous document.
  const [result] = await Promise.all([
    page.waitForResponse((r) =>
      r.url() === origin + '/api/calendar/checkout' && r.request().method() === 'POST',
    ).then((r) => {
      const request = r.request().postDataJSON();
      assert.equal(request.provider, provider);
      assert.equal(request.product, product.id);
      assert.equal(request.amount, product.price);
      assert.ok(r.ok(), 'Sandbox checkout failed');
      return r.json();
    }),
    pay.click(),
  ]);
  assert.match(result.id, /^[a-f0-9]{32}$/);
  const checkoutURL = new URL(result.link);
  assert.ok(provider === 'paypal'
    ? checkoutURL.origin === 'https://www.sandbox.paypal.com' && checkoutURL.searchParams.get('token') === result.checkout
    : checkoutURL.origin === 'https://checkout.stripe.com' && checkoutURL.pathname.includes('/cs_test_'),
    'Expected a test checkout session');
  console.log('请仅使用沙箱测试账号或测试卡，等待自动跳回 Calendar Studio。');
  // The app consumes the return parameters and clears them with history.replaceState.
  await page.waitForURL(start + '#orders', { timeout: 300000 });
  const order = page.locator('.order').filter({ hasText: result.id });
  await order.waitFor();
  const deadline = Date.now() + 90000;
  let unlocked = false;
  while (Date.now() < deadline) {
    const current = await getState();
    assert.equal(current.user?.id, before.user.id);
    if (slots.every((id) => current.rights.includes(id))) {
      unlocked = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  assert.ok(unlocked, 'Checkout did not grant the full series within 90 seconds');
  await order.locator('.order-state[data-state="paid"]').waitFor();
  await page.locator('#studio-nav').getByRole('link', { name: '我的日历', exact: true }).click();
  await seriesLink.click();
  await page.locator('.slots a[aria-current="true"][href="#detail/' + collection.id + '/1"]').waitFor();
  assert.equal(await page.locator('.slots a').filter({ hasText: '已购' }).count(), 12);
  await link('应用到我的日历').click();
  await button('下个月').click();
  await page.locator('#year-strip [data-month="2"][aria-pressed="true"]').waitFor();
  await page.locator('#panel [data-tab="calendar"]').click();
  await page.locator('#f-year').fill('2028');
  await page.locator('#f-year').press('Tab');
  await page.waitForURL(start + '#calendar/' + collection.id + '/2028/2');
  await page.locator('#canvas [data-date="2028-02-29"]').click();
  assert.equal(await page.locator('#popup [name=date]').inputValue(), '2028-02-29');
  await page.locator('#popup [name=title]').fill('闰日测试');
  await button('保存事件').click();
  await page.locator('.event').filter({ hasText: '闰日测试' }).waitFor();
  await page.reload();
  await page.locator('.event').filter({ hasText: '闰日测试' }).waitFor();
  const viewBox = await page.locator('#canvas > svg.calendar-art').getAttribute('viewBox');
  const [, , artWidth, artHeight] = viewBox.split(/\s+/).map(Number);
  const expectedHeight = 1080 * artHeight / artWidth;
  const output = [];
  for (const width of [1366, 390]) {
    await page.setViewportSize({ width, height: 880 });
    assert.equal(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1), true);
    if (width === 390) await page.locator('#include').uncheck();
    await button('导出').click();
    const download = page.waitForEvent('download');
    await page.locator('[data-format=png]').click();
    const file = await readFile(await (await download).path());
    const meta = await sharp(file).metadata();
    assert.deepEqual([meta.format, meta.width, meta.height], ['png', 1080, expectedHeight]);
    output.push(file);
  }
  assert.ok(!output[0].equals(output[1]), 'Event visibility did not affect export');
  assert.deepEqual(errors, []);
  console.log(provider, 'sandbox checkout, authorization, event persistence and PNG verified');
} finally {
  await browser.close();
}

// Run only against a disposable HTTPS sandbox with at least one reviewed, published series.
// The tester completes the hosted provider's test payment, never a production charge.
import { chromium } from 'playwright';
import { strict as assert } from 'node:assert';
import { randomBytes } from 'node:crypto';
import sharp from 'sharp';
import { readFile } from 'node:fs/promises';

const origin = process.env.CALENDAR_E2E_ORIGIN;
const provider = process.env.E2E_PROVIDER || 'stripe';
assert.ok(
  origin && new URL(origin).origin === origin && origin.startsWith('https://'),
  'Set CALENDAR_E2E_ORIGIN to a disposable HTTPS sandbox',
);
assert.ok(['stripe', 'alipay'].includes(provider));
const start = origin + '/apps/calendar/';
const state = await (await fetch(origin + '/api/calendar/state')).json();
assert.ok(
  state.sandbox && state.channels.includes(provider),
  'No matching test provider, refusing to start checkout',
);
const collection = state.collections.find(
  (c) => c.status === 'live' && state.products.some((p) => p.available && p.id === c.id),
);
assert.ok(collection, 'No published collection in test environment');
assert.equal(collection.slots.length, 12);
assert.ok(collection.slots.every((s) => s.preview));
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
  const navigate = async (hash) => {
    await page.goto(start + hash);
  };
  await navigate('#store');
  await button('登录').click();
  await page.locator('#toggle').click();
  await page.locator('[name=handle]').fill('qa_' + randomBytes(7).toString('hex'));
  await page.locator('[name=password]').fill(randomBytes(22).toString('hex'));
  await button('注册并登录').click();
  await page.locator('[data-logout]').waitFor();
  await page.locator('.collection[href="#detail/' + collection.id + '"]').click();
  assert.equal(await page.locator('.slots a').count(), 12);
  await button('下一年').click();
  await page.locator('[data-buy="' + collection.id + '"]').click();
  const checkout = page.waitForResponse((r) => r.url() === origin + '/api/calendar/checkout');
  await page.locator('[data-provider="' + provider + '"]').click();
  const result = await (await checkout).json();
  assert.ok(result.id);
  console.log('请在测试收银台完成测试付款，等待自动跳回。');
  await page.waitForURL(start + '#orders', { timeout: 300000 });
  await page.locator('.order').first().waitFor();
  const deadline = Date.now() + 90000;
  let unlocked = false;
  while (Date.now() < deadline) {
    const state = await (await page.request.get(origin + '/api/calendar/state')).json();
    if (collection.slots.every((s) => state.rights.includes(s.id))) {
      unlocked = true;
      break;
    }
    await new Promise((r) => setTimeout(r, 2000));
  }
  assert.ok(unlocked, 'Checkout did not grant the full series within 90 seconds');
  await page.locator('.order').filter({ hasText: result.id }).filter({ hasText: '已支付' }).waitFor();
  await link('我的系列').click();
  await page.locator('.collection').filter({ hasText: collection.name }).click();
  await page.locator('.slots a').first().click();
  await page.locator('.slots a').first().waitFor();
  assert.equal(await page.locator('.slots a').filter({ hasText: '已购' }).count(), 12);
  await link('应用到我的日历').click();
  await button('下个月').click();
  await page.waitForURL(/\/2$/);
  await button('日历').click();
  await page.locator('#f-year').fill('2028');
  await page.locator('#f-year').press('Tab');
  await page.locator('[data-date="2028-02-29"]').first().click();
  await page.locator('#popup [name=title]').fill('闰日测试');
  await button('保存事件').click();
  await page.locator('.event').filter({ hasText: '闰日测试' }).waitFor();
  await page.reload();
  await page.locator('.event').filter({ hasText: '闰日测试' }).waitFor();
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
    assert.deepEqual([meta.format, meta.width, meta.height], ['png', 1080, 1920]);
    output.push(file);
  }
  assert.ok(!output[0].equals(output[1]), 'Event visibility did not affect export');
  assert.deepEqual(errors, []);
  console.log('Sandbox checkout, authorization, calendar, event persistence and PNG verified');
} finally {
  await browser.close();
}

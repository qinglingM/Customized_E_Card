// Read-only smoke test, also works against a static copy of Calendar Studio.
import { chromium } from 'playwright';
import assert from 'node:assert/strict';
import { templates } from '../packages/core/catalog.mjs';

const app = new URL(process.env.CALENDAR_EDITOR_URL || 'http://127.0.0.1:8001/apps/calendar/');
const browser = await chromium.launch({ channel: process.env.CHROME_CHANNEL || undefined });
try {
  const page = await browser.newPage();
  const errors = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await page.goto(app.href);
  const singles = page.locator('a[data-single]');
  await singles.first().waitFor();
  const originals = templates.filter((t) => t.cat === 'calendar');
  assert.equal(await singles.count(), originals.length);
  const series = await page
    .locator('.series-card .edit-month')
    .evaluateAll((links) => links.map((a) => a.href));
  assert.ok(series.length);
  for (const width of [390, 1366]) {
    await page.setViewportSize({ width, height: 840 });
    const mode = width === 390 ? 'mobile' : 'desktop';
    await page
      .locator('a[data-single][href*="../' + mode + '/"]')
      .first()
      .waitFor();
    const links = await singles.evaluateAll((items) => items.map((a) => a.href));
    for (const [i, url] of links.entries()) {
      const t = originals[i];
      assert.equal(new URL(url).searchParams.get('edit'), t.id);
      await page.goto(url);
      await page.getByRole('heading', { name: t.name, exact: true }).waitFor();
      await page.getByRole('button', { name: '保存草稿' }).waitFor();
      if (t.calendar) assert.equal(await page.locator('.calendar-tabs button').count(), 4);
    }
    await page.goto(app.href);
  }
  for (const url of series) {
    await page.goto(url);
    const [, y, m] = url.match(/\/(\d{4})\/(\d+)$/);
    for (let i = 0; i < 12; i++) {
      if (i) await page.getByRole('button', { name: '下个月' }).click();
      const dt = new Date(+y, +m + i, 0);
      await page
        .getByText(dt.getFullYear() + ' 年 ' + (dt.getMonth() + 1) + ' 月', { exact: true })
        .waitFor();
      assert.equal(await page.locator('#canvas [data-date]').count(), dt.getDate());
      assert.equal(await page.locator('.calendar-tabs button').count(), 4);
      await page.getByRole('button', { name: '保存草稿' }).waitFor();
    }
  }
  assert.deepEqual(errors, []);
} finally {
  await browser.close();
}

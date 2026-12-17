import { existsSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { paymentChannels } from '../packages/server/payments.mjs';
import { starters, layoutFits, pad } from '../packages/core/series.mjs';
import { annuals } from '../packages/core/annual.mjs';
const env = process.env;
const issues = [];
function block(reason) {
  issues.push(reason);
  console.log('×', reason);
}
const mode = env.PAYMENT_MODE || 'off';
if (!env.PUBLIC_ORIGIN?.startsWith('https://')) block('尚未配置公开 HTTPS 域名');
if (mode !== 'live') block('正式支付未开启');
let channels = {};
try {
  channels = paymentChannels(env, env.PUBLIC_ORIGIN);
} catch {
  block('支付环境、密钥文件或回调域名配置无效');
}
const provider = env.PAYMENT_PROVIDER || 'stripe';
if (!Object.hasOwn(channels, provider)) block('目标支付渠道尚未启用');
const checkProvider = ['stripe', 'paypal'].find(name => process.argv.includes('--' + name));
if (checkProvider) {
  if (checkProvider !== provider) block('验收渠道与实际配置不同');
  if (!issues.length) console.log(checkProvider, '正式配置格式有效。仍需在控制台核对账户、币种、签名和通知送达情况。');
  process.exit(issues.length ? 1 : 0);
}
const file =
  env.CALENDAR_DATA_DIR &&
  join(env.CALENDAR_DATA_DIR, mode === 'sandbox' ? 'sandbox.sqlite' : 'calendar.sqlite');
let list = starters;
if (!file || !existsSync(file)) block('未找到持久化数据库，以下展示项目预留月份');
else {
  const db = new DatabaseSync(file, { readOnly: true });
  if (!db.prepare('SELECT 1 FROM users WHERE admin=1').get()) block('缺少管理员');
  list = db
    .prepare('SELECT * FROM calendar_collections')
    .all()
    .map((c) => ({
      ...c,
      slots: db.prepare('SELECT * FROM calendar_templates WHERE collection=? ORDER BY month').all(c.id),
    }));
  if (!db.prepare("SELECT 1 FROM calendar_products WHERE kind='bundle' AND active=1").get())
    block('未配置组合包');
  if (db.prepare('PRAGMA foreign_key_check').get()) block('数据关系异常');
  db.close();
}
for (const c of list) {
  // Built-in yearly art comes from the versioned catalog, not uploaded database assets.
  const annual = annuals.find(item => item.id === c.id);
  if (annual) {
    if (c.status === 'live' && (annual.status !== 'live' || c.slots.length !== 12 ||
      annual.slots.some((s, i) => s.id !== c.slots[i]?.id || !s.preview || !existsSync(new URL(s.preview)))))
      block(c.name + ' 的月份或插画不完整');
    continue;
  }
  const missing = c.slots.filter((s) => !(s.asset || s.preview));
  const approved = c.slots.filter((s) => s.approved && s.asset && layoutFits(c, s));
  console.log(
    c.name,
    '已审核',
    approved.length + '/12',
    '待补',
    missing.map((s) => pad(s.month)).join(' ') || '无',
  );
  if (
    c.status === 'live' &&
    (approved.length !== 12 || !c.cover || new Set(approved.map((s) => s.asset)).size !== 12)
  )
    block(c.name + ' 发布完整性不合格');
}
if (list.filter((c) => c.status === 'live').length < 3) block('正式发布系列不足 3 套');
if (!existsSync('assets/fonts/catalog.json')) block('未找到现有字体目录');
console.log('此检查仅核验本地配置与数据。上线前仍需完成真实渠道验收、授权审核与恢复演练。');
process.exitCode = issues.length ? 1 : 0;

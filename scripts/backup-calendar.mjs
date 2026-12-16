import { DatabaseSync } from 'node:sqlite';
import { join } from 'node:path';
import { existsSync } from 'node:fs';
import assert from 'node:assert/strict';
process.umask(0o077);
const dir = process.env.CALENDAR_DATA_DIR;
const target = process.argv[2];
assert.ok(dir && target && !existsSync(target), '请设置 CALENDAR_DATA_DIR 和新的私有备份文件路径');
const db = new DatabaseSync(
  join(dir, process.env.PAYMENT_MODE === 'sandbox' ? 'sandbox.sqlite' : 'calendar.sqlite'),
  { readOnly: true },
);
db.prepare('VACUUM INTO ?').run(target);
db.close();
const copy = new DatabaseSync(target, { readOnly: true });
assert.equal(copy.prepare('PRAGMA integrity_check').get().integrity_check, 'ok');
assert.ok(!copy.prepare('PRAGMA foreign_key_check').get());
copy.close();
console.log('备份已通过完整性与外键检查');

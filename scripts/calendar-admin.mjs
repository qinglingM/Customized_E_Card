import { database } from '../packages/server/database.mjs';
import { join } from 'node:path';
const [handle, action] = process.argv.slice(2);
if (!process.env.CALENDAR_DATA_DIR || !handle || !['grant', 'revoke'].includes(action))
  throw Error('请设置 CALENDAR_DATA_DIR，参数为已核对的用户名及 grant 或 revoke');
const { db, run, transaction } = database(
  join(
    process.env.CALENDAR_DATA_DIR,
    process.env.PAYMENT_MODE === 'sandbox' ? 'sandbox.sqlite' : 'calendar.sqlite',
  ),
);
transaction(() => {
  if (!run('UPDATE users SET admin=? WHERE handle=?', Number(action === 'grant'), handle).changes)
    throw Error('账号不存在');
  run('DELETE FROM sessions WHERE user IN (SELECT id FROM users WHERE handle=?)', handle);
});
db.close();
console.log('权限已更新，请重新登录');

import { scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';
import { check, key, digest, string } from './database.mjs';
const derive = promisify(scrypt);
const ttl = 14 * 86400;
export function accounts({ one, run }, secure) {
  const name = secure ? '__Host-cal' : 'cal';
  const token = (req) =>
    digest(
      (req.headers.cookie || '')
        .split(/;\s*/)
        .find((v) => v.startsWith(name + '='))
        ?.slice(name.length + 1) || '',
    );
  const cookie = (res, value) =>
    res.setHeader(
      'Set-Cookie',
      name +
        '=' +
        value +
        '; HttpOnly; Path=/; SameSite=Lax; Max-Age=' +
        (value ? ttl : 0) +
        (secure ? '; Secure' : ''),
    );
  function user(req) {
    return one(
      'SELECT u.id,u.handle,u.admin FROM users u JOIN sessions s ON u.id=s.user WHERE s.token=? AND s.expires>?',
      token(req),
      Date.now(),
    );
  }
  function logout(req, res) {
    run('DELETE FROM sessions WHERE token=? OR expires<=?', token(req), Date.now());
    cookie(res, '');
  }
  const limits = new Map();
  function limit(id, count, ms = 60000) {
    const t = Date.now();
    if (limits.size > 10000) for (const [k, v] of limits) if (v.until < t) limits.delete(k);
    let record = limits.get(id);
    if (!record || record.until < t) limits.set(id, (record = { until: t + ms, used: 0 }));
    check(++record.used <= count, '操作过于频繁，请稍后再试', 429);
  }
  let hashing = 0;
  async function login(req, res, input, register) {
    const handle = string(input.handle, 40).toLowerCase();
    check(/^[a-z0-9_-]{3,40}$/.test(handle), '用户名请用 3 至 40 位英文、数字、下划线或短横线');
    check(
      typeof input.password === 'string' && input.password.length >= 12 && input.password.length <= 128,
      '密码需 12 至 128 位',
    );
    limit('login:' + handle, 10, 300000);
    const row = one('SELECT id,hash FROM users WHERE handle=?', handle);
    const [salt, expected] = row?.hash.split(':') || [key(), ''];
    check(hashing < 4, '请稍后再试', 429);
    hashing++;
    let hash;
    try {
      hash = await derive(input.password, salt, 64, { N: 32768, r: 8, p: 3, maxmem: 67108864 });
    } finally {
      hashing--;
    }
    const id = row?.id || key();
    if (register) {
      check(
        !row &&
          run(
            'INSERT OR IGNORE INTO users(id,handle,hash,created) VALUES(?,?,?,?)',
            id,
            handle,
            salt + ':' + hash.toString('hex'),
            Date.now(),
          ).changes,
        '用户名不可用',
        409,
      );
    } else check(row && timingSafeEqual(hash, Buffer.from(expected, 'hex')), '用户名或密码不正确', 401);
    logout(req, res);
    const value = key() + key();
    run('INSERT INTO sessions VALUES(?,?,?)', digest(value), id, Date.now() + ttl * 1000);
    cookie(res, value);
  }
  return { user, logout, login, limit };
}

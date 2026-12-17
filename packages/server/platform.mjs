import { database, check, key, string, integer } from './database.mjs';
import { presets, layoutFits } from '../core/series.mjs';
import { validCalendarDate, calendarHighlights } from '../core/calendar.mjs';
import { isPhotoData } from '../core/studio.mjs';
import { orders } from './orders.mjs';
import { accounts } from './accounts.mjs';
import { paymentChannels } from './payments.mjs';
import { priceCatalog } from '../core/pricing.mjs';
import { selection } from '../core/annual.mjs';
import { mkdirSync } from 'node:fs';
import { join } from 'node:path';

async function body(req, max) {
  let size = 0;
  const parts = [];
  for await (const part of req.iterator({ destroyOnReturn: false })) {
    size += part.length;
    if (size > max) {
      req.resume();
      check(false, '文件过大', 413);
    }
    parts.push(part);
  }
  return Buffer.concat(parts).toString('utf8');
}
function image(value) {
  check(
    typeof value === 'string' && /^data:image\/(png|jpeg|webp);base64,[a-z0-9+/]+=*$/i.test(value),
    '图片格式不支持',
  );
  return Buffer.from(value.split(',')[1], 'base64');
}
function dates(input) {
  return [integer(input.year, 1900, 2100), integer(input.month, 1, 12)];
}
function saveEvent({ run }, uid, b) {
  check(validCalendarDate(b.date) && /^#[a-f0-9]{6}$/i.test(b.color));
  const time = (v) => v === '' || (typeof v === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(v));
  check(
    time(b.start) && time(b.end) && (!b.end || (b.start && b.end > b.start)),
    '结束时间应晚于开始时间',
  );
  const values = [
    b.date,
    string(b.title, 100),
    string(b.description, 2000, false),
    b.start,
    b.end,
    b.color,
  ];
  if (b.id)
    check(
      run(
        'UPDATE calendar_events SET date=?,title=?,description=?,start=?,end=?,color=? WHERE id=? AND user=?',
        ...values,
        b.id,
        uid,
      ).changes,
      '事件不存在',
      404,
    );
  else run('INSERT INTO calendar_events VALUES(?,?,?,?,?,?,?,?)', key(), uid, ...values);
}
function admin(store, order, b, user) {
  const { run, one, transaction } = store;
  const c = one('SELECT * FROM calendar_collections WHERE id=?', b.id || '');
  if(c?.id.startsWith('year-')) check(b.action==='price' || b.action==='overview','内置系列使用原始模板排版');
  switch (b.action) {
    case 'overview':
      return { orders: order.list(user.id, true), products: store.catalog(user).products };
    case 'create':
      return transaction(() => store.create({ ...b, id: key() }));
    case 'bundle':
      return transaction(() => store.bundle(b.collections, b.name, b.price));
    case 'status':
      return transaction(() => store.publish(b.id, b.status));
    case 'price':
      check(
        run(
          'UPDATE calendar_products SET price=?,active=? WHERE id=?',
          integer(b.price, 1, 99999999),
          Number(b.active === true),
          b.id,
        ).changes,
      );
      return;
  }
  check(c && c.status !== 'live', '请先下架再编辑', 409);
  // Existing customers keep the reviewed artwork even while the series is offline.
  if (b.action === 'slot')
    check(
      !one(
        'SELECT 1 FROM calendar_order_items WHERE slot IN (SELECT id FROM calendar_templates WHERE collection=? AND month=?)',
        b.id,
        b.month,
      ),
      '已有订单引用此月。请新建系列版本，保留旧版供已购用户使用。',
      409,
    );
  if (b.action === 'edit') {
    return (async () => {
      const cover = b.image ? await store.asset(image(b.image)) : c.cover;
      transaction(() => {
        check(
          run(
            "UPDATE calendar_collections SET name=?,style=?,description=?,cover=? WHERE id=? AND status!='live'",
            string(b.name),
            string(b.style),
            string(b.description, 400),
            cover,
            b.id,
          ).changes,
        );
        for (const p of store.all(
          'SELECT id,kind FROM calendar_products WHERE id=? OR id IN (SELECT id FROM calendar_templates WHERE collection=?)',
          b.id,
          b.id,
        )) {
          run(
            'UPDATE calendar_products SET name=? WHERE id=?',
            b.name + ' · ' + (p.kind === 'series' ? '完整系列' : Number(p.id.slice(-2)) + ' 月'),
            p.id,
          );
        }
      });
    })();
  }
  check(b.action === 'slot' && presets.includes(b.preset));
  const slot = one(
    'SELECT * FROM calendar_templates WHERE collection=? AND month=?',
    b.id,
    integer(b.month, 1, 12),
  );
  const opts = {
    preset: b.preset,
    dx: integer(b.dx, -22, 22),
    dy: integer(b.dy, -22, 22),
    hy: integer(b.hy, -22, 22),
  };
  return (async () => {
    const asset = b.image ? await store.asset(image(b.image)) : slot.asset;
    if (b.approved) check(asset && layoutFits(c, opts), '请补充插画，或调整标题和六行日期的位置');
    check(
      run(
        "UPDATE calendar_templates SET name=?,asset=?,preset=?,dx=?,dy=?,hy=?,approved=? WHERE id=? AND EXISTS(SELECT 1 FROM calendar_collections WHERE id=? AND status!='live')",
        string(b.name),
        asset,
        b.preset,
        opts.dx,
        opts.dy,
        opts.hy,
        Number(b.approved === true),
        slot.id,
        c.id,
      ).changes,
    );
  })();
}

export function platform({ env = process.env, path, channels, origin, styleEnabled = false } = {}) {
  const mode = env.PAYMENT_MODE || 'off';
  if (!path) {
    const dir = env.CALENDAR_DATA_DIR;
    check(dir || !origin, '对外服务需要独立的 CALENDAR_DATA_DIR');
    if (dir) mkdirSync(dir, { recursive: true, mode: 0o700 });
    path = dir ? join(dir, mode === 'sandbox' ? 'sandbox.sqlite' : 'calendar.sqlite') : ':memory:';
  }
  const store = database(path);
  const ready = store.seed();
  const { one, run, all } = store;
  const auth = accounts(store, Boolean(origin));
  const providers = channels ?? paymentChannels(env, origin);
  const currency = env.PAYMENT_PROVIDER === 'paypal' || providers.paypal ? 'USD' : 'CNY';
  const catalog = u => priceCatalog(store.catalog(u), currency);
  const order = orders(store, providers, currency);
  const canUse = (u, slot) => check(store.owned(u.id).includes(slot), '该月份尚未解锁', 403);
  function studio(u, b) {
    const [year, month] = dates(b);
    const selected = one(
      'SELECT * FROM calendar_templates WHERE collection=? AND month=?',
      b.collection || '',
      month,
    );
    if (b.collection)
      check(
        selected &&
          store.owned(u.id).some(slot=>slot.startsWith(b.collection+'-')),
        '系列尚未解锁',
        403,
      );
    const available = selected && store.owned(u.id).includes(selected.id);
    const events = all(
      'SELECT * FROM calendar_events WHERE user=? AND substr(date,1,7)=? ORDER BY date,start',
      u.id,
      year + '-' + String(month).padStart(2, '0'),
    );
    const setting = available
      ? one(
          'SELECT data,version FROM user_calendar_month_settings WHERE user=? AND slot=? AND year=?',
          u.id,
          selected.id,
          year,
        )
      : null;
    if (b.remember)
      run(
        'INSERT OR REPLACE INTO user_calendars VALUES(?,?,?,?,?)',
        u.id,
        b.collection || null,
        year,
        month,
        integer(b.weekStart, 0, 1),
      );
    return {
      events,
      slot: available ? selected.id : null,
      data: setting ? JSON.parse(setting.data) : {},
      version: setting?.version || 0,
    };
  }
  async function action(req, res, path, b, u) {
    if (path === 'state')
      return {
        ...catalog(u),
        user: u || null,
        channels: Object.keys(providers),
        sandbox: mode === 'sandbox',
        temporary: !env.CALENDAR_DATA_DIR,
        styleEnabled,
        savedMonths:u ? all('SELECT slot,year FROM user_calendar_month_settings WHERE user=?',u.id) : [],
        settings: u ? one('SELECT * FROM user_calendars WHERE user=?', u.id) : null,
      };
    if (['login', 'register'].includes(path)) {
      auth.limit('auth:' + req.socket.remoteAddress, 50, 600000);
      return auth.login(req, res, b, path === 'register');
    }
    if (path === 'logout') return auth.logout(req, res);
    check(u, '请先登录', 401);
    auth.limit(u.id, 180);
    switch (path) {
      case 'paypal-info': {
        check(providers.paypal?.publicOptions, 'PayPal 尚未开通', 503);
        const current = catalog(u);
        const product = current.products.find(p => p.available && p.id === b.product)
          || selection(current, b.product);
        check(product && !product.slots.some(s => current.rights.includes(s)),
          '商品或已购月份发生变化，请返回商城重新选择', 409);
        return { actor: u.id, product: product.id, name: product.name, amount: product.price,
          slots: product.slots.length, currency, sandbox: mode === 'sandbox',
          ...providers.paypal.publicOptions };
      }
      case 'paypal-capture':
        auth.limit('capture:' + u.id, 15);
        return order.capture(u, { id: string(b.id), checkout: string(b.checkout) });
      case 'orders':
        return { orders: order.list(u.id) };
      case 'refresh':
        auth.limit('query' + u.id, 20);
        return order.refresh(u, string(b.id));
      case 'cancel-order':
        return order.cancel(u, string(b.id));
      case 'checkout':
        auth.limit('buy' + u.id, 10);
        return order.start(u, b);
      case 'month':
        return studio(u, b);
      case 'save': {
        const year = integer(b.year, 1900, 2100);
        canUse(u, b.slot);
        check(b.data && typeof b.data === 'object' && !Array.isArray(b.data));
        for (const k of ['photo', 'styledPhoto']) check(!b.data[k] || isPhotoData(b.data[k]));
        const data = JSON.stringify({ ...b.data, highlights: calendarHighlights(b.data.highlights) });
        check(data.length <= 3500000, '照片过大，请压缩后再保存');
        const v = integer(b.version, 0, 2147483647);
        const result = v
          ? run(
              'UPDATE user_calendar_month_settings SET version=version+1,data=? WHERE user=? AND slot=? AND year=? AND version=?',
              data,
              u.id,
              b.slot,
              year,
              v,
            )
          : run(
              'INSERT OR IGNORE INTO user_calendar_month_settings VALUES(?,?,?,?,1)',
              u.id,
              b.slot,
              year,
              data,
            );
        check(result.changes, '其他窗口已更新此月，请刷新后再编辑', 409);
        return { version: v + 1 };
      }
      case 'event':
        return saveEvent(store, u.id, b);
      case 'delete-event':
        check(
          run('DELETE FROM calendar_events WHERE id=? AND user=?', string(b.id), u.id).changes,
          '事件不存在',
          404,
        );
        return;
      case 'export': {
        const [year, month] = dates(b);
        const slots = all(
          'SELECT id,month FROM calendar_templates WHERE collection=? ORDER BY month',
          string(b.collection),
        ).filter((s) => b.annual || s.month === month);
        check(slots.length === (b.annual ? 12 : 1));
        for (const s of slots) canUse(u, s.id);
        return { slots: slots.map((s) => s.id) };
      }
      case 'admin':
        check(u.admin, '无管理权限', 403);
        return admin(store, order, b, u);
      default:
        check(false, '接口不存在', 404);
    }
  }
  async function handle(req, res, url, base) {
    const path = url.pathname.slice('/api/calendar/'.length);
    const post = req.method === 'POST';
    const reply = (v, status = 200, type = 'application/json') => {
      res.writeHead(status, { 'Content-Type': type, 'Cache-Control': 'private, no-store' });
      res.end(type === 'application/json' ? JSON.stringify(v ?? { ok: true }) : v);
    };
    try {
      await ready;
      if (post && path.startsWith('hook/')) {
        const provider = path.slice(5);
        await order.hook(provider, await body(req, 512000), req.headers);
        return provider === 'alipay' ? reply('success', 200, 'text/plain') : reply('', 204, 'text/plain');
      }
      const u = auth.user(req);
      if (!post && req.method === 'GET' && /^(preview|art)\/[a-z0-9-]+$/.test(path)) {
        const [kind, id] = path.split('/');
        if (kind === 'art') {
          check(u, '请登录', 401);
          canUse(u, id);
        } else
          check(
            u?.admin ||
              one(
                "SELECT 1 FROM calendar_collections c LEFT JOIN calendar_templates t ON c.id=t.collection WHERE (c.status IN ('live','preview') AND (c.cover=? OR t.asset=? AND (c.status='live' OR t.approved=1))) OR (t.asset=? AND EXISTS(SELECT 1 FROM calendar_entitlements WHERE slot=t.id AND user=? AND revoked IS NULL))",
                id,
                id,
                id,
                u?.id || '',
              ),
            '未开放预览',
            403,
          );
        const file =
          kind === 'art'
            ? one(
                'SELECT original AS bytes FROM calendar_assets JOIN calendar_templates ON asset=calendar_assets.id WHERE calendar_templates.id=?',
                id,
              )
            : one('SELECT preview AS bytes FROM calendar_assets WHERE id=?', id);
        check(file, '插画不存在', 404);
        return reply(file.bytes, 200, 'image/webp');
      }
      check(post || (req.method === 'GET' && path === 'state'), '请求方式有误', 405);
      let input = {};
      if (post) {
        if (path === 'admin') check(u?.admin, '请先登录管理员账号', u ? 403 : 401);
        check(
          req.headers.origin === base &&
            req.headers['content-type']?.split(';')[0] === 'application/json',
          '请求来源有误',
          403,
        );
        input = JSON.parse(
          await body(
            req,
            path === 'admin' && u?.admin ? 13000000 : path === 'save' && u ? 4000000 : 30000,
          ),
        );
        check(input && typeof input === 'object' && !Array.isArray(input));
      }
      if (input.actor) check(input.actor === u?.id, '登录账号已变更，请刷新页面', 409);
      reply(await action(req, res, path, input, u));
    } catch (error) {
      const code = error.status || (error instanceof SyntaxError ? 400 : 500);
      if (code >= 500) console.error('Calendar request failed', path, error.code || error.name);
      reply({ error: error.status ? error.message : '请求处理失败，请重试' }, code);
    }
  }
  return { store, handle, ready, auth };
}

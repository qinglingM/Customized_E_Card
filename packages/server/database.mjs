import {annuals,extendRights} from '../core/annual.mjs';
import { DatabaseSync } from 'node:sqlite';
import { readFileSync } from 'node:fs';
import { randomBytes, createHash } from 'node:crypto';
import { months, slotId, starters, layoutFits, presets } from '../core/series.mjs';
import { singleProducts, singlePrice } from '../core/catalog.mjs';
import sharp from 'sharp';

export const key = () => randomBytes(16).toString('hex');
export const digest = (value) => createHash('sha256').update(value).digest('hex');
export function check(condition, message = '请求参数有误', status = 400) {
  if (!condition) throw Object.assign(new Error(message), { status });
}
export function string(s, max = 64, required = true) {
  check(typeof s === 'string' && s.trim().length <= max && (!required || s.trim().length));
  return s.trim();
}
export function integer(n, min, max) {
  check(Number.isSafeInteger(n) && n >= min && n <= max);
  return n;
}

export function database(path) {
  const db = new DatabaseSync(path);
  db.exec(readFileSync(new URL('calendar.sql', import.meta.url), 'utf8'));
  const one = (sql, ...args) => db.prepare(sql).get(...args);
  const all = (sql, ...args) => db.prepare(sql).all(...args);
  const run = (sql, ...args) => db.prepare(sql).run(...args);
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE');
    try {
      const result = fn();
      db.exec('COMMIT');
      return result;
    } catch (error) {
      db.exec('ROLLBACK');
      throw error;
    }
  }
  function product(id, name, kind, price, slots) {
    run(
      'INSERT INTO calendar_products(id,name,kind,price) VALUES(?,?,?,?)',
      id,
      name,
      kind,
      integer(price, 1, 99999999),
    );
    for (const slot of slots) run('INSERT INTO calendar_product_items VALUES(?,?)', id, slot);
  }
  function create({ id, name, style, description, preset }, status = 'draft') {
    check(presets.includes(preset) || annuals.some(c=>c.id===id && c.preset===preset));
    run(
      'INSERT INTO calendar_collections(id,name,style,description,preset,status,created) VALUES(?,?,?,?,?,?,?)',
      id,
      string(name),
      string(style),
      string(description, 400),
      preset,
      status,
      Date.now(),
    );
    const ids = months.map((n) => slotId(id, n));
    for (const n of months) {
      const slot = ids[n - 1];
      run(
        'INSERT INTO calendar_templates(id,collection,month,name,preset) VALUES(?,?,?,?,?)',
        slot,
        id,
        n,
        n + ' 月',
        preset,
      );
      product(slot, name + ' · ' + n + ' 月', 'month', singlePrice, [slot]);
    }
    product(id, name + ' · 完整系列', 'series', 6990, ids);
  }
  function bundle(ids, name, price) {
    check(Array.isArray(ids) && ids.length >= 2 && ids.length <= 20 && new Set(ids).size === ids.length);
    check(
      ids.every(
        (id) => typeof id === 'string' && one('SELECT 1 FROM calendar_collections WHERE id=?', id),
      ),
    );
    product(
      key(),
      string(name),
      'bundle',
      price,
      ids.flatMap((id) => months.map((n) => slotId(id, n))),
    );
  }
  async function asset(bytes, builtin = false) {
    const raw = sharp(bytes, { limitInputPixels: 30000000, density: builtin ? 216 : 72 });
    const meta = await raw.metadata();
    check(
      (builtin || ['jpeg', 'png', 'webp'].includes(meta.format)) &&
        (meta.pages ?? 1) === 1 &&
        Math.max(meta.width, meta.height) >= 480,
      '请上传长边至少 480px 的单张 PNG、JPG 或 WebP',
    );
    const original = await raw
      .rotate()
      .resize({ width: 3200, height: 3200, fit: 'inside', withoutEnlargement: true })
      .webp({ quality: 95 })
      .toBuffer();
    const id = digest(original);
    const preview = await sharp(original)
      .resize({ width: 380, height: 460, fit: 'inside' })
      .webp({ quality: 76 })
      .toBuffer();
    run('INSERT OR IGNORE INTO calendar_assets VALUES(?,?,?)', id, original, preview);
    return id;
  }
  // A standalone calendar is one template, independent of the 12 monthly slots.
  // Keep the existing DB product type for compatibility with installed stores.
  const singleIds = new Set(singleProducts.map((p) => p.id));
  async function seed() {
    await seedOriginal();
    transaction(()=>{
      for (const c of annuals) {
        if (one('SELECT 1 FROM calendar_collections WHERE id=?',c.id)) {
          if (c.status === 'retired')
            run("UPDATE calendar_collections SET status='retired' WHERE id=? AND status!='retired'", c.id);
          continue;
        }
        create(c,c.status);
        run('UPDATE calendar_collections SET created=0 WHERE id=?',c.id);
      }
    });
  }
  async function seedOriginal() {
    transaction(() => {
      for (const p of singleProducts)
        run("INSERT OR IGNORE INTO calendar_products(id,name,kind,price) VALUES(?,?,'month',?)",
          p.id, p.name, p.price);
    });
    if (one('SELECT 1 FROM calendar_collections LIMIT 1')) return;
    const files = [];
    for (const c of starters) files.push(await asset(readFileSync(new URL(c.cover)), true));
    transaction(() => {
      if (one('SELECT 1 FROM calendar_collections LIMIT 1')) return;
      starters.forEach((c, i) => {
        create(c, 'preview');
        const s = c.slots.find((s) => s.preview);
        run('UPDATE calendar_templates SET name=?,asset=? WHERE id=?', s.name, files[i], s.id);
        run('UPDATE calendar_collections SET cover=? WHERE id=?', files[i], c.id);
      });
      bundle(
        starters.map((c) => c.id),
        '四季花笺、沿海慢行与果实年鉴',
        19900,
      );
    });
  }
  function owned(user) {
    return extendRights(all(
      `SELECT slot FROM calendar_entitlements WHERE user=? AND revoked IS NULL
       UNION SELECT product AS slot FROM calendar_orders
       WHERE user=? AND status IN ('paid','partial') AND product LIKE 'calendar-%'`,
      user,
      user,
    ).map((x) => x.slot));
  }
  function catalog(user) {
    const rights = user ? owned(user.id) : [];
    const allSeries = all('SELECT * FROM calendar_collections ORDER BY created DESC');
    const live = new Set();
    const monthly = new Set();
    const purchases = new Map(
      user
        ? all(
            'SELECT slot,MIN(granted) AS since FROM calendar_entitlements WHERE user=? AND revoked IS NULL GROUP BY slot',
            user.id,
          ).map((r) => [r.slot, r.since])
        : [],
    );

    const preview = (id) => (id ? '/api/calendar/preview/' + id : null);
    const collections = allSeries
      .filter(
        (c) =>
          user?.admin ||
          ['live', 'preview'].includes(c.status) ||
          rights.some((r) => r.startsWith(c.id + '-')),
      )
      .map((c) => {
        const annual = annuals.find(x=>x.id===c.id);
        if (annual) {
          if(c.status==='live') for(const s of annual.slots) live.add(s.id);
          return {...c,source:annual.source,description:annual.description,slots:annual.slots.map(s=>({...s,preview:null,since:purchases.get(s.id)}))};
        }
        const slots = all('SELECT * FROM calendar_templates WHERE collection=? ORDER BY month', c.id).map(
          (s) => {
            if (c.status === 'live') live.add(s.id);
            const builtIn = s.asset && s.asset === c.cover &&
              starters.find((x) => x.id === c.id)?.slots[s.month - 1].preview;
            const released = c.status === 'preview' && s.asset && (s.approved || builtIn);
            if (released && layoutFits(c, s)) monthly.add(s.id);
            const show =
              user?.admin ||
              c.status === 'live' ||
              rights.includes(s.id) ||
              released;
            return {
              ...s,
              since: purchases.get(s.id),
              asset: user?.admin ? s.asset : undefined,
              preview: show ? preview(s.asset) : null,
            };
          },
        );
        return { ...c, cover: preview(c.cover), slots };
      });
    const items = new Map();
    for (const row of all('SELECT product,slot FROM calendar_product_items ORDER BY slot')) {
      if (!items.has(row.product)) items.set(row.product, []);
      items.get(row.product).push(row.slot);
    }
    const products = all("SELECT * FROM calendar_products WHERE id NOT LIKE 'pick-%'")
      .map((p) => {
        if (singleIds.has(p.id))
          return { ...p, kind: 'single', slots: [p.id], available:false };
        const slots = items.get(p.id) || [];
        return {
          ...p,
          slots,
          available: Boolean(p.active) && slots.length > 0 &&
            slots.every((s) => live.has(s) || (p.kind === 'month' && monthly.has(s))),
        };
      })
      .filter((p) => user?.admin || p.available);
    return { collections, products, rights };
  }
  function publish(id, status) {
    const c = one('SELECT * FROM calendar_collections WHERE id=?', id);
    check(c && ['live', 'retired', 'preview', 'draft'].includes(status));
    if (status === 'live') {
      const slots = all('SELECT * FROM calendar_templates WHERE collection=?', id);
      check(
        c.cover && slots.length === 12 && slots.every((s) => s.approved && s.asset && layoutFits(c, s)),
        '请补齐封面与 12 份通过审核的月份插画和布局',
      );
      check(new Set(slots.map((s) => s.asset)).size === 12, '请为每个月提供独立的插画');
      for (const pid of [id, ...slots.map((s) => s.id)]) {
        const scope = all(
          'SELECT slot FROM calendar_product_items JOIN calendar_products ON product=id WHERE product=? AND active=1 AND price>0',
          pid,
        );
        check(
          scope.length === (pid === id ? 12 : 1) &&
            scope.every((x) => (pid === id ? slots.some((s) => s.id === x.slot) : x.slot === pid)),
          '请检查单月和系列商品的价格、状态与授权范围',
        );
      }
    }
    run('UPDATE calendar_collections SET status=? WHERE id=?', status, id);
  }
  return { db, one, all, run, transaction, create, bundle, asset, seed, owned, catalog, publish };
}

import {selection} from '../core/annual.mjs';
import { priceCatalog } from '../core/pricing.mjs';
import { key, check, integer, digest } from './database.mjs';

export function orders(store, channels, currency = 'CNY') {
  const { one, all, run, transaction } = store;
  const find = (id) => one('SELECT * FROM calendar_orders WHERE id=?', id);
  const list = (user, admin = false) =>
    all(
      'SELECT o.id,o.product,o.name,o.amount,o.currency,o.provider,o.status,o.created,o.paid,o.refunded,u.handle FROM calendar_orders o JOIN users u ON u.id=o.user ' +
        (admin ? '' : 'WHERE o.user=? ') +
        'ORDER BY o.created DESC',
      ...(admin ? [] : [user]),
    ).map((o) => ({
      ...o,
      slots: all('SELECT slot FROM calendar_order_items WHERE orders=?', o.id).map((s) => s.slot),
    }));
  const busy = new Set();
  const captures = new Map();
  const checkoutInfo = (o) => ({ id: o.id, link: o.link, checkout: o.checkout });
  const expired = (o) => Date.now() - o.created >= 3600000;
  // A process can stop between inserting the order and saving its checkout.
  // A link can only reach the browser after it has been saved successfully.
  const closeUnsent = (id) => run(
    `UPDATE calendar_orders SET status='closed' WHERE id=? AND status='pending'
      AND link IS NULL AND checkout IS NULL AND payment IS NULL`,
    id,
  );
  async function resume(user, o) {
    check(Object.hasOwn(channels, o.provider), '该渠道暂停使用', 503);
    if (!expired(o)) return checkoutInfo(o);
    check(['stripe', 'paypal'].includes(o.provider), '收银台已过期，请在订单页核对交易', 409);
    // A local timeout alone cannot prove that the buyer did not pay.
    if (o.link || o.checkout) await refresh(user, o.id);
    else if (!busy.has(o.id)) closeUnsent(o.id);
    const latest = find(o.id);
    const status = latest.status;
    // PayPal's approval window can outlast the Stripe session lifetime.
    if (o.provider === 'paypal' && status === 'pending' && latest.link) return checkoutInfo(latest);
    const message = status === 'closed' ? '收银台已关闭，请重新下单' :
      status === 'pending' ? '交易仍在确认中，请稍后在订单页核对' : '订单状态已更新，请在订单页查看';
    check(false, message, 409);
  }
  async function start(user, input) {
    check(user?.id, '请先登录', 401);
    check(input.currency === currency || (currency === 'CNY' && input.currency === undefined),
      '结算币种已变化，请重新查看', 409);
    if (input.order) {
      const previous = find(input.order);
      check(previous && previous.user === user.id && previous.status === 'pending', '订单不可支付', 409);
      check(previous.currency === currency, '原订单币种不同，请在商城重新下单', 409);
      if (previous.link) return resume(user, previous);
      input = {
        ...input,
        provider: previous.provider === 'deferred' ? (input.provider || 'deferred') : previous.provider,
        product: previous.product,
        amount: previous.amount,
        confirmOverlap: true,
      };
    }
    const { provider, product, mobile } = input;
    const deferred = provider === 'deferred' && !Object.keys(channels).length;
    check(deferred || (typeof provider === 'string' && Object.hasOwn(channels, provider)),
      '请选择可用的支付方式', 409);
    const catalog=priceCatalog(store.catalog(user), currency);
    const custom=selection(catalog,product);
    const p = custom || catalog.products.find((p) => p.id === product && p.available);
    if (p?.kind==='series' && p.id.startsWith('year-'))
      check(!p.slots.some(id=>catalog.rights.includes(id)), '请按剩余月份补齐全年',409);
    check(p && p.price === input.amount, '商品或价格已变化，请重新查看', 409);
    const o = transaction(() => {
      const rights = store.owned(user.id);
      check(!p.slots.every((s) => rights.includes(s)), '已拥有全部内容', 409);
      if (p.slots.some((s) => rights.includes(s)))
        check(input.confirmOverlap === true, '部分月份已拥有，请确认全额购买', 409);
      if (custom && !one('SELECT id FROM calendar_products WHERE id=?',product)) {
        run("INSERT INTO calendar_products(id,name,kind,price,active) VALUES(?,?,'bundle',?,0)",product,p.name,p.price);
        for(const slot of p.slots) run('INSERT INTO calendar_product_items VALUES(?,?)',product,slot);
      }
      const pending = all(
        `SELECT o.* FROM calendar_orders o WHERE o.user=? AND o.status='pending'
          AND (o.currency=? OR o.provider!='deferred')
          AND (o.product=? OR EXISTS (
            SELECT 1 FROM calendar_order_items i JOIN calendar_product_items p ON p.slot=i.slot
            WHERE i.orders=o.id AND p.product=?
          ))`,
        user.id,
        currency,
        product,
        product,
      );
      if (pending.length) {
        const existing = pending[0];
        if (existing.product === product && existing.provider === 'deferred' &&
            existing.amount === p.price && !deferred) {
          run('UPDATE calendar_orders SET provider=?,created=? WHERE id=?', provider, Date.now(), existing.id);
          return find(existing.id);
        }
        check(
          existing.product === product && existing.provider === provider &&
            existing.currency === currency && existing.amount === p.price,
          '有重叠的待支付订单，请先到订单页核对',
          409,
        );
        return existing;
      }
      const id = key();
      run(
        'INSERT INTO calendar_orders(id,user,product,name,amount,currency,provider,created,status) VALUES(?,?,?,?,?,?,?,?,?)',
        id,
        user.id,
        p.id,
        p.name,
        p.price,
        currency,
        provider,
        Date.now(),
        'pending',
      );
      run(
        'INSERT INTO calendar_order_items SELECT ?,slot FROM calendar_product_items WHERE product=?',
        id,
        p.id,
      );
      return find(id);
    });
    if (deferred) return { id: o.id, pending: true };
    if (o.link || (['stripe', 'paypal'].includes(o.provider) && expired(o))) return resume(user, o);
    check(!busy.has(o.id), '订单生成中', 409);
    busy.add(o.id);
    try {
      const response = await channels[provider].start(o, Boolean(mobile), provider === 'paypal');
      if (provider === 'paypal') check(response.checkout && response.link, '收银台不可用', 502);
      check(
        run(
          "UPDATE calendar_orders SET checkout=?,link=? WHERE id=? AND status='pending'",
          response.checkout || null,
          response.link,
          o.id,
        ).changes,
        '订单已更新',
        409,
      );
      return checkoutInfo({ ...o, link: response.link, checkout: response.checkout || null });
    } catch (error) {
      closeUnsent(o.id);
      throw error;
    } finally {
      busy.delete(o.id);
    }
  }
  function settle(provider, result) {
    if (!result || result.status === 'pending') return;
    transaction(() => {
      const o = find(result.id);
      check(o && o.provider === provider, '订单不存在', 404);
      check(['closed', 'paid', 'partial', 'refunded'].includes(result.status), '交易状态无效', 409);
      check((result.checkout ?? null) === o.checkout, '收银台与订单不匹配', 409);
      check(!result.currency || result.currency === o.currency, '付款币种不匹配', 409);
      if (result.event) {
        const previous = one('SELECT orders FROM calendar_payment_events WHERE provider=? AND event=?',
          provider, result.event);
        if (previous) {
          check(previous.orders === o.id, '交易通知与订单不匹配', 409);
          return;
        }
        run('INSERT INTO calendar_payment_events VALUES(?,?,?,?)', provider, result.event, o.id, Date.now());
      }
      if (result.status === 'closed') {
        if (o.status === 'pending')
          run("UPDATE calendar_orders SET status='closed',link=NULL WHERE id=?", o.id);
        return;
      }
      check(
        result.amount === o.amount &&
          typeof result.payment === 'string' && result.payment.length > 0 &&
          (!o.payment || o.payment === result.payment) &&
          !one('SELECT 1 FROM calendar_orders WHERE provider=? AND payment=? AND id<>?',
            provider, result.payment, o.id),
        '交易不匹配',
        409,
      );
      const refund = integer(result.refund, 0, o.amount);
      const refunded = result.increment
        ? Math.min(o.amount, o.refunded + refund)
        : Math.max(refund, o.refunded);
      if (o.status === 'refunded') return;
      const status = refunded === o.amount ? 'refunded' : refunded ? 'partial' : 'paid';
      const t = Date.now();
      run(
        'UPDATE calendar_orders SET payment=?,checkout=coalesce(checkout,?),status=?,paid=coalesce(paid,?),refunded=?,link=NULL WHERE id=?',
        result.payment,
        result.checkout || null,
        status,
        t,
        refunded,
        o.id,
      );
      if (status === 'refunded') {
        run('UPDATE calendar_entitlements SET revoked=? WHERE orders=? AND revoked IS NULL', t, o.id);
      } else {
        run(
          'INSERT OR IGNORE INTO calendar_entitlements(user,orders,slot,granted) SELECT ?,orders,slot,? FROM calendar_order_items WHERE orders=?',
          o.user,
          t,
          o.id,
        );
      }
    });
  }
  function cancel(user, id) {
    check(run(`UPDATE calendar_orders SET status='closed'
      WHERE id=? AND user=? AND provider='deferred' AND status='pending'`, id, user.id).changes,
      '订单状态已变化', 409);
  }
  async function capture(user, { id, checkout }) {
    check(user?.id, '请先登录', 401);
    const o = typeof id === 'string' && find(id);
    check(o && o.user === user.id && o.provider === 'paypal', '订单不存在', 404);
    check(o.checkout && o.checkout === checkout, '收银台与订单不匹配', 409);
    return captureApproved(o);
  }
  // A verified approval webhook and the buyer's return can arrive together.
  // The adapter also checks approval and sends a stable PayPal request ID across restarts.
  async function captureApproved(o) {
    if (o.status !== 'pending') return { status: o.status };
    check(channels.paypal, '渠道尚未开通', 503);
    if (captures.has(o.id)) return captures.get(o.id);
    const work = (async () => {
      const result = await channels.paypal.capture(o);
      check(result.id === o.id && result.checkout === o.checkout, '收银台与订单不匹配', 409);
      settle('paypal', result);
      return { status: find(o.id).status };
    })();
    captures.set(o.id, work);
    try {
      return await work;
    } finally {
      captures.delete(o.id);
    }
  }
  async function refresh(user, id, expectedPayment) {
    const o = find(id);
    check(o && (user.admin || o.user === user.id), '订单不存在', 404);
    if (!['pending', 'paid', 'partial'].includes(o.status)) return;
    check(channels[o.provider], '渠道尚未开通', 503);
    const result = await channels[o.provider].query(o);
    check(result.id === id);
    if (expectedPayment && (o.provider !== 'paypal' || result.payment))
      check(result.payment === expectedPayment, '交易与订单不匹配', 409);
    check(!result.review, '渠道显示有退款，请核对退款成功通知', 409);
    settle(o.provider, { ...result, event: 'query-' + digest(JSON.stringify(result)) });
  }
  async function hook(provider, raw, headers) {
    check(Object.hasOwn(channels, provider), '渠道未开放', 404);
    const result = await channels[provider].notify(raw, headers);
    if (!result) return;
    if (provider === 'paypal') {
      // The PayPal Order ID is the checkout, not the internal order ID or the Capture ID.
      check(result.query && (result.checkout || result.payment), '通知缺少交易标识', 409);
      if (result.checkout) {
        const o = one("SELECT * FROM calendar_orders WHERE provider='paypal' AND checkout=?", result.checkout);
        if (!o) return;
        if (result.capture) return captureApproved(o);
        return refresh({ admin: true }, o.id, result.payment);
      }
      check(!result.capture, '付款批准通知缺少收银台编号', 409);
    }
    if (result?.query) {
      let id = provider === 'paypal' ? undefined : result.id;
      if (!id && result.payment) {
        id = one('SELECT id FROM calendar_orders WHERE provider=? AND payment=?', provider, result.payment)?.id;
        // A refund can arrive before the original payment event.
        if (!id) id = await channels[provider].findOrder?.(result.payment);
      }
      if (!id || find(id)?.provider !== provider) return;
      await refresh({ admin: true }, id, result.payment);
    } else settle(provider, result);
  }
  return { list, start, cancel, refresh, capture, hook };
}

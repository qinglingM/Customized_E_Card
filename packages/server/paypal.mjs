import { check, digest } from './database.mjs';

const apiPath = '/v2/checkout/orders';
const capturePath = '/v2/payments/captures/';
const isId = value => typeof value === 'string' && /^[A-Za-z0-9_-]{1,64}$/.test(value);
const match = ok => check(ok, 'PayPal 交易与订单不匹配', 409);
const available = ok => check(ok, 'PayPal 暂不可用，请稍后到订单页核对交易', 502);
const verified = ok => check(ok, 'PayPal 通知签名无效', 403);

function cents(money, currency) {
  match(money?.currency_code === currency && typeof money.value === 'string' &&
    /^\d{1,14}(?:\.\d{1,2})?$/.test(money.value));
  const [whole, fraction = ''] = money.value.split('.');
  const amount = Number(whole + fraction.padEnd(2, '0'));
  match(Number.isSafeInteger(amount) && amount > 0);
  return amount;
}

function verifyUnit(order, o, merchantId) {
  match(order?.id === o.checkout && order.intent === 'CAPTURE' && order.purchase_units?.length === 1);
  const unit = order.purchase_units[0];
  match(unit?.reference_id === o.id && unit.custom_id === o.id &&
    unit.payee?.merchant_id === merchantId && cents(unit.amount, o.currency) === o.amount);
  return unit;
}

function pending(o, status = 'pending') {
  return { id: o.id, checkout: o.checkout, status };
}

// Approval alone is not payment. Reconcile only this order's single, final capture.
function receipt(o, order, unit, merchantId) {
  const captures = unit.payments?.captures ?? [];
  if (!captures.length) return pending(o, order.status === 'VOIDED' ? 'closed' : 'pending');
  match(captures.length === 1);
  const capture = captures[0];
  match(isId(capture.id) && (!o.payment || o.payment === capture.id) &&
    (!capture.payee || capture.payee.merchant_id === merchantId) &&
    (!capture.custom_id || capture.custom_id === o.id) && capture.final_capture !== false &&
    cents(capture.amount, o.currency) === o.amount);
  if (['DECLINED', 'FAILED', 'DENIED'].includes(capture.status)) return pending(o, 'closed');
  if (order.status !== 'COMPLETED' ||
    !['COMPLETED', 'REFUNDED', 'PARTIALLY_REFUNDED'].includes(capture.status)) return pending(o);

  let refund = 0;
  const seen = new Set();
  for (const r of unit.payments.refunds ?? []) {
    if (r.status !== 'COMPLETED') continue;
    match(isId(r.id) && !seen.has(r.id));
    seen.add(r.id);
    refund += cents(r.amount, o.currency);
  }
  match(refund <= o.amount);
  if (capture.status === 'REFUNDED') refund = o.amount;
  // Never guess a partial refund amount while the order's refund collection is lagging.
  if (capture.status === 'PARTIALLY_REFUNDED') available(refund > 0);
  return { id: o.id, checkout: o.checkout, payment: capture.id, amount: o.amount, refund,
    status: refund === o.amount ? 'refunded' : refund ? 'partial' : 'paid' };
}

// Extract only the identifier. Never fetch an event-supplied URL.
function related(resource, kind) {
  const id = resource.supplementary_data?.related_ids?.[kind + '_id'];
  if (isId(id)) return id;
  const path = kind === 'order' ? apiPath + '/' : capturePath;
  for (const link of resource.links ?? []) {
    if (link.rel !== 'up') continue;
    const url = URL.parse(link.href);
    if (!url?.pathname.startsWith(path)) continue;
    const value = url.pathname.slice(path.length);
    if (isId(value)) return value;
  }
}

export function paypal({ origin, clientId, secret, webhookId, merchantId, live, fetcher = fetch }) {
  const base = live ? 'https://api-m.paypal.com' : 'https://api-m.sandbox.paypal.com';
  const approval = live ? 'https://www.paypal.com' : 'https://www.sandbox.paypal.com';
  check(typeof live === 'boolean' && origin?.startsWith('https://') && new URL(origin).origin === origin &&
    clientId && secret && webhookId && merchantId, 'PayPal 配置不完整');
  let token, expires = 0;
  async function send(path, options) {
    try {
      const response = await fetcher(base + path, {
        ...options, redirect: 'error', signal: AbortSignal.timeout(12000),
      });
      return { response, data: await response.json() };
    } catch {
      available(false);
    }
  }
  async function access() {
    if (token && expires > Date.now()) return token;
    const { response, data } = await send('/v1/oauth2/token', {
      method: 'POST',
      headers: {
        Authorization: 'Basic ' + Buffer.from(clientId + ':' + secret).toString('base64'),
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body: 'grant_type=client_credentials',
    });
    available(response.ok && typeof data?.access_token === 'string' && data.access_token);
    expires = Date.now() + Math.max(0, Number(data.expires_in || 0) - 60) * 1000;
    token = data.access_token;
    return token;
  }
  async function api(path, body, requestId) {
    const headers = { Authorization: 'Bearer ' + await access(), Accept: 'application/json' };
    if (requestId) {
      headers['PayPal-Request-Id'] = requestId;
      headers.Prefer = 'return=representation';
    }
    const options = { method: body === undefined ? 'GET' : 'POST', headers };
    if (body !== undefined) {
      headers['Content-Type'] = 'application/json';
      options.body = JSON.stringify(body);
    }
    const { response, data } = await send(path, options);
    if (response.status === 401) token = undefined;
    if (response.status === 422 && path.startsWith(apiPath + '/')) {
      if (data?.details?.some(d => d.issue === 'ORDER_EXPIRED')) return null;
      if (path.endsWith('/capture') && data?.details?.some(d => d.issue === 'ORDER_ALREADY_CAPTURED'))
        return api(path.slice(0, -'/capture'.length));
    }
    available(response.ok && data);
    return data;
  }
  function validate(o) {
    match(isId(o.id) && ['CNY', 'USD'].includes(o.currency) && Number.isSafeInteger(o.amount) && o.amount > 0);
  }
  async function inspect(o, capture) {
    validate(o);
    match(isId(o.checkout));
    const path = apiPath + '/' + o.checkout;
    let order = await api(path);
    if (!order) return pending(o, 'closed');
    let unit = verifyUnit(order, o, merchantId);
    if (capture && order.status === 'APPROVED' && !unit.payments?.captures?.length) {
      match(!o.payment && (!o.status || o.status === 'pending'));
      // Only a challenge result returned by PayPal itself can clear a 3DS challenge.
      const source = order.payment_source;
      const auth = source?.google_pay?.card?.authentication_result ?? source?.card?.authentication_result;
      check(!auth || auth.liability_shift === 'POSSIBLE', '银行卡认证未通过，请重新验证或改用其他支付方式', 409);
      order = await api(path + '/capture', {}, digest('capture:' + o.checkout).slice(0, 32));
      if (!order) return pending(o, 'closed');
      unit = verifyUnit(order, o, merchantId);
    }
    return receipt(o, order, unit, merchantId);
  }

  return {
    async start(o, _mobile, sdk = false) {
      validate(o);
      const context = {
        brand_name: 'Calendar Studio', shipping_preference: 'NO_SHIPPING', user_action: 'PAY_NOW',
        return_url: origin + '/apps/calendar/?return=paypal&order=' + encodeURIComponent(o.id),
        cancel_url: origin + '/apps/calendar/?return=cancel',
      };
      const order = await api(apiPath, {
        intent: 'CAPTURE',
        purchase_units: [{
          reference_id: o.id, custom_id: o.id, payee: { merchant_id: merchantId },
          description: Array.from(o.name || 'Calendar Studio').slice(0, 127).join(''),
          amount: { currency_code: o.currency, value: (o.amount / 100).toFixed(2) },
        }],
        // An SDK order must leave the funding source open for the buyer's eligible buttons.
        ...(sdk ? { application_context: context } :
          { payment_source: { paypal: { experience_context: context } } }),
      }, digest('create:' + o.id).slice(0, 32));
      match(isId(order.id) && ['CREATED', 'PAYER_ACTION_REQUIRED'].includes(order.status));
      if (order.purchase_units) verifyUnit(order, { ...o, checkout: order.id }, merchantId);
      const link = order.links?.find(l => ['payer-action', 'approve'].includes(l.rel) && l.method === 'GET');
      const url = URL.parse(link?.href);
      match(url?.origin === approval && !url.username && !url.password &&
        url.pathname === '/checkoutnow' && url.searchParams.getAll('token').length === 1 &&
        url.searchParams.get('token') === order.id);
      return { checkout: order.id, link: url.href };
    },
    query: o => inspect(o, false),
    capture: o => inspect(o, true),
    async findOrder(payment) {
      match(isId(payment));
      const capture = await api(capturePath + payment);
      match(capture.id === payment && (!capture.payee || capture.payee.merchant_id === merchantId));
      if (isId(capture.custom_id)) return capture.custom_id;
      const checkout = related(capture, 'order');
      if (!checkout) return null;
      const order = await api(apiPath + '/' + checkout);
      const unit = order?.purchase_units?.[0];
      return order?.id === checkout && unit?.payee?.merchant_id === merchantId &&
        unit.payments?.captures?.some(c => c.id === payment) ? unit.custom_id : null;
    },
    async notify(raw, headers) {
      const proof = { webhook_id: webhookId };
      for (const name of ['auth_algo', 'cert_url', 'transmission_id', 'transmission_sig', 'transmission_time']) {
        const value = headers['paypal-' + name.replaceAll('_', '-')];
        verified(typeof value === 'string' && value.length > 0 && value.length <= 4096);
        proof[name] = value;
      }
      const cert = URL.parse(proof.cert_url);
      verified(cert?.protocol === 'https:' && !cert.username && !cert.password &&
        /^(api|api-m)(\.sandbox)?\.paypal\.com$/.test(cert.host) &&
        cert.pathname.startsWith('/v1/notifications/certs/'));
      const event = JSON.parse(raw);
      const result = await api('/v1/notifications/verify-webhook-signature', { ...proof, webhook_event: event });
      verified(result.verification_status === 'SUCCESS');
      const { id, event_type: type, resource } = event;
      verified(isId(id) && resource && isId(resource.id));
      const notice = { query: true, event: id };
      if (type === 'CHECKOUT.ORDER.APPROVED') return { ...notice, checkout: resource.id, capture: true };
      if (type === 'CHECKOUT.PAYMENT-APPROVAL.REVERSED' || type === 'CHECKOUT.ORDER.COMPLETED')
        return { ...notice, checkout: resource.id };
      if (!['PAYMENT.CAPTURE.COMPLETED', 'PAYMENT.CAPTURE.PENDING', 'PAYMENT.CAPTURE.REFUNDED',
        'PAYMENT.CAPTURE.DECLINED', 'PAYMENT.CAPTURE.DENIED', 'PAYMENT.CAPTURE.REVERSED'].includes(type)) return null;
      const checkout = related(resource, 'order');
      const payment = type === 'PAYMENT.CAPTURE.REFUNDED' ? related(resource, 'capture') : resource.id;
      available(checkout || payment);
      return { ...notice, ...(checkout && { checkout }), ...(payment && { payment }) };
    },
  };
}

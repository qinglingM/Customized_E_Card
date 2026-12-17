import { formatMoney } from '../../packages/core/pricing.mjs';
import { mountPayPalOptions } from './paypal-sdk.mjs';

const el = id => document.getElementById(id);
const params = new URLSearchParams(location.search);
const onError = message => { el('error').textContent = message; };
async function post(path, input) {
  const response = await fetch('/api/calendar/' + path, {
    method: 'POST', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify(input), redirect: 'error',
  });
  if (!response.headers.get('content-type')?.includes('application/json'))
    throw Error('请从日历商城重新打开订单。');
  const result = await response.json();
  if (!response.ok) throw Error(result.error || '暂时无法支付，请到订单页核对。');
  return result;
}
async function checkout() {
  const product = params.get('product');
  if (!product) throw Error('请先在日历商城选择月份。');
  const info = await post('paypal-info', { product });
  if (info.product !== product || info.currency !== 'USD' || String(info.amount) !== params.get('amount'))
    throw Error('商品或价格已变化，请重新选择。');
  const { actor, currency, amount } = info;
  const price = formatMoney(amount, currency);
  el('name').textContent = info.name;
  el('price').textContent = el('amount').textContent = price;
  el('license').textContent = '包含 ' + info.slots + ' 个月的数字日历，一次购买，跨年使用，仅限个人使用。';
  el('test').hidden = !info.sandbox;
  el('message').hidden = true;
  el('summary').hidden = false;
  const button = el('wallet');
  let creating;
  // Reuse one server-side order across card, wallet and hosted checkout callbacks.
  const getOrder = () => creating ??= post('checkout', {
    product, provider: 'paypal', amount, currency, actor,
  }).catch(error => { creating = null; throw error; });
  async function capture(checkout) {
    const order = await getOrder();
    if (order.checkout !== checkout) throw Error('付款记录不匹配。');
    const { status } = await post('paypal-capture', { id: order.id, actor, checkout });
    if (!['paid', 'partial'].includes(status)) {
      el('options').replaceChildren();
      throw Error('请先到订单页核对付款结果。');
    }
    location.replace('./#orders');
  }
  button.onclick = async () => {
    button.disabled = true;
    onError('');
    try {
      const { checkout, link } = await getOrder();
      const target = new URL(link);
      const origin = info.sandbox ? 'https://www.sandbox.paypal.com' : 'https://www.paypal.com';
      if (target.origin !== origin || target.searchParams.get('token') !== checkout)
        throw Error('收银台地址无效，请到订单页核对。');
      location.assign(target.href);
    } catch (error) {
      button.disabled = false;
      onError(error.message);
    }
  };
  if (info.googleEnabled || info.cardEnabled) {
    await mountPayPalOptions({ ...info, nonce: document.querySelector('script[nonce]').nonce,
      cardContainer: el('card'), googleContainer: el('google'), capture, onError,
      createOrder: async () => (await getOrder()).checkout,
    });
  }
}
checkout().catch(error => {
  el('message').hidden = true;
  onError(error.message);
});

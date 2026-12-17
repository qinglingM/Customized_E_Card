// Only the isolated checkout page loads these optional SDKs. The hosted PayPal
// link stays available even when either provider is blocked or ineligible.
const paymentNotice = '支付结果尚未确认，请先到订单页核对。';

function loadScript(src, nonce, paypal = false) {
  return new Promise((resolve, reject) => {
    const script = document.createElement('script');
    script.async = true;
    script.src = src;
    if (nonce) {
      script.nonce = nonce;
      if (paypal) script.setAttribute('data-csp-nonce', nonce);
    }
    const timeout = setTimeout(() => {
      script.remove();
      reject(new Error('SDK timeout'));
    }, 12000);
    script.onload = () => { clearTimeout(timeout); resolve(); };
    script.onerror = () => { clearTimeout(timeout); reject(new Error('SDK unavailable')); };
    document.head.append(script);
  });
}

async function renderCard(paypal, container, createOrder, capture, onError) {
  if (!paypal.FUNDING?.CARD) return;
  let checkout;
  const buttons = paypal.Buttons({
    fundingSource: paypal.FUNDING.CARD,
    style: { layout: 'vertical', height: 48, shape: 'pill' },
    async createOrder() {
      checkout = await createOrder();
      return checkout;
    },
    async onApprove({ orderID }) {
      if (!checkout || checkout !== orderID) throw new Error('Order mismatch');
      await capture(orderID);
    },
    onCancel: () => onError('已退出银行卡支付，可返回订单页继续。'),
    onError: () => onError(paymentNotice),
  });
  if (!buttons.isEligible()) return;
  container.hidden = false;
  await buttons.render(container);
}

async function renderGoogle(paypal, container, options) {
  const {
    googleMerchantId, countryCode, sandbox, amount, currency, nonce, createOrder, capture, onError,
  } = options;
  const gateway = paypal.Googlepay();
  const config = await gateway.config();
  const { allowedPaymentMethods } = config;
  if (config.isEligible === false || !allowedPaymentMethods?.length) return;
  const merchantInfo = { ...config.merchantInfo };
  if (googleMerchantId) merchantInfo.merchantId = googleMerchantId;
  if (!sandbox && !merchantInfo.merchantId) return;
  await loadScript('https://pay.google.com/gp/p/js/pay.js', nonce);

  const request = { apiVersion: 2, apiVersionMinor: 0, allowedPaymentMethods };
  const client = new window.google.payments.api.PaymentsClient({
    environment: sandbox ? 'TEST' : 'PRODUCTION',
    merchantInfo,
    nonce,
    paymentDataCallbacks: {
      async onPaymentAuthorized({ paymentMethodData }) {
        try {
          // The payment token goes directly to PayPal. Our server only receives
          // the order ID and verifies the amount, payee and approval independently.
          const orderId = await createOrder();
          const result = await gateway.confirmOrder({ orderId, paymentMethodData });
          if (result.id && result.id !== orderId) throw new Error('Order mismatch');
          if (result.status === 'PAYER_ACTION_REQUIRED') {
            const action = await gateway.initiatePayerAction({ orderId });
            if (action?.liabilityShift && action.liabilityShift !== 'POSSIBLE')
              throw new Error('Authentication incomplete');
          } else if (result.status !== 'APPROVED') {
            throw new Error('Order not approved');
          }
          await capture(orderId);
          return { transactionState: 'SUCCESS' };
        } catch {
          onError(paymentNotice);
          return {
            transactionState: 'ERROR',
            error: { intent: 'PAYMENT_AUTHORIZATION', reason: 'PAYMENT_DATA_INVALID', message: paymentNotice },
          };
        }
      },
    },
  });
  if (!(await client.isReadyToPay(request)).result) return;
  const paymentRequest = {
    ...request,
    merchantInfo,
    callbackIntents: ['PAYMENT_AUTHORIZATION'],
    transactionInfo: {
      ...(countryCode ? { countryCode } : {}),
      currencyCode: currency,
      totalPrice: (amount / 100).toFixed(2),
      totalPriceStatus: 'FINAL',
      checkoutOption: 'COMPLETE_IMMEDIATE_PURCHASE',
    },
  };
  let open = false;
  const button = client.createButton({
    allowedPaymentMethods,
    buttonType: 'pay',
    buttonSizeMode: 'fill',
    async onClick() {
      if (open) return;
      open = true;
      try {
        // Opening the sheet must happen within the original click gesture.
        await client.loadPaymentData(paymentRequest);
      } catch (err) {
        if (err?.statusCode !== 'CANCELED') onError('Google Pay 暂不可用，请选择 PayPal。');
      } finally {
        open = false;
      }
    },
  });
  container.replaceChildren(button);
  container.hidden = false;
}

export async function mountPayPalOptions(options) {
  const {
    clientId, googleEnabled, cardEnabled, amount, currency, cardContainer, googleContainer,
    createOrder, capture, onError, nonce,
  } = options;
  const components = [];
  if (cardContainer) cardContainer.hidden = true;
  if (googleContainer) googleContainer.hidden = true;
  if (cardEnabled && cardContainer) components.push('buttons');
  if (googleEnabled && googleContainer && currency === 'USD') components.push('googlepay');
  if (!components.length || !clientId || typeof options.sandbox !== 'boolean' ||
      !Number.isSafeInteger(amount) || amount <= 0) return;

  // A direct merchant's PayPal account is derived from the public client ID.
  // The merchant-id SDK parameter is reserved for partner integrations.
  const params = new URLSearchParams({
    'client-id': clientId, components: components.join(','), currency, intent: 'capture', commit: 'true',
  });
  if (components.includes('buttons')) params.set('enable-funding', 'card');
  try {
    await loadScript('https://www.paypal.com/sdk/js?' + params, nonce, true);
  } catch {
    onError('其他支付方式加载失败，请选择 PayPal。');
    return;
  }
  await Promise.all(components.map(async (component) => {
    const card = component === 'buttons';
    const container = card ? cardContainer : googleContainer;
    try {
      if (card) await renderCard(window.paypal, container, createOrder, capture, onError);
      else await renderGoogle(window.paypal, container, options);
    } catch {
      container.hidden = true;
      container.replaceChildren();
    }
  }));
}

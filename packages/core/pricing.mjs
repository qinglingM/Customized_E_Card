// Native USD list prices in cents. Never relabel old CNY receipts or convert at checkout.
const annualUSD = { month: 299, series: 1999 };

export function priceCatalog(catalog, currency) {
  if (currency === 'CNY') return { ...catalog, currency };
  if (currency !== 'USD') throw Error('不支持的结算币种');
  const products = catalog.products.map((p) => {
    const price = p.id.startsWith('year-') && annualUSD[p.kind];
    if (!Number.isSafeInteger(price)) return { ...p, available: false };
    return { ...p, price };
  });
  return { ...catalog, currency, products };
}

export function formatMoney(amount, currency) {
  return (currency === 'USD' ? 'US$' : '¥') + (amount / 100).toFixed(2);
}

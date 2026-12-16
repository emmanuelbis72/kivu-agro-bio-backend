import { calculateDeliveryDay, deliveryError, roundDelivery } from './homeDelivery.util.js';

// Signed amounts allow a loss-sharing commission to be reversed without negative ledger lines.
export function buildDeliveryAccountingPlan(day) {
  const calculated = calculateDeliveryDay(day);
  const hasCdf = Object.values(calculated.totals.CDF).some(v => v !== 0);
  const rate = Number(day.cdf_per_usd);
  if (hasCdf && (!Number.isFinite(rate) || rate <= 0)) {
    throw deliveryError('Indiquez le taux FC pour 1 USD afin de comptabiliser les montants en FC.');
  }
  const lines = [];
  function pair(debit, credit, amount, description, currency = 'USD') {
    const usd = roundDelivery(Number(amount) / (currency === 'CDF' ? rate : 1));
    if (!usd) return;
    lines.push({ role: usd > 0 ? debit : credit, debit: Math.abs(usd), credit: 0, description });
    lines.push({ role: usd > 0 ? credit : debit, debit: 0, credit: Math.abs(usd), description });
  }
  for (const currency of ['USD', 'CDF']) {
    const t = calculated.totals[currency];
    for (const sale of day.sales) {
      if (sale.amount == null) throw deliveryError('Complétez les ventes avant la comptabilisation.');
      if ((sale.currency || 'USD') === currency) {
        // Historical receipts may lack product detail; their amount remains authoritative.
        const detailed = sale.items?.length && sale.items.every(i => i.product_id && i.line_total != null)
          && roundDelivery(sale.items.reduce((s, i) => s + i.line_total, 0)) === Number(sale.amount);
        if (detailed) for (const item of sale.items) pair('receivable', `product:${item.product_id}`, item.line_total, `Vente ${currency}`, currency);
        else pair('receivable', 'sales', sale.amount, `Vente ${currency}`, currency);
      }
      if (currency === 'CDF') pair('receivable', 'sales', sale.extra_amount_cdf || 0, 'Complément vente FC', currency);
    }
    if (day.fees_recipient !== 'courier') pair('receivable', 'fees', t.fees, `Frais de livraison ${currency}`, currency);
    pair('commission', 'receivable', t.commission, `Commission livreur ${currency}`, currency);
    for (const expense of day.expenses || []) if ((expense.currency || 'USD') === currency) {
      pair(`expense:${expense.category}`, 'receivable', expense.amount, `${expense.label} ${currency}`, currency);
    }
    if (t.remitted > Math.max(0, t.kab)) {
      throw deliveryError(`Le reversement ${currency} dépasse la part KAB de cette journée.`);
    }
  }
  const saleLines = lines.splice(0);
  const payments = (day.remittances || []).map(payment => {
    pair('treasury', 'receivable', payment.amount, `Reversement ${payment.currency} ${payment.reference || ''}`, payment.currency);
    return {...payment,lines:lines.splice(0)};
  });
  return { saleLines, payments };
}

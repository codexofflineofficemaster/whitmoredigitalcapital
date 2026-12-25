// Offline validation for the unreleased draft. No provider or ledger access.
function reject(message) {
  throw Object.assign(new Error(message), { status: 409 });
}

export function assertOrderOwner(row, customer, input) {
  if (!Number.isSafeInteger(customer) || customer <= 0 ||
      row.customer_id !== customer || row.order_id !== input.orderId ||
      row.price_amount !== input.priceAmount ||
      row.price_currency !== input.priceCurrency?.toLowerCase() ||
      row.pay_currency !== input.payCurrency?.toLowerCase()) {
    reject('Order reference unavailable');
  }
}

export function checkOutcome(payment) {
  // Preserve the original token. A currency code alone does not specify
  // the ledger denomination or confirm receipt in a particular wallet.
  const amount = payment.outcomeAmount;
  if (typeof amount !== 'string' || !/^(0|[1-9]\d{0,29})(\.\d{1,30})?$/.test(amount) ||
      !/[1-9]/.test(amount) || typeof payment.outcomeCurrency !== 'string' ||
      !/^[a-z0-9_-]{2,24}$/i.test(payment.outcomeCurrency)) {
    reject('Outcome requires manual review');
  }
  return { amount, currency: payment.outcomeCurrency.toLowerCase() };
}

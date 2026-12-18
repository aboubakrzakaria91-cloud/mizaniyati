// Turning a read bank message into a transaction. Shared by the paste screen, the Android reader and the server
// that receives messages from the iPhone, so all three store the same shape.

export const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);

// r: a successful parseSms() result. extra: fields to add or override (line, bank, via…).
export function smsToTxn(r, extra) {
  const note = [r.currency !== 'SAR' ? 'المبلغ بعملة ' + r.currency : '', r.fee ? 'شامل رسوم ' + r.fee.toFixed(2) : ''].filter(Boolean).join(' · ');
  return {
    id: uid(), type: r.type, amount: r.amount, cur: 'SAR', orig: r.amount, cat: r.cat, merchant: (r.merchant || '').trim(), date: r.date,
    method: r.method || '', wallet: 'bank', note, source: 'sms', hash: r.hash, raw: r.raw.slice(0, 600), bank: r.bank || '', ...(extra || {}),
  };
}

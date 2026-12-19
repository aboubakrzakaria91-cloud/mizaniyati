// The budget as sync rows: one per transaction ('txn'), per profile setting ('pf') and per message waiting for
// review ('inbox'). Pure, so the app, the server tests and the two-phone test share one definition.

// The same content always gives the same text: keys sorted, as the database returns them in its own order.
export function stableStringify(v) {
  if (v === null || typeof v !== 'object') return JSON.stringify(v) ?? 'null';
  if (Array.isArray(v)) return '[' + v.map((x) => (x === undefined ? 'null' : stableStringify(x))).join(',') + ']';
  const keys = Object.keys(v).filter((k) => v[k] !== undefined).sort();
  return '{' + keys.map((k) => JSON.stringify(k) + ':' + stableStringify(v[k])).join(',') + '}';
}

// cyrb53: a fast 53-bit hash. Only compares versions of one row; it is not a security measure.
export function hash53(s) {
  let h1 = 0xdeadbeef, h2 = 0x41c6ce57;
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i);
    h1 = Math.imul(h1 ^ c, 2654435761);
    h2 = Math.imul(h2 ^ c, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}
export const rowHash = (value) => hash53(stableStringify(value));

export const keyOf = (kind, id) => kind + ':' + id;
export function splitKey(key) {
  const i = key.indexOf(':');
  return { kind: key.slice(0, i), id: key.slice(i + 1) };
}

// data: { profile, months: { 'YYYY-MM': [txn] }, inbox: [item] } → Map key → value
export function rowsOf(data) {
  const out = new Map();
  for (const [k, v] of Object.entries(data.profile || {})) if (v !== undefined) out.set(keyOf('pf', k), v);
  for (const list of Object.values(data.months || {})) for (const t of list) out.set(keyOf('txn', t.id), t);
  for (const it of data.inbox || []) out.set(keyOf('inbox', it.id), it);
  return out;
}

const monthOf = (t) => String(t.date || '').slice(0, 7);
const byDate = (a, b) => (a.date < b.date ? -1 : a.date > b.date ? 1 : 0);

// Puts one row's value (or its deletion, value null) into the data, in place.
export function applyRow(data, kind, id, value) {
  if (kind === 'pf') {
    if (value === null) { const { [id]: _gone, ...rest } = data.profile; data.profile = rest; }
    else data.profile = { ...data.profile, [id]: value };
    return;
  }
  if (kind === 'txn') {
    for (const [m, list] of Object.entries(data.months)) {
      if (list.some((t) => t.id === id)) {
        const left = list.filter((t) => t.id !== id);
        if (left.length) data.months[m] = left; else delete data.months[m];
      }
    }
    if (value) {
      const m = monthOf(value);
      data.months[m] = [...(data.months[m] || []), value].sort(byDate);
    }
    return;
  }
  if (kind === 'inbox') {
    const rest = (data.inbox || []).filter((x) => x.id !== id);
    data.inbox = value ? [...rest, value] : rest;
  }
}

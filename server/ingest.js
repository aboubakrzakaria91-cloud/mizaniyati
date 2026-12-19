// Bank SMS from his iPhone (a Shortcuts automation posts each one here).
// The link token can only add messages: it never reads anything back. The text of ignored messages is not kept;
// only a fingerprint and the outcome, so a repeat can be recognised.
// Answers: 200 with a one-line Arabic summary (the shortcut shows it as a notification), 204 for nothing to add.
import { HttpError, text } from './http.js';
import { tx, lockWrites } from './db.js';
import { limit, linkHash } from './auth.js';
import { acceptSms, hashText } from '../src/core/parser.js';
import { smsToTxn, uid } from '../src/core/txn.js';
import { autoBudgetMonth } from '../src/core/periods.js';

const plain = (v) => !!v && typeof v === 'object' && !Array.isArray(v);
const SAR = (n) => (Math.round(n * 100) / 100).toLocaleString('en-US', { maximumFractionDigits: 2 });

// "Now" in Riyadh (UTC+3, no daylight saving), as a Date whose local fields read Riyadh time: messages without a
// date get his time, not the server's.
export function riyadhNow(ms) {
  const t = ms ?? Date.now();
  return new Date(t + (180 + new Date(t).getTimezoneOffset()) * 60000);
}

function summary(o) {
  if (o.inbox) {
    const p = o.inbox.parsed;
    return 'للمراجعة في ميزانيتي: ' + SAR(p.amount) + ' ' + (p.currency === 'SAR' ? 'ر.س' : p.currency) + (p.merchant ? ' — ' + p.merchant : '');
  }
  const t = o.txn, what = t.type === 'income' ? 'دخل' : t.type === 'internal' ? 'تحويل بين حساباتك' : 'مصروف';
  return 'تمت إضافة ' + what + ' ' + SAR(t.amount) + ' ر.س' + (t.merchant ? ' — ' + t.merchant : '');
}

export async function ingest(req, db) {
  const raw = await req.text();
  if (raw.length > 20000) throw new HttpError(413, 'too_large', 'الرسالة أطول من المسموح');
  let body;
  if ((req.headers.get('content-type') || '').includes('json')) {
    try { body = JSON.parse(raw); } catch (e) { throw new HttpError(400, 'bad_json', 'طلب غير صالح'); }
    if (!plain(body)) throw new HttpError(400, 'bad_json', 'طلب غير صالح');
  } else body = { text: raw };

  const auth = (req.headers.get('authorization') || '').match(/^Bearer\s+(\S+)$/i);
  const token = auth ? auth[1] : typeof body.key === 'string' ? body.key.trim() : '';
  const [link] = token ? await db.query("SELECT id FROM secret WHERE hash = $1 AND kind = 'link' AND revoked_at IS NULL", [linkHash(token)]) : [];
  if (!link) throw new HttpError(401, 'bad_token', 'رابط الآيفون غير صالح — أنشئ رابطاً جديداً من التطبيق');
  await limit(db, 'ingest:' + link.id, 120, 60);
  await db.query('UPDATE secret SET last_used_at = now(), uses = uses + 1 WHERE id = $1', [link.id]);

  const msg = typeof body.text === 'string' ? body.text : '';
  // Run by hand (or «تجربة الرابط» in the app) there is no message: the answer confirms the link works.
  if (!msg.trim()) return text(200, 'الرابط يعمل ✓ — ستصل رسائل البنك إلى ميزانيتي');
  if (msg.length > 4000) throw new HttpError(413, 'too_large', 'الرسالة أطول من المسموح');
  const sender = typeof body.sender === 'string' ? body.sender.trim().slice(0, 80) : '';

  // His own rules (e.g. the SATCO transfer is salary) and when his month starts.
  const pf = {};
  for (const r of await db.query("SELECT id, data FROM item WHERE kind = 'pf' AND NOT deleted AND id = ANY($1::text[])", [['rules', 'startDay', 'earlySalary', 'earlySalaryDays']])) pf[r.id] = r.data;
  const { decision, reason, r } = acceptSms(msg, { sender: sender || undefined, rules: plain(pf.rules) ? pf.rules : {}, now: riyadhNow() });
  const fp = r.hash || hashText(msg);
  if (decision === 'ignore') {
    await db.query('INSERT INTO ingest_log (fp, result) VALUES ($1, $2)', [fp, 'ignored:' + reason]);
    return new Response(null, { status: 204 });
  }

  const addedAt = new Date().toISOString();
  const outcome = await tx(db, async () => {
    await lockWrites(db);
    // The same message twice — two automations firing, or sent again — is kept once.
    const seen = await db.query(
      `SELECT 1 FROM ingest_log WHERE fp = $1 AND result IN ('added', 'review') AND at > now() - interval '30 minutes'
       UNION ALL SELECT 1 FROM item WHERE kind IN ('txn', 'inbox') AND NOT deleted AND data->>'hash' = $1 LIMIT 1`, [fp]);
    if (seen.length) {
      await db.query("INSERT INTO ingest_log (fp, result) VALUES ($1, 'duplicate')", [fp]);
      return null;
    }
    let kind, row, result;
    if (decision === 'add') {
      const settings = { startDay: pf.startDay, earlySalary: pf.earlySalary, earlySalaryDays: pf.earlySalaryDays };
      row = autoBudgetMonth(smsToTxn(r, { via: 'iphone', addedAt, ...(sender ? { sender } : {}) }), settings);
      kind = 'txn'; result = 'added';
    } else {
      // Unsure (unknown sender, foreign currency, no bank wording): it waits in «للمراجعة» and counts nowhere yet.
      row = {
        id: uid(), hash: fp, raw: r.raw.slice(0, 600), sender, receivedAt: addedAt,
        parsed: { type: r.type, amount: r.amount, currency: r.currency, merchant: r.merchant, cat: r.cat, date: r.date, method: r.method, bank: r.bank, fee: r.fee, confidence: r.confidence },
      };
      kind = 'inbox'; result = 'review';
    }
    await db.query("INSERT INTO item (kind, id, data, deleted, mtime, rev) VALUES ($1, $2, $3::jsonb, false, now(), nextval('rev_seq'))", [kind, row.id, JSON.stringify(row)]);
    await db.query('INSERT INTO ingest_log (fp, result) VALUES ($1, $2)', [fp, result]);
    return kind === 'txn' ? { txn: row } : { inbox: row };
  });
  if (!outcome) return new Response(null, { status: 204 });
  return text(200, summary(outcome));
}

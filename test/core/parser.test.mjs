// Safety net for the SMS parser: records what src/parser.js returns today for a range of messages,
// so moving code around (Phase 1) can't change results by accident. Phase 2 replaces this with
// fixtures that state the *correct* result for each message, including real ones from the user's banks.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import * as P from '../../src/core/parser.js';
import { matchSnapshot } from '../helpers/snapshot.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const now = new Date(2026, 10, 30, 12, 0); // 30 Nov 2026, 12:00 Riyadh

const SAMPLES = [
  'شراء عبر نقاط البيع\nبطاقة: 4521;مدى-ابل باي\nمبلغ: SAR 86.75\nلدى: PANDA RETAIL CO\nفي: 26-9-27 21:14',
  'شراء إنترنت\nبطاقة:4521;فيزا\nمن:NETFLIX.COM\nمبلغ:USD 15.99\nفي:27/09/26 03:10',
  'شراء POS\nبـ 42.00 SAR\nمن BARNS COFFEE\nمدى *7788\nفي 27/09/26 08:05\nالرصيد 5,300.10 SAR',
  'POS Purchase\nCard: **7788\nAmount: SAR 1,250.00\nAt: EXTRA STORES\nDate: 2026-09-25 19:40\nAvailable Balance: SAR 12,000.00',
  'سحب صراف آلي\nبطاقة: 4521\nمبلغ: 500 ر.س\nالرصيد: ٣٢١٠٫٥٠ ر.س\n٢٠٢٦/٠٩/٢٦ ١٠:٢٢',
  'حوالة واردة\nمبلغ: SAR 18,500\nمن: وزارة المالية - راتب\nفي: 2026-09-27',
  'حوالة محلية صادرة\nمبلغ: SAR 2000\nإلى: محمد عبدالله\nمن حساب: ***9012\nفي: 26/09/2026 17:30',
  'سداد فاتورة\nالمفوتر: STC\nمبلغ: 345.00 ريال\n2026-09-20 09:00',
  'Your OTP is 123456 do not share it',
  'Purchase of SAR 23.50 at JAHEZ on 28/09/26 13:05 with card ending 4521',
  'استرداد مبلغ 120 SAR من NOON على البطاقة 4521',
  'شراء عبر نقاط البيع\nبطاقة: 4521;مدى\nمبلغ: SAR 150\nلدى: صيدلية النهدي\nفي: 2026-09-28 11:10',
  // Cases the Phase 2 rework is expected to change (today's answers are recorded as they are):
  'حولت لك 500 ريال',
  'خصم 30% على مشترياتك بقيمة 200 ريال',
  'Salary of SAR 12,000.00 has been deposited to your account',
  'شراء\nمبلغ:USD 15.99\nبالريال:SAR 60.12\nلدى:AMAZON',
  'شراء عبر نقاط البيع\nمن بطاقتك المنتهية بـ 4521 لدى PANDA بمبلغ 86.75 ريال',
  'حوالة صادرة\nمبلغ: 300 ريال\nإلى: كريم أحمد\nمن حساب: ***9012',
  'شراء POS\nمبلغ: SAR 42\nلدى: BARNS\n29/11/2026\n09:14\nمدى *4521',
  'عملية مرفوضة\nمبلغ: SAR 99\nلدى: NOON',
];

test('parser: current results for sample messages', () => {
  const rows = SAMPLES.map((text) => {
    const r = P.parseSms(text, { now });
    const out = { text, ok: r.ok };
    if (r.ok) Object.assign(out, { type: r.type, amount: r.amount, currency: r.currency, cat: r.cat, merchant: r.merchant, date: r.date, method: r.method, bank: r.bank, warnings: r.warnings });
    else Object.assign(out, { error: r.error, ignored: !!r.ignored });
    return out;
  });
  matchSnapshot(here, 'parser-current.json', JSON.stringify(rows, null, 2) + '\n');
});

test('parser: splitting pasted batches', () => {
  const batches = [
    SAMPLES.slice(0, 3).join('\n\n'),
    SAMPLES[0] + '\n' + SAMPLES[3] + '\n' + SAMPLES[4],
    SAMPLES[9] + '\n' + SAMPLES[10],
  ];
  const counts = batches.map((b) => P.splitMessages(b).length);
  matchSnapshot(here, 'split-current.json', JSON.stringify(counts) + '\n');
});

test('parser: two messages pasted without a blank line stay two', () => {
  const two = 'شراء بمبلغ 50 ريال لدى بنده\nشراء بمبلغ 30 ريال لدى كيف';
  assert.deepEqual(P.splitMessages(two), ['شراء بمبلغ 50 ريال لدى بنده', 'شراء بمبلغ 30 ريال لدى كيف']);
  // A line starting with a header word inside one message does not cut it in two.
  const one = 'عملية شراء\nمبلغ: 50 ريال\nتم الخصم من حسابك ***9012';
  assert.equal(P.splitMessages(one).length, 1);
});

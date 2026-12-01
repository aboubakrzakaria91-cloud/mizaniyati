// Made-up data for screen snapshots. Never real user data (the repo is public).
// "Today" is frozen at 15 Nov 2026, 10:00 Riyadh time; the budget month starts on day 1.
export const FIXED_NOW = '2026-11-15T10:00:00+03:00';

const line = (s, n, t, p, extra) => ({ k: s + ' - ' + n, s, n, t, p, cur: 'SAR', ...extra });
const LINES = [
  line('المنزل', 'الإيجار', 'Needs', 3000),
  line('المنزل', 'المقاضي الشهرية', 'Needs', 1200),
  line('المنزل', 'صيانة المكيفات', 'Needs', 300, { every: 2, from: '2026-11' }),
  line('السيارة', 'قسط السيارة', 'Needs', 1450),
  line('السيارة', 'بنزين', 'Needs', 400),
  line('الترفيه', 'مطاعم', 'Wants', 600),
  line('الترفيه', 'كوفي شوب', 'Wants', 250),
  line('اشتراكات', 'الاشتراكات الرقمية', 'Needs', 120),
  line('أقساط', 'تابي', 'Needs', 391.06),
  line('الجمعيات', 'جمعية العائلة', 'Safe', 1000),
  { k: 'مصر - مصروف الأهل', s: 'مصر', n: 'مصروف الأهل', t: 'Needs', p: 0, pe: 5000, cur: 'EGP' },
  line('سداد الديون', 'رد ديون', 'Safe', 500),
  line('ادخار واستثمار', 'ادخار', 'Safe', 1000),
  line('شخصي', 'علاج', 'Needs', 0),
  line('أخرى', 'متفرقات', 'Wants', 300),
];

const profile = {
  v: 3, startDay: 1, digits: 'latn', earlySalary: true, rules: {}, lineRules: {},
  rates: { EGP: 13.5 }, planIncome: 12000, meSec: 'شخصي',
  lines: LINES,
  wallets: [
    { id: 'bank', n: 'البنك', cur: 'SAR', open: 5000, asof: '2026-10-01T00:00', budget: true },
    { id: 'cash', n: 'كاش', cur: 'SAR', open: 300, asof: '2026-10-01T00:00', budget: true },
    { id: 'savings', n: 'مدخرات سابقة', cur: 'EGP', open: 20000, asof: '2026-10-01T00:00', budget: false },
  ],
  debts: [
    { id: 'd1', dir: 'owe', kind: 'card', name: 'بطاقة الفيزا', amount: 9000, orig: 9000, asof: '2026-10-01T00:00', pays: [{ id: 'p1', date: '2026-10-20T10:00', amount: 500 }], cur: 'SAR', note: 'السداد شهرياً', line: '' },
    { id: 'd2', dir: 'owe', name: 'أخي (قرض)', amount: 30000, orig: 30000, asof: '2026-09-01T00:00', pays: [], cur: 'EGP', note: '', line: 'سداد الديون - رد ديون' },
    { id: 'd3', dir: 'owed', name: 'سالم', amount: 700, orig: 700, asof: '2026-11-02T12:00', pays: [], cur: 'SAR', note: 'سلفة' },
  ],
  jams: [
    { id: 'j1', name: 'جمعية العائلة', monthly: 1000, cur: 'SAR', turns: 10, myTurn: 4, start: '2026-08', payout: null, askPayout: false, line: 'الجمعيات - جمعية العائلة', received: false, day: 5 },
  ],
  bills: [
    { id: 'b1', name: 'إيجار الشقة', amount: 3000, cur: 'SAR', day: 1, line: 'المنزل - الإيجار' },
    { id: 'b2', name: 'قسط السيارة', amount: 1450, cur: 'SAR', day: 27, line: 'السيارة - قسط السيارة', left: 12, from: '2026-11' },
    { id: 'b3', name: 'تابي', amount: 391.06, cur: 'SAR', day: 14, line: 'أقساط - تابي', left: 3, from: '2026-11' },
  ],
  goals: [{ id: 'g1', name: 'صندوق طوارئ', target: 20000, cur: 'SAR', saved: 6500, deadline: '2027-06' }],
  paid: { '2026-11': { b1: true } },
  dist: {},
  surplus: 0, surplusAuto: true, surplusDebt: 'd1',
};

const tx = (id, date, type, amount, merchant, extra) => ({
  id, date, type, amount, cur: 'SAR', orig: amount, cat: type === 'income' ? 'income_other' : 'other',
  merchant, method: '', wallet: 'bank', note: '', source: 'manual', ...extra,
});

const months = {
  '2026-09': [
    tx('s01', '2026-09-02T10:00', 'expense', 3000, 'إيجار', { cat: 'housing', line: 'المنزل - الإيجار' }),
    tx('s02', '2026-09-12T20:00', 'expense', 410.2, 'DANUBE', { cat: 'groceries' }),
  ],
  '2026-10': [
    tx('o01', '2026-10-01T10:00', 'expense', 3000, 'إيجار', { cat: 'housing', line: 'المنزل - الإيجار' }),
    tx('o02', '2026-10-09T19:30', 'expense', 512.4, 'PANDA RETAIL CO', { cat: 'groceries', source: 'sms', hash: 'h-o02' }),
    tx('o03', '2026-10-15T08:10', 'expense', 38, 'BARNS COFFEE', { cat: 'coffee', line: 'الترفيه - كوفي شوب' }),
    tx('o04', '2026-10-20T10:00', 'expense', 500, 'بطاقة الفيزا', { cat: 'other', note: 'سداد دين' }),
    tx('t01', '2026-10-27T09:00', 'income', 12000, 'راتب', { cat: 'salary', source: 'sms', hash: 'h-t01', bm: '2026-11' }),
  ],
  '2026-11': [
    tx('t02', '2026-11-01T10:00', 'expense', 3000, 'إيجار', { cat: 'housing', method: 'تحويل بنكي', line: 'المنزل - الإيجار' }),
    tx('t03', '2026-11-03T21:14', 'expense', 386.75, 'PANDA RETAIL CO', {
      cat: 'groceries', method: 'مدى · Apple Pay •4521', source: 'sms', hash: 'h-t03', bank: 'الراجحي',
      raw: 'شراء عبر نقاط البيع\nبطاقة: 4521;مدى-ابل باي\nمبلغ: SAR 386.75\nلدى: PANDA RETAIL CO',
    }),
    tx('t04', '2026-11-10T08:05', 'expense', 42, 'BARNS COFFEE', { cat: 'coffee', line: 'الترفيه - كوفي شوب' }),
    tx('t05', '2026-11-08T19:00', 'expense', 900, 'هايبر بنده', {
      cat: 'shopping', splits: [{ line: 'المنزل - المقاضي الشهرية', amt: 600, note: '' }, { line: 'أخرى - متفرقات', amt: 300, note: 'هدية' }],
    }),
    tx('t06', '2026-11-05T12:00', 'expense', 370.37, 'تحويل للأهل', { cur: 'EGP', orig: 5000, rate: 13.5, cat: 'family', line: 'مصر - مصروف الأهل' }),
    tx('t07', '2026-11-06T15:00', 'expense', 148.15, 'مصاريف في مصر', { cur: 'EGP', orig: 2000, rate: 13.5, wallet: 'savings', line: '' }),
    tx('t08', '2026-11-09T18:20', 'expense', 250, 'UBER', {
      cat: 'transport', reimb: { from: 'الشركة', amt: 250 }, reimbGot: [{ d: '2026-11-12T10:00', a: 100, tx: 't09' }],
    }),
    tx('t09', '2026-11-12T10:00', 'income', 100, 'استرداد من الشركة', { cat: 'reimbursement', note: 'عن: UBER', reimbOf: 't08' }),
    tx('t10', '2026-11-11T13:00', 'income', 120, 'NOON', { cat: 'refund', line: 'أخرى - متفرقات', source: 'sms', hash: 'h-t10' }),
    tx('t11', '2026-11-14T09:30', 'expense', 391.06, 'TABBY', { cat: 'shopping', line: 'أقساط - تابي' }),
    tx('t12', '2026-11-05T20:00', 'expense', 1000, 'جمعية العائلة', { line: 'الجمعيات - جمعية العائلة' }),
    tx('t13', '2026-11-13T17:45', 'expense', 75.5, 'متجر غير معروف', { line: '' }),
    tx('t14', '2026-11-15T08:30', 'expense', 58, 'البيك', { cat: 'restaurants', line: 'الترفيه - مطاعم' }),
    tx('t15', '2026-11-07T07:10', 'expense', 110, 'ALDREES', { cat: 'fuel' }),
    // Top-up of another of his own accounts: listed, but never counted as spending or income.
    tx('t16', '2026-11-04T16:45', 'internal', 3200, 'بين حساباتي', { cat: 'internal', source: 'sms', hash: 'h-t16', bank: 'STC Bank' }),
  ],
};

export function fixtureData() {
  return JSON.parse(JSON.stringify({ profile, months }));
}

// ===== محلل رسائل البنوك + التصنيف التلقائي =====
// Pure functions, no DOM: shared by the app, the server that receives iPhone messages, and the tests.

const CATEGORIES = [
  // id, Arabic name, icon glyph, kind
  { id: 'groceries', name: 'بقالة وتموينات', icon: '🛒', kind: 'expense' },
  { id: 'restaurants', name: 'مطاعم', icon: '🍽', kind: 'expense' },
  { id: 'coffee', name: 'قهوة وكافيهات', icon: '☕', kind: 'expense' },
  { id: 'delivery', name: 'تطبيقات توصيل', icon: '🛵', kind: 'expense' },
  { id: 'fuel', name: 'وقود', icon: '⛽', kind: 'expense' },
  { id: 'transport', name: 'مواصلات وتنقل', icon: '🚕', kind: 'expense' },
  { id: 'car', name: 'سيارة وصيانة', icon: '🔧', kind: 'expense' },
  { id: 'shopping', name: 'تسوق', icon: '🛍', kind: 'expense' },
  { id: 'bills', name: 'فواتير واتصالات', icon: '💡', kind: 'expense' },
  { id: 'subscriptions', name: 'اشتراكات رقمية', icon: '📺', kind: 'expense' },
  { id: 'housing', name: 'سكن وإيجار', icon: '🏠', kind: 'expense' },
  { id: 'health', name: 'صحة وصيدلية', icon: '💊', kind: 'expense' },
  { id: 'personal', name: 'عناية شخصية', icon: '💈', kind: 'expense' },
  { id: 'education', name: 'تعليم', icon: '🎓', kind: 'expense' },
  { id: 'entertainment', name: 'ترفيه', icon: '🎬', kind: 'expense' },
  { id: 'travel', name: 'سفر وفنادق', icon: '✈', kind: 'expense' },
  { id: 'government', name: 'رسوم حكومية', icon: '🏛', kind: 'expense' },
  { id: 'insurance', name: 'تأمين', icon: '🛡', kind: 'expense' },
  { id: 'family', name: 'عائلة ومنزل', icon: '👨‍👩‍👧', kind: 'expense' },
  { id: 'charity', name: 'صدقات وزكاة', icon: '🤲', kind: 'expense' },
  { id: 'cash', name: 'سحب نقدي', icon: '💵', kind: 'expense' },
  { id: 'transfers', name: 'حوالات صادرة', icon: '↗', kind: 'expense' },
  { id: 'other', name: 'أخرى', icon: '•', kind: 'expense' },
  { id: 'salary', name: 'راتب', icon: '💼', kind: 'income' },
  { id: 'transfer_in', name: 'حوالة واردة', icon: '↙', kind: 'income' },
  { id: 'refund', name: 'استرداد', icon: '↩', kind: 'income' },
  { id: 'income_other', name: 'دخل آخر', icon: '＋', kind: 'income' },
  { id: 'reimbursement', name: 'مبلغ مسترد', icon: '↩︎', kind: 'income' },
  { id: 'internal', name: 'بين حساباتي', icon: '⇄', kind: 'internal' }, // money moved between his own accounts
];

// Keywords are matched against the lower-cased merchant (and the whole SMS as fallback).
const CATEGORY_KEYWORDS = {
  groceries: ['panda', 'بنده', 'بندة', 'danube', 'الدانوب', 'othaim', 'العثيمين', 'tamimi', 'التميمي', 'carrefour', 'كارفور', 'lulu', 'لولو', 'farm superstore', 'المزرعة', 'nesto', 'نستو', 'hyper', 'هايبر', 'supermarket', 'سوبرماركت', 'سوبر ماركت', 'grocery', 'بقالة', 'تموينات', 'manuel', 'مانويل', 'bin dawood', 'بن داود', 'ninja', 'نينجا', 'nana', 'نعناع', 'tamimi markets', 'meat', 'ملحمة', 'مخبز', 'bakery', 'خضار'],
  restaurants: ['restaurant', 'مطعم', 'مطاعم', 'albaik', 'al baik', 'البيك', 'mcdonald', 'ماكدونالدز', 'kfc', 'كنتاكي', 'burger', 'برجر', 'بيرجر', 'pizza', 'بيتزا', 'herfy', 'هرفي', 'kudu', 'كودو', 'shawarma', 'شاورما', 'shawarmer', 'شاورمر', 'maestro', 'مايسترو', 'subway', 'صب واي', 'hardee', 'هارديز', 'grill', 'مشويات', 'mandi', 'مندي', 'مطبخ', 'kitchen', 'broast', 'بروست', 'domino', 'دومينوز', 'papa john', 'popeyes', 'بوبايز', 'texas', 'فوال', 'bistro', 'diner', 'steak', 'sushi'],
  coffee: ['coffee', 'قهوة', 'كوفي', 'cafe', 'café', 'كافيه', 'كافي', 'starbucks', 'ستاربكس', 'barns', 'بارنز', 'dunkin', 'دانكن', 'tim hortons', 'تيم هورتنز', 'half million', 'هاف مليون', 'dose', 'دوز', 'roaster', 'محمصة', 'كيف', 'kayf', 'brew', 'espresso', 'dr.cafe', 'دكتور كيف', 'overdose', 'اوفردوز', 'java'],
  delivery: ['jahez', 'جاهز', 'hungerstation', 'هنقرستيشن', 'هنقر', 'keeta', 'كيتا', 'toyou', 'تويو', 'mrsool', 'مرسول', 'the chefz', 'ذا شفز', 'careem food', 'lugmety', 'لقمتي', 'shgardi', 'شقردي', 'talabat', 'طلبات'],
  fuel: ['aldrees', 'al drees', 'الدريس', 'sasco', 'ساسكو', 'naft', 'نفط', 'fuel', 'وقود', 'بنزين', 'petrol', 'gas station', 'محطة', 'adnoc', 'أدنوك', 'ادنوك', 'almaha', 'المها', 'petromin', 'بترومين', 'car fuel', 'mobil'],
  transport: ['uber', 'أوبر', 'اوبر', 'careem', 'كريم', 'bolt', 'بولت', 'jeeny', 'جيني', 'metro', 'مترو', 'parking', 'مواقف', 'saptco', 'سابتكو', 'darb', 'درب', 'train', 'قطار', 'sar rail', 'haramain', 'الحرمين', 'taxi', 'تاكسي', 'ekar', 'إيكار', 'yelo', 'يلو', 'theeb', 'ذيب', 'budget rent', 'تأجير سيارات'],
  car: ['car wash', 'مغسلة سيارات', 'مغسلة', 'workshop', 'ورشة', 'tire', 'tyre', 'كفرات', 'إطارات', 'اطارات', 'oil change', 'تغيير زيت', 'زيوت', 'auto', 'قطع غيار', 'spare parts', 'fahas', 'فحص دوري', 'mvpi', 'najm', 'نجم'],
  shopping: ['amazon', 'أمازون', 'امازون', 'noon', 'نون', 'shein', 'شي ان', 'شي إن', 'namshi', 'نمشي', 'ikea', 'ايكيا', 'إيكيا', 'centrepoint', 'سنتربوينت', 'h&m', 'zara', 'زارا', 'extra', 'اكسترا', 'إكسترا', 'jarir', 'جرير', 'mall', 'مول', 'saco', 'ساكو', 'max', 'ماكس', 'home centre', 'هوم سنتر', 'splash', 'سبلاش', 'nike', 'adidas', 'apple store', 'aliexpress', 'trendyol', 'ترينديول', 'store', 'متجر', 'boutique', 'بوتيك', 'عطور', 'perfume', 'abdul samad', 'عبدالصمد', 'arabian oud', 'العربية للعود', 'salla', 'سلة', 'zid', 'زد', 'tabby', 'تابي', 'tamara', 'تمارا'],
  bills: ['stc', 'اس تي سي', 'زين', 'zain', 'mobily', 'موبايلي', 'salam', 'سلام', 'virgin', 'فيرجن', 'lebara', 'ليبارا', 'sec', 'الكهرباء', 'electricity', 'water', 'المياه', 'nwc', 'فاتورة', 'فواتير', 'sadad', 'سداد', 'bill', 'internet', 'انترنت', 'إنترنت', 'fiber', 'فايبر'],
  subscriptions: ['netflix', 'نتفلكس', 'نتفليكس', 'shahid', 'شاهد', 'spotify', 'سبوتيفاي', 'anghami', 'أنغامي', 'انغامي', 'osn', 'apple.com', 'itunes', 'icloud', 'google', 'youtube', 'يوتيوب', 'chatgpt', 'openai', 'claude', 'anthropic', 'disney', 'ديزني', 'starzplay', 'prime video', 'amazon prime', 'microsoft', 'adobe', 'canva', 'subscription', 'اشتراك', 'playstation plus', 'xbox', 'tod', 'ssc'],
  housing: ['rent', 'إيجار', 'ايجار', 'ejar', 'real estate', 'عقار', 'عقارات', 'housing', 'سكن', 'compound', 'كمباوند', 'maintenance', 'صيانة منزل', 'furniture', 'أثاث', 'اثاث'],
  health: ['pharmacy', 'صيدلية', 'صيدليات', 'nahdi', 'النهدي', 'aldawaa', 'al-dawaa', 'الدواء', 'whites', 'وايتس', 'hospital', 'مستشفى', 'clinic', 'عيادة', 'عيادات', 'medical', 'طبي', 'مجمع طبي', 'lab', 'مختبر', 'dental', 'أسنان', 'اسنان', 'optic', 'نظارات', 'magrabi', 'مغربي', 'sulaiman al habib', 'الحبيب', 'dallah', 'دله', 'mouwasat', 'المواساة', 'gym', 'جيم', 'fitness', 'fitness time', 'وقت اللياقة', 'نادي رياضي'],
  personal: ['salon', 'صالون', 'حلاق', 'حلاقة', 'barber', 'spa', 'سبا', 'laundry', 'مغسلة ملابس', 'غسيل', 'beauty', 'تجميل', 'cosmetic', 'nice one', 'نايس ون', 'sephora', 'سيفورا', 'faces', 'فيسز'],
  education: ['school', 'مدرسة', 'مدارس', 'university', 'جامعة', 'course', 'دورة', 'دورات', 'udemy', 'coursera', 'مكتبة', 'library', 'tuition', 'رسوم دراسية', 'academy', 'أكاديمية', 'اكاديمية', 'institute', 'معهد', 'kindergarten', 'روضة', 'حضانة', 'nursery'],
  entertainment: ['cinema', 'سينما', 'vox', 'ڤوكس', 'فوكس', 'muvi', 'موفي', 'amc', 'boulevard', 'بوليفارد', 'webook', 'ويبوك', 'playstation', 'steam', 'game', 'games', 'ألعاب', 'العاب', 'park', 'ملاهي', 'bowling', 'بولينج', 'riyadh season', 'موسم الرياض', 'ticket', 'تذاكر', 'تذكرة', 'event', 'فعالية', 'sparky', 'سباركيز', 'kidzania'],
  travel: ['saudia', 'السعودية للطيران', 'الخطوط السعودية', 'flynas', 'طيران ناس', 'ناس', 'flyadeal', 'أديل', 'اديل', 'booking', 'بوكينج', 'airbnb', 'hotel', 'فندق', 'فنادق', 'agoda', 'أجودا', 'almosafer', 'المسافر', 'tajawal', 'تجوال', 'emirates', 'airline', 'airways', 'طيران', 'marriott', 'hilton', 'hyatt', 'radisson', 'movenpick', 'شقق فندقية', 'resort', 'منتجع', 'expedia', 'gathern', 'قذرن', 'جاذر إن'],
  government: ['absher', 'أبشر', 'ابشر', 'moi', 'وزارة', 'مرور', 'traffic', 'مخالفة', 'jawazat', 'جوازات', 'najiz', 'ناجز', 'muqeem', 'مقيم', 'qiwa', 'قوى', 'balady', 'بلدي', 'gosi', 'التأمينات', 'رسوم', 'fees', 'efaa', 'إيفاء', 'passport', 'iqama', 'إقامة', 'visa fee', 'تأشيرة', 'saber', 'ساعد'],
  insurance: ['insurance', 'تأمين', 'تامين', 'tawuniya', 'التعاونية', 'bupa', 'بوبا', 'medgulf', 'ميدغلف', 'walaa', 'ولاء', 'malath', 'ملاذ', 'salama', 'سلامة', 'tameeni', 'تأميني', 'takaful', 'تكافل'],
  charity: ['charity', 'صدقة', 'صدقات', 'ehsan', 'احسان', 'إحسان', 'جمعية', 'تبرع', 'تبرعات', 'donation', 'donate', 'zakat', 'زكاة', 'waqf', 'وقف', 'اوقاف', 'أوقاف', 'shefaa', 'شفاء', 'furijat', 'فرجت', 'جود', 'jood'],
};

const DEFAULT_KIND_CAT = { expense: 'other', income: 'income_other', internal: 'internal' };
const has = (obj, key) => !!obj && Object.prototype.hasOwnProperty.call(obj, key);
const AR = '\\u0621-\\u064A';

// ---- text normalisation ----
const INVISIBLE = /[؜​-‏‪-‮⁦-⁩﻿]/g; // bidi and zero-width marks
function normalizeDigits(s) {
  return String(s || '')
    .replace(/[٠-٩]/g, (d) => String(d.charCodeAt(0) - 0x0660))
    .replace(/[۰-۹]/g, (d) => String(d.charCodeAt(0) - 0x06F0))
    .replace(/٫/g, '.') // Arabic decimal separator
    .replace(/[٬،]/g, ',') // Arabic thousands separator / comma
    .replace(/ـ/g, '') // tatweel: «بـ» and «لـ» become «ب» and «ل»
    .replace(INVISIBLE, '');
}

function normalizeMerchant(s) {
  return normalizeDigits(s).toLowerCase().replace(/[\s\-_.*#]+/g, ' ').replace(/\s\d{3,}$/, '').trim();
}

function hashText(s) {
  const t = normalizeDigits(s).replace(/\s+/g, ' ').trim().toLowerCase();
  let h = 5381;
  for (let i = 0; i < t.length; i++) h = ((h << 5) + h + t.charCodeAt(i)) | 0;
  return 'h' + (h >>> 0).toString(36) + t.length.toString(36);
}

// ---- category detection ----
// Keywords are normalised like merchants, so «apple.com» matches «APPLE.COM/BILL».
const KEYWORDS = Object.entries(CATEGORY_KEYWORDS).map(([cat, words]) => [cat, [...new Set(words.map(normalizeMerchant).filter(Boolean))]]);

function findCat(text) {
  let best = null, bestLen = 0;
  for (const [cat, words] of KEYWORDS) {
    for (const w of words) {
      if (w.length > bestLen && matchesWord(text, w)) { best = cat; bestLen = w.length; }
    }
  }
  return best;
}

// Bank wording that must never decide a category («شراء إنترنت» is not an internet bill).
const BOILERPLATE = /(شراء\s*(?:عبر\s*)?(?:إنترنت|انترنت|نقاط البيع)|نقاط البيع|stc\s*pay|apple\s*pay|اس تي سي باي|ابل باي|أبل باي|رسوم[^\n]*|fees?\b[^\n]*|رصيد[^\n]*|balance[^\n]*)/gi;

function categorize(merchant, fullText, kind, rules) {
  const m = normalizeMerchant(merchant);
  if (m && has(rules, m)) return rules[m];
  const byMerchant = m && findCat(m);
  if (byMerchant) return byMerchant;
  if (kind === 'expense' && fullText) {
    const byText = findCat(normalizeDigits(fullText).toLowerCase().replace(BOILERPLATE, ' '));
    if (byText) return byText;
  }
  return DEFAULT_KIND_CAT[kind] || 'other';
}

function escRe(w) { return w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
function matchesWord(text, w) {
  // Whole-word match in both scripts, so "stc" doesn't hit "castcom" and "نون" doesn't hit "قانون".
  const L = /^[a-z0-9&' ]+$/.test(w) ? 'a-z0-9' : AR + 'a-z0-9';
  return new RegExp('(^|[^' + L + '])' + escRe(w) + '($|[^' + L + '])').test(text);
}

// ---- amounts ----
// A currency must stand alone: «رس» must not match the start of «رسوم».
const CUR = '(SAR|SR|S\\.R|ر\\.?\\s?س\\.?(?![' + AR + '])|ريال|رس(?![' + AR + '])|﷼|USD|US\\$|\\$|دولار|EUR|€|يورو|GBP|£|AED|درهم|KWD|BHD|QAR|OMR|EGP|جنيه|ج\\.م|JOD|TRY|TL|ليرة|INR|IDR)';
const NUM = '(\\d+(?:\\.\\d{1,3})?)';
const MONEY = new RegExp('(?:' + CUR + '[ \\t]*)?' + NUM + '(?:[ \\t]*' + CUR + ')?', 'gi');
const AMOUNT_LABEL = new RegExp('(?:مبلغ|المبلغ|بمبلغ|بقيمة|القيمة|قيمة|amount|amt|(?:^|[\\s:])ب)[ \\t]*[:：]?[ \\t]*$', 'i');

function curCode(c) {
  if (!c) return null;
  const x = c.replace(/\s/g, '').toUpperCase();
  if (/^(SAR|SR|S\.R|ريال|رس|﷼)$/.test(x) || /^ر\.?س\.?$/.test(x)) return 'SAR';
  if (x === '$' || x === 'US$' || x === 'دولار') return 'USD';
  if (x === '€' || x === 'يورو') return 'EUR';
  if (x === '£') return 'GBP';
  if (x === 'درهم') return 'AED';
  if (x === 'جنيه' || x === 'ج.م') return 'EGP';
  if (x === 'TL' || x === 'ليرة') return 'TRY';
  return x;
}

// Three capital letters right next to a number that are not a known currency are still a currency («50.00 BTC»):
// better flagged as foreign than counted as riyals. Common bank words are not currencies.
const NOT_CUR = /^(POS|ATM|VAT|SMS|OTP|CVV|PIN|KSA|IBAN|REF|NO|CARD|ACC|BAL|AMT|THE|AND|FOR|VIA|ON|AT)$/;
function codeNear(text, m) {
  const after = text.slice(m.index + m[0].length).match(/^[ \t]*([A-Z]{3})(?![A-Za-z])/);
  if (after && !NOT_CUR.test(after[1])) return after[1];
  const before = text.slice(Math.max(0, m.index - 5), m.index).match(/(?:^|[^A-Za-z])([A-Z]{3})[ \t]*$/);
  return before && !NOT_CUR.test(before[1]) ? before[1] : null;
}

function moneyIn(text) {
  const out = [];
  MONEY.lastIndex = 0;
  let m;
  while ((m = MONEY.exec(text))) {
    if (m[0] === '') { MONEY.lastIndex++; continue; }
    const cur = curCode(m[1] || m[3]) || codeNear(text, m);
    const labelled = AMOUNT_LABEL.test(text.slice(Math.max(0, m.index - 14), m.index));
    if (!cur && !labelled) continue; // a bare number: date, card, account, reference…
    out.push({ amount: parseFloat(m[2]), cur, labelled, idx: m.index });
  }
  return out.filter((f) => f.amount > 0 && f.amount < 10000000);
}

// Balance, credit limit and fee figures are never the transaction amount. The fee is kept separately.
const SIDE = new RegExp('(الرصيد|رصيد|المتاح|الحد الائتماني|الحد المتاح|حد الائتمان|\\bavailable\\b|\\bbalance\\b|\\bbal\\b|\\bavail[a-z.]*|\\bcredit limit\\b|\\blimit\\b|الرسوم|رسوم|عمولة|\\bfees?\\b|\\bcommission\\b)([^\\n]*)', 'gi');
const FEE_WORD = /^(الرسوم|رسوم|عمولة|fees?|commission)$/i;

function extractAmount(raw) {
  let fee = null;
  const text = raw
    .replace(/(\d),(?=\d{3}(?!\d))/g, '$1')
    .replace(SIDE, (all, key, rest) => {
      if (/(مبلغ|بمبلغ|بقيمة|amount)/i.test(rest)) return all; // «شحن رصيد سوا بمبلغ 100»
      if (FEE_WORD.test(key) && !fee) { const f = moneyIn(rest)[0]; if (f) fee = f; }
      return ' ';
    });
  const found = moneyIn(text);
  if (!found.length) return null;
  // What was charged in riyals wins over a foreign-currency figure in the same message.
  const sar = found.filter((f) => f.cur === 'SAR');
  const pool = sar.length ? sar : found;
  pool.sort((a, b) => (b.labelled - a.labelled) || (!!b.cur - !!a.cur) || (a.idx - b.idx));
  const best = pool[0];
  let currency = best.cur;
  if (!currency) { const same = found.find((v) => v.amount === best.amount && v.cur); currency = same ? same.cur : 'SAR'; }
  return { amount: Math.round(best.amount * 100) / 100, currency, labelled: best.labelled, fee: fee && fee.amount > 0 && (fee.cur || currency) === currency ? fee.amount : 0 };
}

// ---- what kind of message is this? ----
const RX = {
  otp: /(رمز\s*(?:التحقق|التفعيل|الدخول|الأمان|الامان|سري|السري|المرور)|رمز\s*[:：]\s*\d|كود\s*(?:التحقق|التفعيل|الدخول)?\s*[:：]?\s*\d|كلمة\s*(?:المرور|السر)\s*(?:صالحة|لمرة|المؤقتة)|لمرة واحدة|\bOTP\b|one[- ]?time\s*(?:password|code|pin)|verification code|authentication code|security code|activation code|passcode)/i,
  declined: /(مرفوض|تم رفض|رفض العملية|declined|rejected|غير ناجح|لم تتم العملية|تعذر إتمام|تعذر تنفيذ|transaction failed|failed transaction|رصيد غير كاف|عدم كفاية|insufficient)/i,
  // Strong notices are never transactions, even when they mention one (fraud checks, reminders, logins).
  noticeStrong: /(هل قمت|did you (?:make|authori[sz]e)|قسطك القادم|القسط القادم|سيتم خصم|سيتم سداد|will be debited|is due|\bdue on\b|\bpayment due\b|المبلغ المستحق|مستحق[ةه]?\s+(?:ال)?(?:سداد|دفع)|^\s*تذكير|الحد الأدنى للسداد|minimum payment|كشف حساب|صدرت فاتورتك|فاتورتك بمبلغ|تسجيل الدخول|تم الدخول|جهاز جديد|logged in|new device|تحديث الأنظمة|خارج الخدمة|scheduled updates|will not be available|maintenance)/i,
  notice: /(موعد استحقاق|تاريخ الاستحقاق|due date|upcoming|statement|reminder|تذكير)/i,
  promo: /(خصم\s*\d+\s*[%٪]|\d+\s*[%٪]\s*(?:خصم|off)|عرض|عروض|اربح|احصل على|سارع|تمويل حتى|\boffer|promo|cashback|كاش ?باك|\bwin\b)/i,
  internal: /(إضافة أموال لحساب|اضافة اموال لحساب|إضافة أموال إلى حساب|شحن (?:المحفظة|محفظة|الحساب)|تحويل بين حسابات|بين حساباتك|between your (?:own )?accounts|own account transfer|سداد (?:البطاقة|بطاقة) الائتمان|سداد بطاقتك|لبطاقتك الائتمانية|credit card payment|payment received for your credit card)/i,
  refund: /(استرداد|مسترد|مسترجع|استرجاع|\brefund|\breversal|\breversed|عكس عملية|عملية عكسية|إلغاء عملية|الغاء عملية)/i,
  income: /(راتب|\bsalary|\bpayroll|إيداع|ايداع|\bdeposit(?:ed)?\b|وارد[ةه]?(?![ء-ي])|\bincoming\b|credited to your|has been credited|\breceived\b|posted to your|has been posted|وصلتك|إلى حسابك من|الى حسابك من)/i,
  withdraw: /(سحب|\bATM\b|\bwithdraw(?:al)?\b)/i,
  transfer: /(حوالة|حواله|تحويل|\btransfer(?:red)?\b|صادر[ةه]?|\boutgoing\b|\bsent\b)/i,
  bill: /(سداد|فاتورة|\bsadad\b|bill payment)/i,
  purchase: /(شراء|\bpurchase\b|\bPOS\b|\bspent\b|payment at)/i,
};
// Words that show the message reports a completed transaction (a friend's «حولت لك» has none).
const HEADER = /(شراء|سحب|حوالة|حواله|تحويل|إيداع|ايداع|استرداد|مسترد|استرجاع|سداد|إضافة أموال|اضافة اموال|خصم من|تم خصم|راتب|\bpurchase\b|\bPOS\b|\bwithdraw|\btransfer(?:red)?\b|\bdeposit|\brefund|\breversal|\bpayment\b|\bsalary|\bdebited|\bcredited|\bspent\b|\bsent\b|\breceived\b|\bposted\b)/i;

function classify(t) {
  if (RX.otp.test(t)) return { kind: 'otp' };
  if (RX.declined.test(t)) return { kind: 'declined' };
  const header = HEADER.test(t);
  if (RX.noticeStrong.test(t) || (!header && RX.notice.test(t))) return { kind: 'notice' };
  if (!header && RX.promo.test(t)) return { kind: 'promo' };
  const purchase = RX.purchase.test(t);
  if (RX.internal.test(t)) return { kind: 'txn', header, type: 'internal', sub: 'internal' };
  if (RX.refund.test(t)) return { kind: 'txn', header, type: 'income', sub: 'refund' };
  if (RX.income.test(t) && !purchase) {
    const fromPerson = RX.transfer.test(t) || /\breceived\b|وصلتك|(?:إلى|الى) حسابك من/i.test(t);
    return { kind: 'txn', header, type: 'income', sub: /(راتب|salary|payroll)/i.test(t) ? 'salary' : fromPerson ? 'transfer_in' : 'income_other' };
  }
  if (RX.withdraw.test(t) && !purchase) return { kind: 'txn', header, type: 'expense', sub: 'cash' };
  if (RX.bill.test(t)) return { kind: 'txn', header, type: 'expense', sub: 'bill' };
  if (RX.transfer.test(t) && !purchase) return { kind: 'txn', header, type: 'expense', sub: 'transfer' };
  return { kind: 'txn', header, type: 'expense', sub: 'purchase' };
}

// ---- merchant / other party ----
// One label per line: «لدى:», «إلى:», «من2632;NAME», «لـ8998;NAME», «At:», «To:»… Labels must stand alone
// («To» must not match «Total», «من» must not match «منذ»).
const LINE_LABEL = new RegExp('^\\s*(?:(?<at>لدى|لدي|عند|المتجر|التاجر|اسم التاجر|الجهة|المفوتر|at|merchant|biller)|(?<to>إلى|الى|المستفيد|to|beneficiary|payee)|(?<toacc>ل)(?=\\s*\\*?\\d)|(?<from>من|from))(?![a-z' + AR + '])\\s*[:：]?\\s*(?<v>.+?)\\s*$', 'i');
// Inside a sentence: the shop («لدى/عند») is tried before «من», which often introduces the card or account.
const inlineAr = (words) => new RegExp('(?:^|[\\s:،,])(?:' + words + ')\\s*[:：]?\\s*([^\\n,،;]{2,40}?)(?=\\s+(?:في|على|بتاريخ|بمبلغ|بقيمة|مبلغ|عبر|بواسطة)(?:\\s|$)|\\s*[,،;\\n]|$)', 'g');
const INLINE = [
  // «Merchant: AMAZON.SA» in the middle of a line («Purchase: SAR 99, Card: *4521, Merchant: …»).
  /(?:^|[\s,;،])(?:merchant|biller|payee|beneficiary|المتجر|التاجر|الجهة|المستفيد)\s*[:：]\s*([^,;،\n]{2,40}?)\s*(?=[,;،\n]|$)/gi,
  /\b(?:at|from|to)\s+([a-z؀-ۿ0-9&'. \-/]{2,40}?)(?=\s+(?:on|with|using|card|via|was|for|to|from|at|in|has|have|credited|debited|account|a\/c|sar|sr|usd)\b|\s*[,;\n]|\.(?=\s|$)|\s+\d|$)/gi,
  inlineAr('لدى|لدي|عند|المتجر'),
  inlineAr('إلى|الى'),
  inlineAr('من'),
];

function badMerchant(v) {
  const s = normalizeDigits(v).trim();
  if (!s || s.length < 2) return true;
  if (/^[\d\s*xX#:/.\-]+$/.test(s)) return true; // only digits / masks
  if (/^(حساب|حسابك|بطاقة|بطاقتك|البطاقة|الحساب|المنتهية|account|card|acc|a\/c|iban|رقم)/i.test(s)) return true;
  if (/^(your|you|my|our|the)(\s|$)/i.test(s)) return true; // «to your account»
  if (/^\d{1,4}[-/]\d{1,2}[-/]\d{1,4}/.test(s)) return true; // a date
  if (/^(SAR|SR|ر\.?س|ريال)\s*\d/i.test(s)) return true;
  return false;
}

function cleanMerchant(v) {
  return normalizeDigits(v)
    .replace(/^\*?\d{2,}\s*[;؛]\s*/, '') // «8998;NAME»: account number, then the name
    .replace(/\s+(?:SAR|SR|USD|ر\.?س|ريال)\.?$/i, '') // a currency that follows the name
    .replace(/\s+(?:في|on|بتاريخ|date|at\s+\d).*$/i, '')
    .replace(/\s+\d{1,2}:\d{2}.*$/, '')
    .replace(/[;,|]+$/, '')
    .replace(/\s{2,}/g, ' ')
    .trim()
    .slice(0, 60);
}

function extractMerchant(text, type) {
  const found = [];
  for (const line of text.split(/\n|\r/)) {
    const m = line.match(LINE_LABEL);
    if (!m) continue;
    const v = cleanMerchant(m.groups.v);
    if (badMerchant(v)) continue;
    found.push({ role: m.groups.from ? 'from' : m.groups.at ? 'at' : 'to', v });
  }
  // Money coming in names who sent it; money going out names the shop or the recipient.
  const order = type === 'income' ? ['from', 'at', 'to'] : ['at', 'to', 'from'];
  for (const role of order) { const f = found.find((x) => x.role === role); if (f) return f.v; }
  for (const re of INLINE) {
    re.lastIndex = 0;
    for (const m of text.matchAll(re)) { const v = cleanMerchant(m[1]); if (!badMerchant(v)) return v; }
  }
  // «ايداع:الأرباح الشهرية لحساب الادخار» — the header itself describes the transaction.
  const head = text.split('\n')[0].match(/^\s*(?:ايداع|إيداع|سحب|خصم)\s*[:：]\s*(.{2,60})$/);
  return head && !badMerchant(head[1]) ? cleanMerchant(head[1]) : '';
}

function extractMethod(text) {
  const t = text.toLowerCase();
  const brands = [];
  if (/\bmada\b|مدى/.test(t)) brands.push('مدى'); // whole word: «RAMADA HOTEL» is not mada
  if (/visa|فيزا/.test(t)) brands.push('فيزا');
  if (/master|ماستر/.test(t)) brands.push('ماستركارد');
  if (/amex|american express|أمريكان/.test(t)) brands.push('أمريكان إكسبريس');
  if (/apple\s*pay|أبل باي|ابل باي|آبل باي/.test(t)) brands.push('Apple Pay');
  if (/stc\s*pay|اس تي سي باي/.test(t)) brands.push('STC Pay');
  const brand = brands.join(' · ');
  const m = normalizeDigits(text).match(/(?:\*+|x{2,}|بطاقة\s*[:：]?\s*\**|البطاقة\s*[:：]?\s*\**|card\s*(?:no\.?|number)?\s*[:：]?\s*\**|ending\s*(?:with|in)?\s*|تنتهي\s*(?:بـ|ب)?\s*|المنتهي[ةه]?\s*(?:بـ|ب)?\s*)(\d{4})\b/i);
  const last4 = m ? m[1] : '';
  return [brand, last4 ? '•' + last4 : ''].filter(Boolean).join(' ');
}

// ---- dates ----
function pad(n) { return String(n).padStart(2, '0'); }
function isoLocal(d) {
  return d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + 'T' + pad(d.getHours()) + ':' + pad(d.getMinutes());
}
const MONTHS = { jan: 1, feb: 2, mar: 3, apr: 4, may: 5, jun: 6, jul: 7, aug: 8, sep: 9, oct: 10, nov: 11, dec: 12 };

function extractDate(text, now) {
  now = now || new Date();
  const t = normalizeDigits(text);
  // ص/م (am/pm) only counts as a whole word on the same line: «09:14» followed by «مدى» stays morning.
  const tm = t.match(new RegExp('(\\d{1,2}):(\\d{2})(?::\\d{2})?(?:[ \\t]*(ص|م|am|pm)(?![' + AR + 'a-z]))?', 'i'));
  let hh = tm ? +tm[1] : now.getHours(), mi = tm ? +tm[2] : now.getMinutes();
  if (tm && tm[3]) {
    const pm = /م|pm/i.test(tm[3]);
    if (pm && hh < 12) hh += 12;
    if (!pm && hh === 12) hh = 0;
  }
  const cands = [];
  const add = (y, m, d) => {
    if (y < 100) y += 2000;
    if (m < 1 || m > 12 || d < 1 || d > 31) return;
    const dt = new Date(y, m - 1, d, hh, mi);
    if (dt.getMonth() === m - 1) cands.push(dt);
  };
  let m;
  const four = /(\d{4})[-/.](\d{1,2})[-/.](\d{1,2})/g; // 2026-11-29 (Hijri years drop out as implausible)
  while ((m = four.exec(t))) add(+m[1], +m[2], +m[3]);
  const fourLast = /(\d{1,2})[-/.](\d{1,2})[-/.](\d{4})/g; // 29-11-2026
  while ((m = fourLast.exec(t))) add(+m[3], +m[2], +m[1]);
  // Two-digit years: banks write both day/month/year («1/12/26») and year/month/day («26/12/1»).
  const short = /(^|[^\d/.-])(\d{1,2})[-/.](\d{1,2})[-/.](\d{1,2})(?![\d/.-])/g;
  while ((m = short.exec(t))) { add(+m[4], +m[3], +m[2]); add(+m[2], +m[3], +m[4]); }
  const named = /(\d{1,2})[ -]([a-z]{3})[a-z]*[ ,-]+(\d{2,4})/gi; // 29 Nov 2026
  while ((m = named.exec(t))) { const mo = MONTHS[m[2].toLowerCase()]; if (mo) add(+m[3], mo, +m[1]); }
  const limit = now.getTime() + 36 * 3600 * 1000;
  const ok = cands.filter((d) => d.getTime() <= limit && now.getTime() - d.getTime() < 400 * 86400000);
  if (!ok.length) {
    const d = new Date(now);
    if (tm) d.setHours(hh, mi, 0, 0);
    return { date: isoLocal(d), guessed: true };
  }
  ok.sort((a, b) => Math.abs(now - a) - Math.abs(now - b));
  return { date: isoLocal(ok[0]), guessed: false };
}

// ---- which bank? ----
// From the SMS sender name (most reliable), else from bank names in the text, matched as whole words
// so «حساب» is not «ساب» and «Istanbul» is not «ANB».
const SENDERS = [
  ['الراجحي', /rajhi|راجحي/i],
  ['STC Bank', /\bstc\b|stcpay|stc ?bank|اس تي سي/i],
  ['الإمارات دبي الوطني', /enbd|emirates|الإمارات/i],
  ['الأهلي', /\bsnb\b|ahli|الأهلي|الاهلي/i],
  ['الرياض', /riyad/i],
  ['الإنماء', /alinma|inma|الإنماء|الانماء/i],
  ['ساب', /^sabb?\b|\bsab\b|^ساب$/i],
  ['البلاد', /bilad|البلاد/i],
  ['الجزيرة', /jazira|الجزيرة/i],
  ['العربي', /\banb\b|العربي/i],
  ['السعودي الفرنسي', /\bbsf\b|fransi|الفرنسي/i],
  ['D360', /d360/i],
  ['الاستثمار', /\bsaib\b|الاستثمار/i],
  ['urpay', /urpay/i],
  ['تابي', /tabby|تابي/i],
  ['تمارا', /tamara|تمارا/i],
];
const BANK_WORDS = [
  ['الراجحي', /\brajhi\b|الراجحي/i],
  ['الأهلي', /\bsnb\b|\balahli\b|البنك الأهلي/i],
  ['الرياض', /riyad ?bank|بنك الرياض/i],
  ['الإنماء', /\balinma\b|مصرف الإنماء|بنك الإنماء/i],
  ['ساب', new RegExp('\\bsabb?\\b|(^|[^' + AR + '])ساب($|[^' + AR + '])', 'i')],
  ['البلاد', /\balbilad\b|بنك البلاد/i],
  ['الجزيرة', /\baljazira\b|بنك الجزيرة/i],
  ['العربي', /\banb\b|العربي الوطني/i],
  ['السعودي الفرنسي', /\bbsf\b|السعودي الفرنسي/i],
  ['الإمارات دبي الوطني', /emirates ?nbd|\benbd\b|الإمارات دبي الوطني/i],
  ['STC Bank', /stc ?bank|stc ?pay|اس تي سي باي/i],
  ['D360', /\bd360\b/i],
  ['الاستثمار', /\bsaib\b|بنك الاستثمار/i],
];
function bankFromSender(sender) {
  const s = String(sender || '').trim();
  if (!s) return '';
  for (const [name, re] of SENDERS) if (re.test(s)) return name;
  return '';
}
function detectBank(text) {
  for (const [name, re] of BANK_WORDS) if (re.test(text)) return name;
  return '';
}
// Banks send from names or short codes; a phone number or e-mail address is a person.
function isPersonSender(sender) {
  const s = String(sender || '').replace(/[\s()-]/g, '');
  return /^\+?\d{8,}$/.test(s) || /@/.test(s);
}

// ---- the whole message ----
const IGNORED = {
  otp: 'رمز تحقق — تم تجاهله',
  declined: 'عملية مرفوضة — تم تجاهلها',
  notice: 'تنبيه من البنك وليست عملية — تم تجاهلها',
  promo: 'رسالة عرض — تم تجاهلها',
  person: 'رسالة من شخص وليست من البنك — تم تجاهلها',
};
const DEFAULT_MERCHANT = { cash: 'صراف آلي', transfer: 'حوالة', salary: 'راتب', internal: 'بين حساباتي' };

// opts: { now: Date, rules: {merchant: category}, sender: 'AlRajhiBank' }
function parseSms(raw, opts) {
  opts = opts || {};
  const text = normalizeDigits(raw).trim();
  const out = { raw: String(raw).trim(), hash: hashText(raw), ok: false, warnings: [] };
  if (!text) { out.error = 'رسالة فارغة'; return out; }
  if (opts.sender && isPersonSender(opts.sender)) return Object.assign(out, { ignored: true, kind: 'person', error: IGNORED.person });
  const cls = classify(text);
  if (cls.kind !== 'txn') return Object.assign(out, { ignored: true, kind: cls.kind, error: IGNORED[cls.kind] });
  const amt = extractAmount(text);
  if (!amt) { out.error = 'لم أتعرف على المبلغ في هذه الرسالة'; out.kind = 'unknown'; return out; }
  const merchant = extractMerchant(text, cls.type);
  const date = extractDate(text, opts.now);
  const rule = normalizeMerchant(merchant);
  const ruled = rule && has(opts.rules, rule) ? opts.rules[rule] : null;
  const ruledKind = ruled && (CATEGORIES.find((c) => c.id === ruled) || {}).kind;
  // He marked this party as one of his own accounts (e.g. «STC BANK» top-ups): never spending or income.
  const type = ruled === 'internal' ? 'internal' : cls.type;
  let cat;
  if (ruled && ruledKind === type) cat = ruled; // e.g. transfers from his employer → «راتب»
  else if (type === 'internal') cat = 'internal';
  else if (type === 'income') cat = cls.sub === 'salary' ? 'salary' : cls.sub === 'refund' ? 'refund' : cls.sub === 'transfer_in' ? 'transfer_in' : 'income_other';
  else if (cls.sub === 'cash') cat = 'cash';
  else if (cls.sub === 'transfer') cat = 'transfers'; // a person's name says nothing about the category
  else cat = categorize(merchant, text, 'expense', opts.rules);
  if (cls.sub === 'bill' && cat === 'other') cat = 'bills';
  let amount = amt.amount;
  if (type === 'expense' && amt.fee) amount = Math.round((amount + amt.fee) * 100) / 100; // the bank fee is spending too
  if (amt.currency !== 'SAR') out.warnings.push('المبلغ بعملة ' + amt.currency + ' — عدّله إلى الريال إن لزم');
  if (date.guessed) out.warnings.push('لم أجد تاريخاً في الرسالة، استخدمت تاريخ اليوم');
  const bank = bankFromSender(opts.sender) || detectBank(text);
  Object.assign(out, {
    ok: true,
    kind: 'txn',
    type,
    amount,
    currency: amt.currency,
    fee: type === 'expense' ? amt.fee : 0,
    merchant: merchant || DEFAULT_MERCHANT[type === 'internal' ? 'internal' : cls.sub] || '',
    cat,
    date: date.date,
    method: extractMethod(text),
    bank,
    // high: bank wording and a known bank. medium: bank wording but the bank is unknown (e.g. pasted text).
    // low: no bank wording at all. Unattended iPhone messages below high wait for review.
    confidence: !cls.header ? 'low' : bank ? 'high' : 'medium',
  });
  return out;
}

// Whether a message that arrived with nobody looking (the iPhone link, the Android reader) becomes a transaction:
// 'add' — a bank transaction read with confidence; 'review' — money seems to have moved but something is unsure
// (unknown sender, no bank wording, a foreign currency), so it waits in «للمراجعة»; 'ignore' — not a transaction
// (OTP, promo, reminder, declined, a person's message, no amount). A missing date is fine: it arrived just now.
function acceptSms(text, opts) {
  const r = parseSms(text, opts);
  if (!r.ok) return { decision: 'ignore', reason: r.kind || 'unknown', r };
  return { decision: r.confidence === 'high' && r.currency === 'SAR' ? 'add' : 'review', r };
}

// Several messages pasted together: split on blank lines, or before a new "header" line.
function splitMessages(raw) {
  const t = String(raw || '').replace(/\r\n?/g, '\n').trim();
  if (!t) return [];
  let parts = t.split(/\n\s*\n+/);
  if (parts.length === 1) {
    // No blank lines: a new message starts at a header word («شراء», «Purchase»…) once the lines before it already
    // hold an amount. A piece left without any amount belongs to the message before it.
    const header = /^(شراء|سحب|حوالة|حواله|تحويل|إيداع|ايداع|استرداد|سداد|راتب|إضافة أموال|عملية|تم |عزيزي|POS|Purchase|Online Purchase|ATM|Refund|Deposit|Salary|Dear)/i;
    const hasAmount = (lines) => moneyIn(normalizeDigits(lines.join('\n'))).length > 0;
    const chunks = []; let cur = [];
    for (const l of t.split('\n')) {
      if (header.test(l.trim()) && cur.length && hasAmount(cur)) { chunks.push(cur); cur = []; }
      cur.push(l);
    }
    if (cur.length) chunks.push(cur);
    parts = [];
    for (const c of chunks) {
      if (parts.length && !hasAmount(c)) parts[parts.length - 1] += '\n' + c.join('\n');
      else parts.push(c.join('\n'));
    }
  }
  return parts.map((p) => p.trim()).filter(Boolean);
}

export { CATEGORIES, CATEGORY_KEYWORDS, parseSms, acceptSms, splitMessages, categorize, normalizeDigits, normalizeMerchant, hashText, extractDate, isoLocal, bankFromSender, isPersonSender };

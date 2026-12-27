// ===== ميزانيتي — الإصدار 3 =====
// v3 adds tracking: debts I owe, money owed to me, jamiyas, monthly commitments, goals, work expenses to be refunded,
// and a monthly surplus target that goes to paying debts.
// Model: every expense sits on a budget line (section → item, the same as the Excel sheet) and is paid from a wallet.
// Wallets marked "from salary" count against the month's budget; savings wallets are recorded but don't touch it.
(function () {
  'use strict';
  const CAT = Object.fromEntries(CATEGORIES.map((c) => [c.id, c]));
  const INC_CATS = CATEGORIES.filter((c) => c.kind === 'income');
  const LS_KEY = 'mizaniyati.v2';
  const LS_OLD = 'mizaniyati.v1';
  const TYPE_AR = { Needs: 'ضروريات', Wants: 'كماليات', Goals: 'أهداف', Safe: 'ادخار وأمان' };
  const SEC_ICON = { 'الجمعيات': '🔄', 'المنزل': '🏠', 'العائلة': '👨‍👩‍👧', 'شخصي': '👤', 'ادخار واستثمار': '📈', 'السعودية': '🏠', 'مصر': '🇪🇬', 'السيارة': '🚗', 'الترفيه': '☕', 'اشتراكات': '📺', 'أقساط': '🧾', 'سداد الديون': '💳', 'الاستثمارات': '📈', 'أخرى': '•' };
  const CUR_AR = { SAR: 'ر.س', EGP: 'ج.م' };
  const DEFAULT_WALLETS = [
    { id: 'bank', n: 'البنك', cur: 'SAR', open: 0, budget: true },
    { id: 'cash', n: 'كاش', cur: 'SAR', open: 0, budget: true },
    { id: 'savings', n: 'مدخرات سابقة', cur: 'EGP', open: 0, budget: false },
  ];
  const METHODS = ['', 'مدى', 'مدى · Apple Pay', 'فيزا', 'فيزا · Apple Pay', 'ماستركارد', 'STC Pay', 'نقداً', 'تحويل بنكي', 'أخرى'];

  function defaultProfile() {
    return {
      v: 2, startDay: 1, digits: 'latn', earlySalary: true, rules: {}, lineRules: {},
      rates: { EGP: PLAN_EGP_RATE }, planIncome: PLAN_INCOME,
      lines: PLAN_LINES.map((l) => ({ ...l })), wallets: DEFAULT_WALLETS.map((w) => ({ ...w })),
      debts: [], jams: [], bills: [], goals: [], paid: {}, dist: {}, surplus: 0, surplusDebt: '', meSec: 'شخصي',
    };
  }
  // Brings a v1 (or partial) profile up to v2 without losing anything the user set.
  function ensureProfile(p) {
    const d = defaultProfile();
    const out = { ...d, ...(p || {}) };
    if (!p || !Array.isArray(p.lines) || !p.lines.length) {
      const over = (p && p.plan) || {};
      out.lines = d.lines.map((l) => (over[l.k] != null ? { ...l, p: over[l.k], pe: undefined, cur: l.cur === 'EGP' && over[l.k] ? 'SAR' : l.cur } : l));
    }
    if (!p || !Array.isArray(p.wallets) || !p.wallets.length) out.wallets = d.wallets;
    if (!out.rates || !out.rates.EGP) out.rates = { EGP: (p && p.egpRate) || PLAN_EGP_RATE };
    if (out.planIncome == null) out.planIncome = PLAN_INCOME;
    for (const k of ['debts', 'jams', 'bills', 'goals']) if (!Array.isArray(out[k])) out[k] = [];
    for (const k of ['paid', 'dist']) if (!out[k] || typeof out[k] !== 'object') out[k] = {};
    out.v = 3;
    return out;
  }

  const state = {
    profile: defaultProfile(),
    months: {},
    mode: 'connecting',
    tab: 'home',
    offset: 0,
    txFilter: { q: '', type: '', line: '', wallet: '' },
    addMode: 'manual',
    parsed: [],
    draft: null,
    editing: null,
    confirmClear: false,
    confirmLine: null,
    newLine: null,
  };

  // ---------- helpers ----------
  const $ = (s, r = document) => r.querySelector(s);
  const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
  const iso = (d) => isoLocal(d);
  const monthKey = (isoStr) => isoStr.slice(0, 7);
  const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
  const loc = () => (state.profile.digits === 'arab' ? 'ar-SA-u-nu-arab-ca-gregory' : 'ar-SA-u-nu-latn-ca-gregory');
  function fmt(n, dec) {
    const d = dec ?? (Math.abs(n) < 1000 && n % 1 ? 2 : 0);
    return new Intl.NumberFormat(loc(), { minimumFractionDigits: d, maximumFractionDigits: d }).format(n);
  }
  const money = (n, dec) => fmt(n, dec) + ' <span class="cur">ر.س</span>';
  const moneyTxt = (n, dec) => fmt(n, dec) + ' ر.س';
  const curTxt = (n, cur, dec) => fmt(n, dec) + ' ' + CUR_AR[cur || 'SAR'];
  function fmtDate(d, opts) { return new Intl.DateTimeFormat(loc(), opts).format(d); }
  const parseIso = (s) => { const [a, b] = s.split('T'); const [y, m, d] = a.split('-').map(Number); const [hh, mi] = (b || '00:00').split(':').map(Number); return new Date(y, m - 1, d, hh, mi); };
  const toNum = (v) => { const n = parseFloat(normalizeDigits(v).replace(/,/g, '')); return isFinite(n) ? n : NaN; };
  const r2 = (n) => Math.round(n * 100) / 100;
  let toastTimer;
  function toast(msg) {
    const el = $('#toast'); el.textContent = msg; el.hidden = false;
    clearTimeout(toastTimer); toastTimer = setTimeout(() => (el.hidden = true), 2600);
  }

  // ---------- storage (local, or the account store when running inside Claude) ----------
  const Store = {
    db: null, uid: null, busy: {}, pending: {},
    loadLocal() {
      try {
        let raw = localStorage.getItem(LS_KEY);
        if (!raw) {
          // First run of v2: copy the v1 data. The v1 copy stays untouched as a backup.
          const old = localStorage.getItem(LS_OLD);
          if (old) { raw = old; state.migrated = true; }
        }
        if (raw) { const d = JSON.parse(raw); state.profile = ensureProfile(d.profile); state.months = d.months || {}; }
        if (state.migrated) this.saveLocal();
      } catch (e) { /* storage blocked: keep defaults */ }
    },
    saveLocal() {
      try { localStorage.setItem(LS_KEY, JSON.stringify({ profile: state.profile, months: state.months })); } catch (e) { /* ignore */ }
    },
    async init() {
      this.loadLocal();
      let db = null, user = null;
      try {
        if (window.claude && window.claude.use) [db, user] = await Promise.all([window.claude.use('db'), window.claude.use('user')]);
      } catch (e) { /* fall back to local */ }
      let id = null;
      if (db && user) { try { id = await user.id(); } catch (e) { id = null; } }
      if (!db || !id) { state.mode = 'local'; render(); return; }
      this.db = db; this.uid = id;
      const profRef = this.profileRef();
      let gotProfile = false, gotMonths = false;
      const localMonths = state.months;
      const ready = () => {
        if (!gotProfile || !gotMonths || state.mode === 'cloud' || state.mode === 'local') return;
        clearTimeout(this.timer);
        state.mode = 'cloud';
        if (!Object.keys(state.months).length && Object.keys(localMonths).length) {
          state.months = localMonths;
          Object.keys(localMonths).forEach((k) => this.saveMonth(k));
        }
        render();
      };
      this.timer = setTimeout(() => { if (state.mode !== 'cloud') this.fallback(); }, 12000);
      profRef.onSnapshot((snap) => {
        gotProfile = true;
        state.profile = ensureProfile(snap.exists ? snap.data() : null);
        if (state.mode === 'cloud') render(); else ready();
      }, () => this.fallback());
      profRef.collection('months').onSnapshot((snap) => {
        gotMonths = true;
        const m = {};
        snap.docs.forEach((doc) => { const d = doc.data(); if (d && Array.isArray(d.txns)) m[doc.id] = d.txns; });
        state.months = m;
        if (state.mode === 'cloud') render(); else ready();
      }, () => this.fallback());
    },
    profileRef() { return this.db.doc('data/users/' + this.uid + '/profile'); },
    fallback() {
      if (state.mode === 'local') return;
      const wasCloud = state.mode === 'cloud';
      state.mode = 'local'; this.db = null; if (!wasCloud) this.loadLocal(); else this.saveLocal(); render();
      toast('تعذّر الاتصال بالحفظ السحابي — البيانات تُحفظ على هذا الجهاز');
    },
    write(path, getData) {
      if (state.mode !== 'cloud') { this.saveLocal(); return; }
      this.pending[path] = getData;
      if (!this.busy[path]) this.flush(path);
    },
    async flush(path) {
      this.busy[path] = true;
      while (this.pending[path]) {
        const get = this.pending[path]; this.pending[path] = null;
        const data = get();
        const ref = path === 'profile' ? this.profileRef() : this.profileRef().collection('months').doc(path);
        let tries = 0;
        for (;;) {
          try { if (data === null) await ref.delete(); else await ref.set(data); break; }
          catch (e) {
            if (e && e.code === 'unavailable' && tries++ < 1) { await new Promise((r) => setTimeout(r, 600 + Math.random() * 800)); continue; }
            if (e && e.code === 'quota_exceeded') toast('امتلأت مساحة الحفظ — صدّر بياناتك واحذف القديم');
            else { this.busy[path] = false; this.saveLocal(); this.fallback(); return; }
            break;
          }
        }
      }
      this.busy[path] = false;
    },
    saveMonth(key) { this.write(key, () => (state.months[key] && state.months[key].length ? { txns: state.months[key] } : null)); },
    saveProfile() { this.write('profile', () => JSON.parse(JSON.stringify(state.profile))); },
  };

  // ---------- profile lookups ----------
  const rate = () => (state.profile.rates && state.profile.rates.EGP) || PLAN_EGP_RATE;
  const toSar = (amount, cur) => (cur === 'EGP' ? amount / rate() : amount);
  const fromSar = (sar, cur) => (cur === 'EGP' ? sar * rate() : sar);
  let lineCache = null, lineCacheFor = null;
  function LINE() {
    if (lineCacheFor !== state.profile.lines) { lineCache = Object.fromEntries(state.profile.lines.map((l) => [l.k, l])); lineCacheFor = state.profile.lines; }
    return lineCache;
  }
  const sections = () => [...new Set(state.profile.lines.map((l) => l.s))];
  const secIcon = (s) => SEC_ICON[s] || (state.profile.secIcons || {})[s] || (s === state.profile.meSec ? '👤' : '📁');
  // A line can apply every N months (e.g. a cost shared month-by-month with family): it plans 0 in the off months.
  // …or only in one month (a one-off planned cost).
  const onMonth = (x, pk) => (x.only ? x.only === pk : !(x.every > 1 && x.from) || (((ymDiff(x.from, pk) % x.every) + x.every) % x.every === 0));
  const planOf = (l, pk) => (onMonth(l, pk || periodKey(periodAt(state.offset))) ? (l.cur === 'EGP' && l.pe != null ? l.pe / rate() : l.p || 0) : 0);
  const planTotal = () => state.profile.lines.reduce((a, l) => a + planOf(l), 0);
  const walletById = (id) => state.profile.wallets.find((w) => w.id === id) || state.profile.wallets[0];
  // Credit-card purchases go to the card wallet (its spending adds to the card's debt, not taken from cash).
  const CARD_RX = /فيزا|ائتمان|credit|visa|master/i;
  const cardWallet = () => state.profile.wallets.find((w) => w.card);
  const walletOf = (t) => walletById(t.wallet || (t.method === 'نقداً' ? 'cash' : cardWallet() && CARD_RX.test(t.method || '') && !/مدى|mada/i.test(t.method || '') ? cardWallet().id : 'bank'));
  const inBudget = (t) => walletOf(t).budget !== false;
  const isRefund = (t) => t.type === 'income' && t.cat === 'refund';

  // Same rules used to fill the Excel sheet; '' means the user picks the line.
  function lineFor(t) {
    if (t.type !== 'expense') return '';
    const L = LINE(), pick = (...ks) => ks.find((k) => L[k]) || '';
    // Several sections can hold a line with the same name (علاج، ملابس…): prefer the user's own section.
    const byName = (re) => {
      const c = state.profile.lines.filter((x) => re.test(x.n));
      const l = c.find((x) => x.s === (state.profile.meSec || 'شخصي')) || c[0];
      return l ? l.k : '';
    };
    const m = (t.merchant || '').toLowerCase(), note = t.note || '', cat = t.cat, amt = t.amount;
    const nm = normalizeMerchant(t.merchant || ''), lr = state.profile.lineRules || {};
    if (nm && lr[nm] !== undefined && (lr[nm] === '' || L[lr[nm]])) return lr[nm];
    if (/تذكرة طيران|تذكره طيران|تذاكر/.test(note)) return byName(/تذكر/) || pick('أخرى - طوارئ وغير متوقع');
    if (/ديون|دين/.test(note)) return pick('سداد الديون - رد ديون');
    if (/قسط السيار[ةه]/.test(note) || /\bjebi\b/.test(m)) return byName(/قسط السيار/);
    if (/صيان[ةه]/.test(m + ' ' + note) && /باب|بيت|منزل|شق[ةه]/.test(m + ' ' + note)) return byName(/صيان[ةه] (لل)?(بيت|منزل)|صيانة المنزل/);
    if (/tabby|تابي/.test(m)) return byName(/^تابي/) || byName(/تقسيط/);
    if (/tamara|تمارا/.test(m)) return byName(/^تمارا/) || byName(/تقسيط/);
    if (/perplexity/.test(m)) return byName(/preplex|perplexity/i) || byName(/اشتراكات|المواقع/);
    if (cat === 'subscriptions') return byName(/المواقع|الاشتراكات الرقمية/);
    if (/الكهرباء|كهرباء|\bsec\b/.test(m)) return byName(/الكهرباء/);
    if (/المياه|مياه|\bnwc\b/.test(m)) return byName(/المياه|الكهرباء والماء/);
    if (/^stc\b/.test(m.trim()) && cat === 'bills') return byName(/فاتورة (ال)?جوال/);
    if (cat === 'fuel') return byName(/^بنزين/);
    if (/باركن|parking|مواقف/.test(m)) return byName(/الموقف|مواقف/);
    if (/بلايستيشن|playstation/.test(m)) return byName(/تمشي/);
    if (/baskin|حلويات|حلوى/.test(m)) return byName(/حلويات/);
    if (cat === 'coffee') return byName(/كوفي/);
    if (cat === 'restaurants' || cat === 'delivery') return byName(/^مطاعم/);
    if (cat === 'groceries' || /\bmeed\b/.test(m)) return byName(/المقاضي الشهرية/);
    if (cat === 'health') return byName(/^علاج/);
    if ((cat === 'transport' || cat === 'personal') && amt < 100) return byName(/^مصروف جيب$/);
    if (cat === 'other' && amt < 20) return byName(/^مصروف جيب$/);
    if (cat === 'car' && amt < 50) return byName(/غسيل/);
    if (cat === 'entertainment') return byName(/تمشي/);
    if (cat === 'shopping' || cat === 'personal') return byName(/^ملابس/);
    return '';
  }
  // Learns from the user's own choices: the line they picked before for the same merchant, the line of a commitment
  // with the same amount, a recurring amount they always file the same way — then falls back to keyword rules.
  const GENERIC = /^(حوال[ةه]|تحويل|transfer|تسوق|شراء|سحب|مدى|فيزا)?$/;
  let hist = null;
  function history() {
    if (hist) return hist;
    const byM = {}, byAmt = {};
    for (const t of expand(realTxns())) {
      if (t.type !== 'expense' || t.part || !t.line || !LINE()[t.line]) continue;
      const nm = normalizeMerchant(t.merchant || '');
      if (!GENERIC.test(nm)) { const m = (byM[nm] = byM[nm] || {}); m[t.line] = (m[t.line] || 0) + 1; }
      if (t.amount >= 50) { const a = (byAmt[t.amount.toFixed(2)] = byAmt[t.amount.toFixed(2)] || {}); a[t.line] = (a[t.line] || 0) + 1; }
    }
    return (hist = { byM, byAmt });
  }
  const topOf = (m, min) => { let best = '', n = 0; for (const [k, c] of Object.entries(m || {})) if (c > n) { best = k; n = c; } return n >= (min || 1) ? best : ''; };
  function predictLine(t) {
    if (t.type !== 'expense') return '';
    const nm = normalizeMerchant(t.merchant || ''), lr = state.profile.lineRules || {};
    if (nm && lr[nm] !== undefined && (lr[nm] === '' || LINE()[lr[nm]])) return lr[nm];
    const H = history();
    if (nm && !GENERIC.test(nm)) { const k = topOf(H.byM[nm]); if (k) return k; }
    // Same amount as a monthly commitment (installments, jamiyas, fixed transfers).
    for (const b of [...(state.profile.bills || []), ...(state.profile.jams || []).map((j) => ({ amount: j.monthly, cur: j.cur, line: j.line }))]) {
      if (!b.line || !LINE()[b.line]) continue;
      const sar = toSar(b.amount, b.cur);
      if (Math.abs(t.amount - sar) <= Math.max(1, sar * 0.01)) return b.line;
    }
    const k = topOf(H.byAmt[(t.amount || 0).toFixed(2)], 2);
    if (k) return k;
    return lineFor(t);
  }
  const lineOf = (t) => (t.line !== undefined && (t.line === '' || LINE()[t.line]) ? t.line : predictLine(t));
  const lineName = (k) => (LINE()[k] ? LINE()[k].n : '');
  // A split transaction (one bank transfer covering several lines) counts as one part per line;
  // whatever isn't split yet stays as an unassigned part. Totals, commitments, debts and the export use parts.
  const isSplit = (t) => Array.isArray(t.splits) && t.splits.length > 0;
  function partsOf(t) {
    if (!isSplit(t)) return [t];
    const total = t.orig ?? t.amount, k = total ? t.amount / total : 1;
    const out = t.splits.map((sp, i) => ({ ...t, splits: undefined, id: t.id + '#' + i, line: sp.line || '', orig: sp.amt, amount: r2(sp.amt * k), note: sp.note || t.note, part: true }));
    const rest = r2(total - t.splits.reduce((a, sp) => a + sp.amt, 0));
    if (rest > 0.009) out.push({ ...t, splits: undefined, id: t.id + '#r', line: '', orig: rest, amount: r2(rest * k), part: true });
    return out;
  }
  const expand = (list) => list.flatMap(partsOf);
  // Money to get back on an expense — all of it or a share, from the company or a person. Each amount received
  // is recorded as an income transaction; deleting that income makes the amount pending again.
  function reimbOf(t) {
    if (!t.reimb || t.type !== 'expense') return null;
    const total = t.orig ?? t.amount;
    const r = t.reimb === true ? { from: 'الشركة', amt: total } : t.reimb;
    const ids = new Set(realTxns().map((x) => x.id));
    const got = (t.reimbGot || []).filter((g) => !g.tx || ids.has(g.tx)).reduce((a, g) => a + g.a, 0);
    return { from: r.from || 'الشركة', amt: r.amt, got, left: Math.max(0, r2(r.amt - got)) };
  }
  const reimbNames = () => [...new Set(['الشركة', ...realTxns().map((t) => t.reimb && t.reimb.from).filter(Boolean), ...(state.profile.debts || []).map((x) => x.name.replace(/\s*\(.*\)$/, ''))])];
  const xferFields = (pre, on, to, from) => `<label class="check"><input type="checkbox" id="${pre}-xfer" ${on ? 'checked' : ''}> تحويل بين حساباتي أو سداد بطاقة (مش مصروف)</label>
      ${on ? `<div class="field"><label for="${pre}-to">إلى</label><select id="${pre}-to">${state.profile.wallets.filter((w) => w.id !== from).map((w) => `<option value="${esc(w.id)}" ${to === w.id ? 'selected' : ''}>${esc(w.n)}</option>`).join('')}</select></div>` : ''}`;
  const reimbFields = (pre, on, from, amt, cur) => `<label class="check"><input type="checkbox" id="${pre}-reimb" ${on ? 'checked' : ''}> سيُسترد هذا المبلغ أو جزء منه</label>
      ${on ? `<div class="row2 reimbbox"><div class="field"><label for="${pre}-rfrom">من؟</label><input id="${pre}-rfrom" type="text" dir="auto" list="${pre}-rnames" value="${esc(from || '')}" placeholder="الشركة، صديق…"><datalist id="${pre}-rnames">${reimbNames().map((n) => `<option value="${esc(n)}"></option>`).join('')}</datalist></div>
        <div class="field"><label for="${pre}-ramt">المبلغ المسترد (${CUR_AR[cur || 'SAR']})</label><input id="${pre}-ramt" type="text" inputmode="decimal" value="${amt ? esc(amt) : ''}" placeholder="كامل المبلغ"></div></div>` : ''}`;
  const lineSelect = (sel, attrs, withSections) => `<select ${attrs}>${withSections ? '<option value="">كل البنود</option><option value="__none" ' + (sel === '__none' ? 'selected' : '') + '>⚠ بدون بند</option>' : '<option value="">— بدون بند —</option>'}${sections().map((sec) => `<optgroup label="${esc(secIcon(sec) + ' ' + sec)}">${withSections ? `<option value="sec:${esc(sec)}" ${sel === 'sec:' + sec ? 'selected' : ''}>كل ${esc(sec)}</option>` : ''}${state.profile.lines.filter((l) => l.s === sec).map((l) => `<option value="${esc(l.k)}" ${l.k === sel ? 'selected' : ''}>${esc(l.n)}</option>`).join('')}</optgroup>`).join('')}</select>`;

  // ---------- data ops ----------
  const realTxns = () => Object.values(state.months).flat();
  const isSample = () => realTxns().length === 0;
  let sampleCache = null;
  function allTxns() {
    const r = realTxns();
    if (r.length) return r;
    return sampleCache || (sampleCache = makeSamples());
  }
  function addTxns(list) {
    const touched = new Set();
    for (const t0 of list) {
      const t = autoBudgetMonth(t0);
      const k = monthKey(t.date);
      (state.months[k] = state.months[k] || []).push(t);
      touched.add(k);
    }
    touched.forEach((k) => { state.months[k].sort((a, b) => (a.date < b.date ? -1 : 1)); Store.saveMonth(k); });
    if (state.mode !== 'cloud') Store.saveLocal();
  }
  function findTxn(id) {
    for (const [k, arr] of Object.entries(state.months)) { const i = arr.findIndex((t) => t.id === id); if (i >= 0) return { k, i }; }
    return null;
  }
  function updateTxn(id, patch) {
    const f = findTxn(id); if (!f) return;
    const t = { ...state.months[f.k][f.i], ...patch };
    const nk = monthKey(t.date);
    if (nk === f.k) { state.months[f.k] = state.months[f.k].slice(); state.months[f.k][f.i] = t; Store.saveMonth(f.k); }
    else {
      state.months[f.k] = state.months[f.k].filter((x) => x.id !== id); Store.saveMonth(f.k);
      (state.months[nk] = state.months[nk] || []).push(t); state.months[nk].sort((a, b) => (a.date < b.date ? -1 : 1)); Store.saveMonth(nk);
    }
    if (state.mode !== 'cloud') Store.saveLocal();
  }
  function deleteTxn(id) {
    const f = findTxn(id); if (!f) return;
    state.months[f.k] = state.months[f.k].filter((x) => x.id !== id);
    Store.saveMonth(f.k);
    if (state.mode !== 'cloud') Store.saveLocal();
  }
  function setProfile(patch) { state.profile = { ...state.profile, ...patch }; Store.saveProfile(); if (state.mode !== 'cloud') Store.saveLocal(); }
  function knownHashes() { return new Set(realTxns().map((t) => t.hash).filter(Boolean)); }

  // ---------- Android app (APK): reads bank SMS from the inbox through a native bridge ----------
  const Native = window.MizaniyatiAndroid || null;
  const nativeSmsOn = () => { try { return !!(Native && Native.hasSmsPermission()); } catch (e) { return false; } };
  const TXN_WORDS = /(شراء|سحب|حوالة|حواله|تحويل|إيداع|ايداع|راتب|استرداد|مسترد|سداد|خصم من|مدين|دائن|Purchase|POS|Withdraw|Transfer|Deposit|Salary|Refund|Payment|debited|credited)/i;
  const PROMO_WORDS = /(عرض|عروض|اربح|فرصة|احصل على|سارع|offer|promo|\bwin\b|cashback|كاش باك|\d\s?%|٪)/i;
  function smsSyncFrom() { return state.profile.smsSince || periodAt(-2).start.getTime(); }
  function smsToTxn(r, extra) {
    return { id: uid(), type: r.type, amount: r.amount, cur: 'SAR', orig: r.amount, cat: r.cat, merchant: (r.merchant || '').trim(), date: r.date, method: r.method || '', wallet: 'bank',
      note: r.currency !== 'SAR' ? 'المبلغ بعملة ' + r.currency : '', source: 'sms', hash: r.hash, raw: r.raw.slice(0, 600), bank: r.bank || '', ...(extra || {}) };
  }
  function syncSms(since) {
    if (!nativeSmsOn()) return 0;
    let msgs = [];
    try { msgs = JSON.parse(Native.readSms(String(since ?? smsSyncFrom()))) || []; } catch (e) { msgs = []; }
    const hashes = knownHashes(), add = [];
    let last = state.profile.smsSince || 0;
    for (const m of msgs) {
      last = Math.max(last, m.date + 1);
      // Bank senders are names (AlRajhiBank, SNB-AlAhli…) or short codes; full phone numbers are personal chats.
      if (/^\+?\d{8,}$/.test(String(m.address || '').replace(/[\s-]/g, ''))) continue;
      if (!TXN_WORDS.test(m.body) || PROMO_WORDS.test(m.body)) continue;
      const r = parseSms(m.body, { rules: state.profile.rules, now: new Date(m.date) });
      if (!r.ok || hashes.has(r.hash)) continue;
      hashes.add(r.hash);
      add.push(smsToTxn(r, { bank: r.bank || m.address || '' }));
    }
    if (add.length) addTxns(add);
    setProfile({ smsSince: Math.max(last, state.profile.smsSince || 0), smsSyncedAt: Date.now() });
    if (add.length) toast('أُضيفت ' + fmt(add.length, 0) + (add.length === 1 ? ' عملية' : ' عمليات') + ' من رسائل البنك');
    render();
    return add.length;
  }
  window.onSmsPermission = (granted) => {
    if (granted) { const n = syncSms(); if (!n) toast('تم التفعيل — لا توجد رسائل بنك جديدة'); }
    else { toast('لم يتم منح صلاحية قراءة الرسائل'); render(); }
  };
  window.mizaniyatiResume = () => { if (nativeSmsOn()) syncSms(); };
  window.mizaniyatiShare = (text) => {
    state.tab = 'add'; state.addMode = 'sms'; render();
    $('#sms-in').value = String(text || ''); doParse();
  };

  // ---------- periods ----------
  function startDay() { return Math.min(28, Math.max(1, state.profile.startDay || 1)); }
  function periodAt(offset) {
    const S = startDay(), now = new Date();
    let y = now.getFullYear(), m = now.getMonth();
    if (now.getDate() < S) m -= 1;
    const start = new Date(y, m + offset, S), end = new Date(y, m + offset + 1, S);
    return { start, end, s: iso(start), e: iso(end), days: Math.round((end - start) / 86400000) };
  }
  function periodOfDate(isoStr) {
    const S = startDay(), d = parseIso(isoStr);
    let y = d.getFullYear(), m = d.getMonth();
    if (d.getDate() < S) m -= 1;
    const start = new Date(y, m, S), end = new Date(y, m + 1, S);
    return { start, end, s: iso(start), e: iso(end), days: Math.round((end - start) / 86400000) };
  }
  function periodLabel(p) {
    const last = new Date(p.end.getTime() - 86400000);
    const name = fmtDate(last, { month: 'long', year: 'numeric' });
    if (startDay() === 1) return name;
    return name + ' · ' + fmtDate(p.start, { day: 'numeric', month: 'short' }) + ' – ' + fmtDate(last, { day: 'numeric', month: 'short' });
  }
  // A transaction counts in its date's period unless it carries a budget month (bm = 'YYYY-MM' of that period's start).
  // A period is named after the month it pays for: the month its last day falls in (salary-to-salary months).
  const periodKey = (p) => iso(new Date(p.end.getTime() - 86400000)).slice(0, 7);
  const inPeriod = (p) => { const k = periodKey(p); return allTxns().filter((t) => (t.bm ? t.bm === k : t.date >= p.s && t.date < p.e)); };
  // Salary that lands in the last days of a period pays for the next one.
  function autoBudgetMonth(t) {
    if (t.bm !== undefined || t.type !== 'income' || t.cat !== 'salary' || state.profile.earlySalary === false) return t;
    const p = periodOfDate(t.date);
    const daysLeft = (p.end - parseIso(t.date)) / 86400000;
    return daysLeft <= (state.profile.earlySalaryDays || 7) ? { ...t, bm: periodKey(periodOfDate(p.e)) } : t;
  }
  function elapsed(p) {
    const now = new Date();
    if (now >= p.end) return { frac: 1, daysGone: p.days, daysLeft: 0, current: false };
    if (now < p.start) return { frac: 0, daysGone: 0, daysLeft: p.days, current: false, future: true };
    const daysGone = Math.floor((now - p.start) / 86400000) + 1;
    return { frac: (now - p.start) / (p.end - p.start), daysGone, daysLeft: p.days - daysGone + 1, current: true };
  }
  // Money for one period: what came in, what went out from salary wallets, and what was paid from savings.
  function totals(list) {
    let income = 0, spent = 0, savings = 0, savingsEgp = 0;
    const byLine = {}, bySec = {}; let unassigned = 0;
    for (const t of expand(list)) {
      if (t.xfer) continue; // moving money between my own accounts, paying the card, collecting a loan: not income or spending
      const budget = inBudget(t);
      if (t.type === 'income') {
        if (!budget) continue;
        if (isRefund(t)) { spent -= t.amount; const k = lineOf(t); if (k) { byLine[k] = (byLine[k] || 0) - t.amount; const s = LINE()[k].s; bySec[s] = (bySec[s] || 0) - t.amount; } }
        else income += t.amount;
        continue;
      }
      if (!budget) { savings += t.amount; savingsEgp += t.cur === 'EGP' ? t.orig : fromSar(t.amount, 'EGP'); continue; }
      spent += t.amount;
      const k = lineOf(t);
      if (k) { byLine[k] = (byLine[k] || 0) + t.amount; const s = LINE()[k].s; bySec[s] = (bySec[s] || 0) + t.amount; }
      else unassigned += t.amount;
    }
    return { income, spent, savings, savingsEgp, byLine, bySec, unassigned };
  }
  const baseIncome = (tt) => tt.income || state.profile.planIncome || 0;

  // ---------- sample data (shown only while there is no real data) ----------
  function makeSamples() {
    let seed = 7; const rnd = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    const plan = [
      ['groceries', 'بنده', 6, 90, 420], ['restaurants', 'البيك', 5, 28, 75], ['coffee', 'بارنز', 9, 12, 32], ['fuel', 'الدريس', 4, 90, 150],
      ['shopping', 'أمازون', 2, 90, 480], ['health', 'صيدلية النهدي', 2, 40, 180], ['entertainment', 'VOX Cinemas', 1, 110, 220],
    ];
    const out = [];
    for (let off = -2; off <= 0; off++) {
      const p = periodAt(off);
      const lim = off === 0 ? Math.max(1, elapsed(p).daysGone) : p.days;
      for (const [cat, merchant, n, lo, hi] of plan) {
        for (let i = 0; i < n; i++) {
          const day = Math.floor(rnd() * lim);
          const d = new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate() + day, 8 + Math.floor(rnd() * 14), Math.floor(rnd() * 60));
          const amount = r2(lo + rnd() * (hi - lo));
          out.push({ id: 's' + out.length, type: 'expense', amount, cur: 'SAR', orig: amount, cat, merchant, date: iso(d), method: 'مدى', wallet: 'bank', source: 'sms', sample: true });
        }
      }
      out.push({ id: 's' + out.length, type: 'income', amount: 10000, cur: 'SAR', orig: 10000, cat: 'salary', merchant: 'راتب', date: iso(new Date(p.start.getTime() + 5 * 86400000)), wallet: 'bank', source: 'sms', sample: true });
    }
    return out.sort((a, b) => (a.date < b.date ? -1 : 1));
  }

  // ---------- rendering ----------
  function render() {
    hist = null;
    renderHeader();
    document.body.classList.toggle('simple', isSimple());
    document.querySelectorAll('section[data-tab]').forEach((s) => (s.hidden = s.dataset.tab !== state.tab));
    document.querySelectorAll('nav.tabs button, .top [data-go]').forEach((b) => b.setAttribute('aria-current', b.dataset.go === state.tab ? 'page' : 'false'));
    const fn = { home: isSimple() ? renderSimpleHome : renderHome, txns: renderTxns, add: renderAdd, reports: renderPlan, track: renderTrack, settings: renderSettings, more: renderMore }[state.tab];
    fn($('section[data-tab="' + state.tab + '"]'));
    renderSheet();
  }

  function renderHeader() {
    const hijri = new Intl.DateTimeFormat('ar-SA-u-ca-islamic-umalqura-nu-' + (state.profile.digits === 'arab' ? 'arab' : 'latn'), { day: 'numeric', month: 'long', year: 'numeric' }).format(new Date());
    $('#hijri').textContent = hijri;
    $('#storechip').textContent = state.mode === 'cloud' ? 'محفوظ في حسابك' : state.mode === 'local' ? 'محفوظ على هذا الجهاز' : 'جارِ التحميل…';
  }

  function periodBar() {
    const p = periodAt(state.offset);
    return `<div class="period">
      <button class="iconbtn" data-act="prev" aria-label="الشهر السابق">›</button>
      <div class="label">${esc(periodLabel(p))}${state.offset ? ' <button class="link small" data-act="today">العودة لهذا الشهر</button>' : ''}</div>
      <button class="iconbtn" data-act="next" aria-label="الشهر التالي" ${state.offset >= 3 ? 'disabled' : ''}>‹</button>
    </div>`;
  }

  function banners() {
    let h = '';
    if (state.migrated) h += `<div class="banner sample"><span><b>تم الانتقال للإصدار الجديد.</b> نُقلت كل عملياتك، ونسخة الإصدار القديم باقية على جهازك كما هي.</span><button class="btn ghost" data-act="dismiss-migrated" style="padding:6px 12px">تمام</button></div>`;
    if (isSample()) h += `<div class="banner sample"><span><b>هذه بيانات توضيحية</b>. ستختفي عند إضافة أول عملية لك.</span><button class="btn" data-go="add" style="padding:8px 14px">أضف أول عملية</button></div>`;
    if (Native && !nativeSmsOn()) h += `<div class="banner sample"><span><b>فعّل قراءة رسائل البنك تلقائياً</b> ليسجّل التطبيق عملياتك بنفسه.</span><button class="btn" data-act="sms-enable" style="padding:8px 14px">تفعيل</button></div>`;
    return h;
  }

  function amountHtml(t) {
    const sign = t.type === 'income' ? '+' : '';
    const egp = t.cur === 'EGP' ? `<span class="src">${sign}${curTxt(t.orig, 'EGP', 0)}</span>` : '';
    return `<span class="a ${t.type === 'income' ? 'in' : ''}">${sign}${fmt(t.amount)}</span>${egp}`;
  }
  function txRow(t) {
    const k = lineOf(t), L = LINE()[k], w = walletOf(t);
    if (isSplit(t)) return splitRow(t);
    const icon = t.xfer ? '↔' : t.type === 'income' ? (CAT[t.cat] || CAT.income_other).icon : L ? secIcon(L.s) : '❔';
    const title = t.merchant || (t.xfer && t.to ? 'تحويل إلى ' + walletById(t.to).n : L ? L.n : t.type === 'income' ? (CAT[t.cat] || CAT.income_other).name : 'بدون وصف');
    const sub = [t.xfer ? '↔ تحويل' : t.type === 'income' ? (CAT[t.cat] || CAT.income_other).name : L ? (t.line === undefined ? '✨ ' : '') + L.s + ' › ' + L.n : '⚠ بدون بند', fmtDate(parseIso(t.date), { hour: 'numeric', minute: '2-digit' }), w.n].filter(Boolean).join(' · ');
    return `<button class="tx ${w.budget === false ? 'saving' : ''}" data-edit="${esc(t.id)}">
      <span class="ic" aria-hidden="true">${icon}</span>
      <span style="min-width:0"><span class="t1" style="display:block">${esc(title)}</span><span class="t2" style="display:block">${esc(sub)}</span></span>
      <span>${amountHtml(t)}${w.budget === false ? '<span class="src">من المدخرات</span>' : ''}</span>
    </button>`;
  }

  function splitRow(t) {
    const ps = partsOf(t), w = walletOf(t), named = ps.filter((x) => x.line).map((x) => lineName(x.line));
    const rest = ps.find((x) => !x.line);
    return `<button class="tx ${w.budget === false ? 'saving' : ''}" data-edit="${esc(t.id)}">
      <span class="ic" aria-hidden="true">🔀</span>
      <span style="min-width:0"><span class="t1" style="display:block">${esc(t.merchant || 'عملية مقسّمة')}</span><span class="t2" style="display:block">مقسّمة على ${fmt(named.length, 0)} بنود: ${esc(named.slice(0, 3).join('، '))}${named.length > 3 ? '…' : ''}${rest ? ' · ⚠ باقي ' + amtCur(rest.orig, t.cur) : ''} · ${esc(w.n)}</span></span>
      <span>${amountHtml(t)}${w.budget === false ? '<span class="src">من المدخرات</span>' : ''}</span>
    </button>`;
  }

  function sectionBars(tt, limit) {
    const rows = Object.entries(tt.bySec).sort((a, b) => b[1] - a[1]);
    if (tt.unassigned) rows.push(['__none', tt.unassigned]);
    if (!rows.length) return '<div class="empty">لا توجد مصروفات في هذا الشهر</div>';
    const plans = {}; state.profile.lines.forEach((l) => (plans[l.s] = (plans[l.s] || 0) + planOf(l)));
    const max = Math.max(...rows.map((r) => Math.max(r[1], plans[r[0]] || 0)));
    return '<div class="cats">' + rows.slice(0, limit || rows.length).map(([s, v]) => {
      const p = plans[s] || 0, over = p && v > p;
      return `<button class="catrow plain" data-filter-line="${s === '__none' ? '__none' : 'sec:' + esc(s)}"><span class="ic" aria-hidden="true">${s === '__none' ? '❔' : secIcon(s)}</span><span class="nm">${s === '__none' ? 'بدون بند' : esc(s)}</span><span class="amt ${over ? 'delta-up' : ''}">${fmt(v, 0)}</span>
        <span class="bar"><i class="${over ? 'bad' : ''}" style="width:${((v / max) * 100).toFixed(1)}%"></i>${p ? `<b class="planmark" style="inset-inline-start:${Math.min(100, (p / max) * 100).toFixed(1)}%"></b>` : ''}</span>
        <span class="meta">${s === '__none' ? 'اضغط لتوزيعها على بنودها' : p ? 'المخطط ' + fmt(p, 0) + (over ? ' · تجاوز ' + fmt(v - p, 0) : ' · متبقي ' + fmt(p - v, 0)) : 'غير مخطط له'}</span></button>`;
    }).join('') + '</div>';
  }

  function overCard(tt) {
    const over = state.profile.lines.map((l) => ({ l, p: planOf(l), a: tt.byLine[l.k] || 0 })).filter((x) => x.a > x.p + 0.5).sort((a, b) => (b.a - b.p) - (a.a - a.p)).slice(0, 5);
    if (!over.length) return '';
    return `<div class="card"><h2>تجاوزت الخطة <button class="link" data-go="reports">الخطة كاملة</button></h2><div class="cats">
      ${over.map((x) => `<button class="catrow plain" data-filter-line="${esc(x.l.k)}"><span class="ic" aria-hidden="true">⚠</span><span class="nm">${esc(x.l.n)} <span class="small muted">${esc(x.l.s)}</span></span><span class="amt delta-up">+${fmt(x.a - x.p, 0)}</span>
        <span class="meta">${x.p ? 'صرفت ' + fmt(x.a, 0) + ' من مخطط ' + fmt(x.p, 0) : 'غير مخطط له · ' + fmt(x.a, 0) + ' ر.س'}</span></button>`).join('')}</div></div>`;
  }

  function renderHome(el) {
    const p = periodAt(state.offset);
    const list = inPeriod(p);
    const tt = totals(list);
    const base = baseIncome(tt);
    const rem = base - tt.spent;
    const el2 = elapsed(p);
    const frac = base ? tt.spent / base : 0;
    let status = 'good', statusTxt = 'ضمن الخطة';
    if (frac >= 1) { status = 'bad'; statusTxt = 'تجاوزت الدخل'; }
    else if (el2.current && frac > el2.frac + 0.03) { status = 'warn'; statusTxt = 'تصرف أسرع من الخطة'; }
    else if (el2.future) statusTxt = 'شهر قادم';
    const daily = el2.current && el2.daysLeft ? Math.max(0, rem) / el2.daysLeft : 0;
    const projected = el2.current && el2.daysGone ? (tt.spent / el2.daysGone) * p.days : tt.spent;
    const todayIso = iso(new Date()).slice(0, 10);
    const today = list.filter((t) => t.type === 'expense' && inBudget(t) && t.date.slice(0, 10) === todayIso).reduce((a, t) => a + t.amount, 0);
    const recent = list.slice().sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 6);
    el.innerHTML = `${periodBar()}${banners()}
    <div class="hero">
      <div class="hero-head"><span class="eyebrow">${rem >= 0 ? 'المتبقي من ' + (tt.income ? 'الراتب' : 'الدخل المخطط') : 'صرفت أكثر من الدخل بـ'}</span>
        <span class="pill ${status}">${status === 'good' ? '✓' : '⚠'} ${statusTxt}</span></div>
      <div class="big ${rem < 0 ? 'neg' : ''}">${money(Math.abs(rem), 0)}</div>
      <div class="gauge" role="img" aria-label="صرفت ${fmt(frac * 100, 0)}٪ من الدخل">
        <div class="fill ${status === 'good' ? '' : status}" style="width:${Math.min(100, frac * 100).toFixed(1)}%"></div>
        ${el2.current ? `<div class="pace" style="inset-inline-start:${(el2.frac * 100).toFixed(1)}%" data-label="اليوم"></div>` : ''}
      </div>
      <div class="gauge-legend"><span>صرفت <b class="num">${fmt(tt.spent, 0)}</b> من <span class="num">${fmt(base, 0)}</span> ر.س</span><span class="num">${fmt(frac * 100, 0)}٪</span></div>
      ${surplusNote(rem)}
      ${tt.savings ? `<div class="savings-note">💰 صرفت أيضاً <b>${moneyTxt(tt.savings, 0)}</b>${tt.savingsEgp ? ' (' + curTxt(tt.savingsEgp, 'EGP', 0) + ')' : ''} من المدخرات · الإجمالي ${moneyTxt(tt.spent + tt.savings, 0)}</div>` : ''}
    </div>
    <div class="quick">
      <button class="btn" data-quick="expense">＋ مصروف</button>
      <button class="btn ghost" data-quick="egp">＋ بالجنيه</button>
      <button class="btn ghost" data-quick="income">＋ دخل</button>
    </div>
    <div class="stats">
      <div class="stat"><div class="k">صرفت اليوم</div><div class="v">${fmt(today, 0)} <small>ر.س</small></div><div class="h">${el2.current ? 'المسموح ' + fmt(daily, 0) + ' يومياً' : '—'}</div></div>
      <div class="stat"><div class="k">${el2.current ? 'المتوقع نهاية الشهر' : 'الدخل'}</div><div class="v" style="${el2.current && projected > base ? 'color:var(--bad)' : ''}">${fmt(el2.current ? projected : tt.income, 0)} <small>ر.س</small></div><div class="h">${el2.current ? (projected > base ? 'فوق الدخل بـ ' + fmt(projected - base, 0) : 'ضمن الدخل') : tt.income ? 'مستلم' : 'لم يُسجَّل'}</div></div>
    </div>
    ${isSample() ? '' : homeTrack(p, tt)}
    ${isSample() ? '' : overCard(tt)}
    <div class="card"><h2>أين ذهبت أموالك؟ <button class="link" data-go="reports">الخطة</button></h2>${sectionBars(tt, 7)}</div>
    <div class="card"><h2>آخر العمليات <button class="link" data-go="txns">عرض الكل</button></h2>
      ${recent.length ? recent.map(txRow).join('') : '<div class="empty">لا توجد عمليات بعد. اضغط ＋ لإضافة أول عملية.</div>'}</div>`;
  }

  // ---------- Simple mode: three numbers, what's due, the last few transactions. Everything else lives under «المزيد». ----------
  const isSimple = () => state.profile.simple !== false;
  function position() {
    const have = state.profile.wallets.filter((w) => !w.card).reduce((a, w) => a + toSar(walletBalance(w), w.cur), 0);
    const owe = sumSar(debtsOf('owe')), owed = sumSar(debtsOf('owed'));
    return { have, owe, owed, net: have - owe };
  }
  function renderSimpleHome(el) {
    state.offset = 0;
    const p = periodAt(0), list = inPeriod(p), tt = totals(list), base = baseIncome(tt);
    const s = surplusFor(), avail = base - tt.spent - s, el2 = elapsed(p);
    // What the plan still expects this month (each line's plan not yet spent): the rest is free to spend.
    const planLeft = state.profile.lines.reduce((a, l) => a + Math.max(0, planOf(l) - (tt.byLine[l.k] || 0)), 0), free = avail - planLeft;
    const pos = position(), bl = state.profile.baseline;
    const delta = bl ? pos.net - bl.net : 0;
    const cm = commitments(p).filter((x) => !x.paid).slice(0, 3);
    const recent = realTxns().slice().sort((a, b) => (a.date < b.date ? 1 : -1)).slice(0, 5);
    const endTxt = fmtDate(new Date(p.end.getTime() - 86400000), { day: 'numeric', month: 'long' });
    el.innerHTML = `${banners()}
    <div class="hero">
      <div class="hero-head"><span class="eyebrow">${avail >= 0 ? 'فاضل من الراتب لحد ' + esc(endTxt) : 'صرفت أكثر من الراتب بـ'}</span>${el2.current && el2.daysLeft ? `<span class="pill ${avail >= 0 ? 'good' : 'bad'}">باقي ${fmt(el2.daysLeft, 0)} يوم</span>` : ''}</div>
      <div class="big ${avail < 0 ? 'neg' : ''}">${money(Math.abs(avail), 0)}</div>
      <div class="gauge"><div class="fill ${avail < 0 ? 'bad' : ''}" style="width:${base ? Math.min(100, (tt.spent / Math.max(1, base - s)) * 100).toFixed(1) : 0}%"></div></div>
      <div class="gauge-legend"><span>صرفت <b class="num">${fmt(tt.spent, 0)}</b>${tt.income ? ' · دخل <b class="num">' + fmt(tt.income, 0) + '</b>' : ''}</span>${el2.current && el2.daysLeft && free > 0 ? `<span>الحر ≈ ${fmt(free / el2.daysLeft, 0)} يومياً</span>` : ''}</div>
      <div class="surplus-note">📌 لسه مخطط له (التزامات وبنود): <b>${moneyTxt(planLeft, 0)}</b> · <b class="${free < 0 ? 'delta-up' : ''}">${free >= 0 ? 'حر تصرفه ' + moneyTxt(free, 0) : 'الخطة أكبر من الدخل بـ ' + moneyTxt(-free, 0)}</b></div>
      ${s ? `<div class="surplus-note">🎯 ${moneyTxt(s, 0)} متجنّبة ${surplusTarget() ? 'لـ«' + esc(surplusTarget().name) + '»' : 'للادخار'} ومش محسوبة في المتاح</div>` : ''}
    </div>
    <div class="tri">
      <button class="t" data-go="track"><span class="k">معايا</span><b class="num">${fmt(pos.have, 0)}</b></button>
      <button class="t" data-go="track"><span class="k">عليّ</span><b class="num" style="color:var(--bad)">${fmt(pos.owe, 0)}</b></button>
      <button class="t" data-go="track"><span class="k">الصافي</span><b class="num" style="color:${pos.net >= 0 ? 'var(--good)' : 'var(--bad)'}">${fmt(pos.net, 0)}</b>
        ${bl ? (Math.abs(delta) < 1 ? '<span class="d muted">نقطة البداية</span>' : `<span class="d ${delta >= 0 ? 'delta-down' : 'delta-up'}">${delta >= 0 ? '▲ اتحسن' : '▼'} ${fmt(Math.abs(delta), 0)} منذ ${esc(fmtDate(parseIso(bl.date), { day: 'numeric', month: 'short' }))}</span>`) : ''}</button>
    </div>
    <button class="btn big-btn addbig" data-quick="expense">＋ سجّل مصروف</button>
    <div class="quick2"><button class="link" data-quick="income">＋ دخل</button><button class="link" data-quick="egp">＋ بالجنيه</button><button class="link" data-addsms="1">📩 لصق رسالة بنك</button></div>
    ${cm.length ? `<div class="card"><h2>📅 الجاي</h2>${cm.map((x) => `<div class="citem ${x.late ? 'late' : ''}">
        <button class="ccheck" data-paid="${esc(x.id)}" aria-pressed="false" aria-label="علّمه مدفوع"></button>
        <span class="cname"><b>${esc(x.name)}</b><span class="small muted">${esc(fmtDate(x.due, { weekday: 'short', day: 'numeric', month: 'short' }))}${x.late ? ' · ⚠ متأخر' : ''}</span></span>
        <span class="num camt">${amtCur(x.amount, x.cur)}</span></div>`).join('')}</div>` : ''}
    <div class="card"><h2>آخر العمليات <button class="link" data-go="txns">الكل</button></h2>
      ${recent.length ? recent.map(txRow).join('') : '<div class="empty">لسه مفيش عمليات. اضغط «سجّل مصروف».</div>'}</div>`;
  }
  function renderMore(el) {
    const row = (attrs, icon, t, sub) => `<button class="morerow" ${attrs}><span class="ic">${icon}</span><span><b>${t}</b><span class="small muted">${sub}</span></span><span class="muted">‹</span></button>`;
    el.innerHTML = `<div class="card morelist">
      ${row('data-go="reports"', '📊', 'الخطة والمصاريف', 'كل بند: مخطط ومصروف')}
      ${row('data-go="track"', '📋', 'الالتزامات والديون والجمعيات', 'الأقساط، اللي عليّ واللي ليّ، المبالغ المستردة')}
      ${row('data-act="backup"', '📤', 'نسخة للمراجعة الشهرية', 'احفظ الملف وأرسله لـ Claude يرد عليك بالملخص')}
      ${row('data-go="settings"', '⚙️', 'الإعدادات', 'المحافظ، الخطة، الاستعادة')}
    </div>
    <div class="card"><label class="check"><input type="checkbox" id="s-full" ${isSimple() ? '' : 'checked'}> اعرض كل الخصائص (الشريط الكامل والرئيسية المفصّلة)</label></div>`;
  }

  function txMatches(t, f, q) {
    if (f.type === 'expense' && t.type !== 'expense') return false;
    if (f.type === 'income' && t.type !== 'income') return false;
    if (f.type === 'savings' && inBudget(t)) return false;
    if (f.wallet && walletOf(t).id !== f.wallet) return false;
    if (f.line) {
      const ks = partsOf(t).map(lineOf);
      if (f.line === '__none') { if (t.type !== 'expense' || !ks.includes('')) return false; }
      else if (f.line.startsWith('sec:')) { if (!ks.some((k) => k && LINE()[k].s === f.line.slice(4))) return false; }
      else if (!ks.includes(f.line)) return false;
    }
    if (q) {
      const hay = [t.merchant, t.note, lineName(lineOf(t)), String(t.amount), String(t.orig || '')].join(' ').toLowerCase();
      if (!hay.includes(q)) return false;
    }
    return true;
  }

  function renderTxns(el) {
    const p = periodAt(state.offset);
    const f = state.txFilter;
    const q = normalizeDigits(f.q).toLowerCase().trim();
    const list = inPeriod(p).filter((t) => txMatches(t, f, q)).sort((a, b) => (a.date < b.date ? 1 : -1));
    const days = {};
    list.forEach((t) => (days[t.date.slice(0, 10)] = days[t.date.slice(0, 10)] || []).push(t));
    const tt = totals(list);
    const prevQ = document.activeElement && document.activeElement.id === 'tx-q';
    el.innerHTML = `${periodBar()}
    <div class="filters">
      <input type="search" id="tx-q" placeholder="ابحث بالمتجر أو البند أو المبلغ…" value="${esc(f.q)}" aria-label="بحث">
      <div class="segs" role="group" aria-label="النوع">
        ${[['', 'الكل'], ['expense', 'مصروف'], ['income', 'دخل'], ['savings', 'من المدخرات']].map(([v, l]) => `<button class="seg" data-ftype="${v}" aria-pressed="${f.type === v}">${l}</button>`).join('')}
      </div>
      <div class="row2">
        ${lineSelect(f.line, 'id="tx-line" aria-label="البند"', true)}
        <select id="tx-wallet" aria-label="المحفظة"><option value="">كل المحافظ</option>${state.profile.wallets.map((w) => `<option value="${esc(w.id)}" ${f.wallet === w.id ? 'selected' : ''}>${esc(w.n)}</option>`).join('')}</select>
      </div>
    </div>
    <div class="card">
      <h2><span>${fmt(list.length, 0)} عملية</span><span class="small muted" style="font-weight:400">مصروف ${moneyTxt(tt.spent, 0)}${tt.savings ? ' · مدخرات ' + moneyTxt(tt.savings, 0) : ''}${tt.income ? ' · دخل ' + moneyTxt(tt.income, 0) : ''}</span></h2>
      ${Object.keys(days).length ? Object.entries(days).map(([d, arr]) => {
        const s = arr.reduce((a, t) => a + (t.type === 'income' ? 0 : t.amount), 0);
        return `<div class="day"><div class="dayhead"><span>${esc(fmtDate(parseIso(d), { weekday: 'long', day: 'numeric', month: 'long' }))}</span><span class="num">${s ? '−' + fmt(s) : ''}</span></div>${arr.map(txRow).join('')}</div>`;
      }).join('') : '<div class="empty">لا توجد عمليات مطابقة</div>'}
    </div>`;
    if (prevQ) { const i = $('#tx-q'); i.focus(); i.setSelectionRange(i.value.length, i.value.length); }
  }

  // ----- add -----
  const SMS_EXAMPLE = `شراء عبر نقاط البيع
بطاقة: 4521;مدى-ابل باي
مبلغ: SAR 86.75
لدى: PANDA
في: ${iso(new Date()).slice(0, 10)} 21:14`;

  function newDraft(kind) {
    const egp = kind === 'egp';
    const sav = state.profile.wallets.find((w) => w.budget === false && w.cur === 'EGP');
    return { k: uid(), type: kind === 'income' ? 'income' : 'expense', cur: egp ? 'EGP' : 'SAR', orig: '', line: '', sec: egp ? 'مصر' : '', inc: 'salary',
      wallet: egp && sav ? sav.id : 'bank', merchant: '', date: iso(new Date()), note: '', method: '' };
  }
  function readDraft() {
    const d = state.draft; if (!d || !$('#d-amount') || $('#d-amount').dataset.dk !== String(d.k)) return; // never copy a previous form into a new draft
    d.orig = $('#d-amount').value; d.merchant = $('#d-merchant').value; d.date = $('#d-date').value || d.date; d.note = $('#d-note').value;
    if ($('#d-reimb')) d.reimb = $('#d-reimb').checked;
    if ($('#d-xfer')) { d.xfer = $('#d-xfer').checked; d.to = $('#d-to') ? $('#d-to').value : d.to; }
    if ($('#d-rfrom')) { d.rfrom = $('#d-rfrom').value.trim(); d.ramt = $('#d-ramt').value; }
  }
  function convLine(d) {
    const n = toNum(d.orig);
    if (!(n > 0)) return d.cur === 'EGP' ? 'بسعر ' + fmt(rate(), 2) + ' جنيه للريال' : '';
    return d.cur === 'EGP' ? '= ' + moneyTxt(toSar(n, 'EGP')) + ' · بسعر ' + fmt(rate(), 2) : '= ' + curTxt(fromSar(n, 'EGP'), 'EGP', 0);
  }
  function suggestLine(d) {
    if (d.type !== 'expense' || d.line) return '';
    const amount = toSar(toNum(d.orig) || 0, d.cur);
    if (!d.merchant.trim() && !(amount > 0)) return '';
    const cat = categorize(d.merchant, d.note, 'expense', state.profile.rules);
    return predictLine({ type: 'expense', merchant: d.merchant, note: d.note, cat, amount });
  }
  function lineBox(d) {
    const secs = sections(), sug = suggestLine(d), sel = d.line || sug;
    const curSec = d.sec || (sel && LINE()[sel] ? LINE()[sel].s : secs[0]);
    return `<span class="lbl">البند ${sel && LINE()[sel] ? '· <b>' + esc(LINE()[sel].s + ' › ' + LINE()[sel].n) + '</b>' + (!d.line ? ' <span class="autotag">✨ اختاره التطبيق</span>' : '') : '<span class="muted">· اكتب الوصف والمبلغ وسيختار التطبيق البند</span>'}</span>
        <div class="chips scroll" role="group" aria-label="القسم">${secs.map((s) => `<button type="button" class="chip" data-dsec="${esc(s)}" aria-pressed="${s === curSec}">${secIcon(s)} ${esc(s)}</button>`).join('')}</div>
        <div class="chips" role="group" aria-label="البند">${state.profile.lines.filter((l) => l.s === curSec).map((l) => `<button type="button" class="chip ${!d.line && l.k === sug ? 'auto' : ''}" data-dline="${esc(l.k)}" aria-pressed="${sel === l.k}">${esc(l.n)}</button>`).join('')}</div>`;
  }

  function renderAdd(el) {
    if (!state.draft) state.draft = newDraft();
    readDraft();
    const d = state.draft;
    const smsVal = $('#sms-in') ? $('#sms-in').value : '';
    el.innerHTML = `
    <div class="segs center" role="tablist" aria-label="طريقة الإضافة">
      <button class="seg" data-addmode="manual" aria-pressed="${state.addMode === 'manual'}">إدخال سريع</button>
      <button class="seg" data-addmode="sms" aria-pressed="${state.addMode === 'sms'}">من رسالة البنك</button>
    </div>
    ${state.addMode === 'sms' ? `
    <div class="card" style="display:grid;gap:10px">
      <h2 style="margin:0">الصق رسالة البنك</h2>
      <p class="small muted" style="margin:0">انسخ رسالة العملية والصقها هنا، ويمكن لصق عدة رسائل بينها سطر فارغ. يتعرف التطبيق على المبلغ والمتجر والتاريخ والبند.</p>
      <textarea id="sms-in" dir="auto" placeholder="الصق الرسالة هنا">${esc(smsVal)}</textarea>
      <div class="btns"><button class="btn" data-act="parse">قراءة الرسائل</button><button class="btn ghost" data-act="example">مثال</button><button class="btn ghost" data-act="clear-sms">مسح</button></div>
    </div>
    ${renderParsed()}` : `
    <div class="card form">
      <div class="segs center">
        <button class="seg" data-dtype="expense" aria-pressed="${d.type === 'expense'}">مصروف</button>
        <button class="seg" data-dtype="income" aria-pressed="${d.type === 'income'}">دخل</button>
      </div>
      <div class="amountbox">
        <input id="d-amount" data-dk="${esc(d.k)}" class="amount-in" type="text" inputmode="decimal" placeholder="0" value="${esc(d.orig)}" autocomplete="off" aria-label="المبلغ">
        <div class="segs center curseg" role="group" aria-label="العملة">
          <button class="seg" data-dcur="SAR" aria-pressed="${d.cur === 'SAR'}">ريال ر.س</button>
          <button class="seg" data-dcur="EGP" aria-pressed="${d.cur === 'EGP'}">جنيه ج.م</button>
        </div>
        <div class="conv" id="d-conv">${esc(convLine(d))}</div>
      </div>
      <div class="field"><label for="d-merchant">${d.type === 'income' ? 'المصدر' : 'على ماذا؟ (المتجر أو الوصف)'}</label><input id="d-merchant" type="text" dir="auto" placeholder="${d.type === 'income' ? 'مثلاً: راتب نوفمبر' : 'مثلاً: بنده، مصروف البيت، هدية'}" value="${esc(d.merchant)}"></div>
      ${d.type === 'expense' ? `
      <div class="field" id="d-linebox">${lineBox(d)}</div>` : `
      <div class="field"><span class="lbl">نوع الدخل</span><div class="chips">${INC_CATS.map((c) => `<button type="button" class="chip" data-dinc="${c.id}" aria-pressed="${d.inc === c.id}">${c.icon} ${esc(c.name)}</button>`).join('')}</div></div>`}
      <div class="field"><span class="lbl">${d.type === 'income' ? 'أين استلمته؟' : 'من أين دفعت؟'}</span>
        <div class="chips">${state.profile.wallets.map((w) => `<button type="button" class="chip" data-dwallet="${esc(w.id)}" aria-pressed="${d.wallet === w.id}">${esc(w.n)} <span class="muted small">${CUR_AR[w.cur]}${w.card ? ' · بطاقة ائتمان' : w.budget === false ? ' · لا يُخصم من الراتب' : ''}</span></button>`).join('')}</div>
      </div>
      ${isSimple() ? '<details class="moreopts"><summary>التاريخ، ملاحظة، استرداد، تقسيم</summary>' : ''}
      <div class="row2">
        <div class="field"><label for="d-date">التاريخ</label><input id="d-date" type="datetime-local" value="${esc(d.date)}"></div>
        <div class="field"><span class="lbl">&nbsp;</span><div class="chips"><button type="button" class="chip" data-ddate="0">اليوم</button><button type="button" class="chip" data-ddate="1">أمس</button></div></div>
      </div>
      <div class="field"><label for="d-note">ملاحظة (اختياري)</label><input id="d-note" type="text" dir="auto" value="${esc(d.note)}"></div>
      ${d.type === 'expense' ? xferFields('d', d.xfer, d.to, d.wallet) : ''}
      ${d.type === 'expense' && !d.xfer ? reimbFields('d', d.reimb, d.rfrom, d.ramt, d.cur) : ''}
      ${isSimple() ? (d.type === 'expense' ? '<button class="btn ghost" data-act="save-split-draft">🔀 حفظ وتقسيم على أكتر من بند</button>' : '') + '</details>' : ''}
      <div class="btns"><button class="btn big-btn" data-act="save-draft" style="flex:2">حفظ</button>${d.type === 'expense' && !isSimple() ? '<button class="btn ghost big-btn" data-act="save-split-draft" style="flex:1">🔀 حفظ وتقسيم</button>' : ''}</div>
    </div>`}`;
  }

  function renderParsed() {
    if (!state.parsed.length) return '';
    const n = state.parsed.filter((r) => r.ok && r.include).length;
    return `<div class="parsed">${state.parsed.map((r, i) => {
      if (!r.ok) return `<div class="pcard err"><div class="errline">${esc(r.error)}</div><div class="raw" dir="auto">${esc(r.raw)}</div></div>`;
      const k = r.line !== undefined ? r.line : lineFor({ type: r.type, merchant: r.merchant, cat: r.cat, amount: r.amount, note: '' });
      return `<div class="pcard ${r.include ? '' : 'off'}">
        <div class="head"><label class="check"><input type="checkbox" data-pinc="${i}" ${r.include ? 'checked' : ''}> ${r.type === 'income' ? 'دخل' : 'مصروف'}${r.bank ? ' · ' + esc(r.bank) : ''}</label>
          <span class="num" style="font-size:18px;${r.type === 'income' ? 'color:var(--income)' : ''}">${r.type === 'income' ? '+' : ''}${fmt(r.amount)} <small class="muted">${esc(r.currency === 'SAR' ? 'ر.س' : r.currency)}</small></span></div>
        ${r.dup ? '<div class="warnline">⚠ هذه الرسالة مسجلة مسبقاً — لن تُحفظ مرتين إلا إذا فعّلتها</div>' : ''}
        ${r.warnings.map((w) => `<div class="warnline">⚠ ${esc(w)}</div>`).join('')}
        <div class="row2">
          <div class="field"><label for="p-m-${i}">المتجر</label><input id="p-m-${i}" type="text" dir="auto" data-pf="merchant" data-pi="${i}" value="${esc(r.merchant)}"></div>
          <div class="field"><label for="p-a-${i}">المبلغ (ر.س)</label><input id="p-a-${i}" type="text" inputmode="decimal" data-pf="amount" data-pi="${i}" value="${esc(r.amount)}"></div>
        </div>
        ${r.type === 'expense' ? `<div class="field"><label for="p-l-${i}">البند</label>${lineSelect(k, `id="p-l-${i}" data-pf="line" data-pi="${i}"`)}</div>` : ''}
        <div class="raw" dir="auto">${esc(r.raw)}</div>
      </div>`;
    }).join('')}
    ${n ? `<button class="btn block" data-act="save-parsed">حفظ ${fmt(n, 0)} ${n === 1 ? 'عملية' : 'عمليات'}</button>` : ''}</div>`;
  }

  // ----- plan (reports) -----
  function renderPlan(el) {
    const p = periodAt(state.offset);
    const list = inPeriod(p);
    const tt = totals(list);
    const base = baseIncome(tt);
    const pt = planTotal();
    const merchants = {};
    list.filter((t) => t.type === 'expense' && inBudget(t)).forEach((t) => {
      const k = t.merchant || lineName(lineOf(t)) || '—';
      const m = (merchants[k] = merchants[k] || { n: 0, v: 0 }); m.n++; m.v += t.amount;
    });
    const top = Object.entries(merchants).sort((a, b) => b[1].v - a[1].v).slice(0, 8);
    const bar = (a, pl) => { const r = pl ? a / pl : a ? 2 : 0; return `<span class="bar"><i class="${r > 1 ? 'bad' : r >= 0.8 ? 'warn' : ''}" style="width:${Math.min(100, r * 100).toFixed(1)}%"></i></span>`; };
    const savBySec = {};
    expand(list).filter((t) => t.type === 'expense' && !inBudget(t)).forEach((t) => { const k = lineOf(t); const s = k ? LINE()[k].s : 'بدون بند'; savBySec[s] = (savBySec[s] || 0) + t.amount; });
    const secRows = sections().map((sec) => {
      const ls = state.profile.lines.filter((l) => l.s === sec).map((l) => ({ l, p: planOf(l), a: tt.byLine[l.k] || 0 })).filter((x) => x.p || x.a);
      return { sec, ls, p: ls.reduce((a, x) => a + x.p, 0), a: ls.reduce((a, x) => a + x.a, 0) };
    }).filter((x) => x.ls.length || savBySec[x.sec]);
    const egpSec = (x) => x.ls.some((y) => y.l.cur === 'EGP');
    el.innerHTML = `${periodBar()}
    ${distCard(p, tt, base)}
    <div class="card"><h2>ملخص الشهر</h2>
      <div class="kv">
        <div><div class="small muted">${tt.income ? 'الدخل المستلم' : 'الدخل المخطط'}</div><div class="num big-n" style="color:var(--income)">${moneyTxt(base, 0)}</div></div>
        <div><div class="small muted">المخطط للصرف</div><div class="num big-n">${moneyTxt(pt, 0)}</div></div>
        <div><div class="small muted">صرفت من الراتب</div><div class="num big-n">${moneyTxt(tt.spent, 0)}</div></div>
        <div><div class="small muted">${base - tt.spent >= 0 ? 'المتبقي' : 'العجز'}</div><div class="num big-n" style="color:${base - tt.spent >= 0 ? 'var(--good)' : 'var(--bad)'}">${moneyTxt(Math.abs(base - tt.spent), 0)}</div></div>
      </div>
      ${tt.savings ? `<div class="savings-note">💰 من المدخرات: <b>${moneyTxt(tt.savings, 0)}</b>${tt.savingsEgp ? ' (' + curTxt(tt.savingsEgp, 'EGP', 0) + ')' : ''} — لا تُخصم من الراتب. إجمالي الصرف ${moneyTxt(tt.spent + tt.savings, 0)}.</div>` : ''}
      ${tt.unassigned ? `<div class="banner warn small" style="margin-top:10px"><span>⚠ <b>${moneyTxt(tt.unassigned, 0)}</b> بدون بند.</span><button class="btn ghost" data-filter-line="__none" style="padding:6px 12px">توزيعها</button></div>` : ''}
    </div>
    <div class="card"><h2>الخطة مقابل الفعلي</h2>
      ${secRows.length ? secRows.map((x) => `<details class="sec" ${x.a > x.p ? 'open' : ''}><summary><span class="sec-t">${secIcon(x.sec)} ${esc(x.sec)}</span><span class="num ${x.a > x.p ? 'delta-up' : ''}">${fmt(x.a, 0)} / ${fmt(x.p, 0)}</span></summary>
        ${bar(x.a, x.p)}
        ${savBySec[x.sec] ? `<div class="small muted" style="margin:4px 0">+ ${moneyTxt(savBySec[x.sec], 0)} من المدخرات</div>` : ''}
        <div class="tbl"><table><thead><tr><th>البند</th><th class="n">المخطط</th><th class="n">الفعلي</th><th class="n">المتبقي</th></tr></thead><tbody>
        ${x.ls.map((y) => `<tr data-filter-line="${esc(y.l.k)}" class="clickable"><td>${esc(y.l.n)}${egpSec(x) && y.l.cur === 'EGP' ? `<div class="small muted">${curTxt(fromSar(y.p, 'EGP'), 'EGP', 0)} مخطط${y.a ? ' · ' + curTxt(fromSar(y.a, 'EGP'), 'EGP', 0) + ' فعلي' : ''}</div>` : ''}</td><td class="n">${fmt(y.p, 0)}</td><td class="n">${fmt(y.a, 0)}</td><td class="n ${y.p - y.a < 0 ? 'delta-up' : ''}">${fmt(Math.abs(y.p - y.a) < 0.5 ? 0 : y.p - y.a, 0)}</td></tr>`).join('')}
        </tbody></table></div></details>`).join('') : '<div class="empty">لا توجد بنود</div>'}
    </div>
    ${typeCard(tt, base)}
    <div class="card"><h2>الصرف التراكمي مقابل الخطة</h2><div class="chart" id="ch-cum"></div>
      <div class="legend"><span><i></i>صرفك الفعلي</span><span><i class="dash"></i>المخطط حتى ${moneyTxt(pt, 0)}</span></div></div>
    <div class="card"><h2>آخر ٦ أشهر</h2><div class="chart" id="ch-months"></div>
      <div class="legend"><span><i class="bar"></i>ضمن الخطة</span><span><i class="bad"></i>فوق الخطة</span><span><i class="dash"></i>المخطط</span></div></div>
    <div class="card"><h2>أكثر الجهات صرفاً</h2>
      ${top.length ? `<div class="tbl"><table><thead><tr><th>الجهة</th><th class="n">عدد</th><th class="n">المبلغ</th></tr></thead><tbody>
      ${top.map(([k, m]) => `<tr><td>${esc(k)}</td><td class="n">${fmt(m.n, 0)}</td><td class="n">${fmt(m.v)}</td></tr>`).join('')}</tbody></table></div>` : '<div class="empty">لا توجد بيانات</div>'}
    </div>`;
    drawCumulative($('#ch-cum'), p, list);
    drawMonths($('#ch-months'));
  }

  function typeCard(tt, base) {
    const T = PLAN_TARGETS;
    const rows = Object.keys(T).map((ty) => {
      const ls = state.profile.lines.filter((l) => l.t === ty);
      return { ty, target: T[ty] * base, p: ls.reduce((a, l) => a + planOf(l), 0), a: ls.reduce((a, l) => a + (tt.byLine[l.k] || 0), 0) };
    });
    const bad = (r) => ((r.ty === 'Needs' || r.ty === 'Wants') && r.a > r.target) || ((r.ty === 'Safe' || r.ty === 'Goals') && r.a < r.target);
    return `<div class="card"><h2>قاعدة التوزيع</h2>
      <div class="tbl"><table><thead><tr><th>النوع</th><th class="n">المستهدف</th><th class="n">المخطط</th><th class="n">الفعلي</th></tr></thead><tbody>
      ${rows.map((r) => `<tr><td>${TYPE_AR[r.ty]} <span class="small muted">${fmt(T[r.ty] * 100, 0)}٪</span></td><td class="n">${fmt(r.target, 0)}</td><td class="n">${fmt(r.p, 0)}</td><td class="n"><span class="${bad(r) ? 'delta-up' : 'delta-down'}">${fmt(r.a, 0)}</span> <span class="small muted">${base ? fmt((r.a / base) * 100, 0) + '٪' : ''}</span></td></tr>`).join('')}
      </tbody></table></div>
      <p class="small muted" style="margin:8px 0 0">نفس النسب في ملفك. الأحمر: ضروريات أو كماليات فوق المستهدف، أو ادخار وأهداف أقل منه.</p></div>`;
  }

  // ----- charts -----
  function svgEl(w, h, inner) { return `<svg width="${w}" height="${h}" viewBox="0 0 ${w} ${h}" role="img">${inner}</svg><div class="tip" hidden></div>`; }
  function niceMax(v) {
    if (v <= 0) return 100;
    const e = Math.pow(10, Math.floor(Math.log10(v))); const f = v / e;
    return (f <= 1 ? 1 : f <= 2 ? 2 : f <= 2.5 ? 2.5 : f <= 5 ? 5 : 10) * e;
  }
  const shortNum = (v) => (v >= 1000 ? fmt(v / 1000, v % 1000 ? 1 : 0) + 'k' : fmt(v, 0));
  function attachTip(box, n, xAt, html) {
    const svg = box.querySelector('svg'), tip = box.querySelector('.tip'), cross = box.querySelector('.cross');
    const move = (ev) => {
      const r = svg.getBoundingClientRect();
      const x = ev.clientX - r.left;
      let best = 0, bd = Infinity;
      for (let i = 0; i < n; i++) { const d = Math.abs(xAt(i) - x); if (d < bd) { bd = d; best = i; } }
      const h = html(best); if (!h) { tip.hidden = true; return; }
      tip.innerHTML = h.text; tip.hidden = false;
      const tx = Math.max(70, Math.min(r.width - 70, xAt(best)));
      tip.style.left = (tx - tip.offsetWidth / 2) + 'px'; tip.style.transform = 'translate(0,-100%)';
      tip.style.top = Math.max(0, h.y - 8) + 'px';
      if (cross) { cross.setAttribute('x1', xAt(best)); cross.setAttribute('x2', xAt(best)); cross.style.opacity = 1; }
    };
    svg.addEventListener('pointermove', move);
    svg.addEventListener('pointerdown', move);
    svg.addEventListener('pointerleave', () => { tip.hidden = true; if (cross) cross.style.opacity = 0; });
  }
  function drawCumulative(box, p, list) {
    const W = Math.max(260, box.clientWidth), H = 200, padT = 14, padB = 24, padL = 8, padR = 40;
    const budget = planTotal();
    const daily = new Array(p.days).fill(0);
    list.forEach((t) => {
      if (!inBudget(t)) return;
      const sign = t.type === 'expense' ? 1 : isRefund(t) ? -1 : 0;
      if (!sign) return;
      const i = Math.min(p.days - 1, Math.max(0, Math.floor((parseIso(t.date) - p.start) / 86400000)));
      daily[i] += sign * t.amount;
    });
    const el2 = elapsed(p);
    const lastIdx = el2.current ? el2.daysGone - 1 : el2.future ? -1 : p.days - 1;
    const cum = []; let s = 0;
    for (let i = 0; i <= lastIdx; i++) { s += daily[i]; cum.push(s); }
    const ymax = niceMax(Math.max(budget, s) * 1.05);
    // RTL: day 1 on the right, time flows leftwards like the page.
    const x = (i) => W - padR - (i / (p.days - 1)) * (W - padR - padL);
    const y = (v) => padT + (1 - Math.max(0, v) / ymax) * (H - padT - padB);
    let g = '';
    for (let k = 0; k <= 4; k++) { const v = (ymax / 4) * k; g += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text x="${W - padR + 6}" y="${y(v) + 4}" text-anchor="start">${shortNum(v)}</text>`; }
    const ticks = [0, Math.floor((p.days - 1) / 3), Math.floor((2 * (p.days - 1)) / 3), p.days - 1];
    ticks.forEach((i) => { const d = new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate() + i); g += `<text x="${x(i)}" y="${H - 6}" text-anchor="middle">${fmtDate(d, { day: 'numeric', month: 'short' })}</text>`; });
    const pace = budget ? `<line x1="${x(0)}" y1="${y(budget / p.days)}" x2="${x(p.days - 1)}" y2="${y(budget)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>` : '';
    const pts = cum.map((v, i) => `${x(i).toFixed(1)},${y(v).toFixed(1)}`).join(' ');
    const area = cum.length ? `<polygon points="${x(0)},${y(0)} ${pts} ${x(cum.length - 1)},${y(0)}" fill="var(--accent)" opacity=".12"/>` : '';
    const line = cum.length ? `<polyline points="${pts}" fill="none" stroke="var(--accent)" stroke-width="2" stroke-linejoin="round" stroke-linecap="round"/>` : '';
    const end = cum.length ? `<circle cx="${x(cum.length - 1)}" cy="${y(s)}" r="4.5" fill="var(--accent)" stroke="var(--surface)" stroke-width="2"/><text x="${x(cum.length - 1)}" y="${y(s) - 10}" text-anchor="middle" style="fill:var(--ink);font-weight:600">${shortNum(s)}</text>` : '';
    box.innerHTML = svgEl(W, H, `${g}<line class="base" x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}"/>${pace}${area}${line}<line class="cross" x1="0" x2="0" y1="${padT}" y2="${y(0)}" stroke="var(--muted)" stroke-width="1" style="opacity:0"/>${end}`);
    attachTip(box, cum.length, x, (i) => {
      const d = new Date(p.start.getFullYear(), p.start.getMonth(), p.start.getDate() + i);
      return { y: y(cum[i]), text: `<b>${fmtDate(d, { weekday: 'short', day: 'numeric', month: 'short' })}</b><br>هذا اليوم: ${moneyTxt(daily[i])}<br>التراكمي: ${moneyTxt(cum[i], 0)}${budget ? '<br>المخطط حتى اليوم: ' + moneyTxt((budget / p.days) * (i + 1), 0) : ''}` };
    });
  }
  function drawMonths(box) {
    const W = Math.max(260, box.clientWidth), H = 190, padT = 18, padB = 24, padL = 8, padR = 40;
    const budget = planTotal();
    const data = [];
    for (let o = state.offset - 5; o <= state.offset; o++) { const p = periodAt(o); data.push({ p, v: Math.max(0, totals(inPeriod(p)).spent), cur: o === state.offset }); }
    const ymax = niceMax(Math.max(budget, ...data.map((d) => d.v)) * 1.08);
    const n = data.length, slot = (W - padL - padR) / n, bw = Math.min(38, slot * 0.56);
    const cx = (i) => W - padR - slot * (i + 0.5);
    const y = (v) => padT + (1 - v / ymax) * (H - padT - padB);
    let g = '';
    for (let k = 0; k <= 4; k++) { const v = (ymax / 4) * k; g += `<line class="grid" x1="${padL}" x2="${W - padR}" y1="${y(v)}" y2="${y(v)}"/><text x="${W - padR + 6}" y="${y(v) + 4}" text-anchor="start">${shortNum(v)}</text>`; }
    let bars = '';
    data.forEach((d, i) => {
      const over = budget && d.v > budget;
      const top = y(d.v), h = y(0) - top, r = Math.min(4, h / 2);
      const x0 = cx(i) - bw / 2;
      if (h > 0.5) bars += `<path d="M${x0},${y(0)} V${top + r} Q${x0},${top} ${x0 + r},${top} H${x0 + bw - r} Q${x0 + bw},${top} ${x0 + bw},${top + r} V${y(0)} Z" fill="${over ? 'var(--bad)' : 'var(--accent)'}" opacity="${d.cur ? 1 : 0.72}"/>`;
      const lab = startDay() === 1 ? fmtDate(d.p.start, { month: 'short' }) : fmtDate(d.p.start, { day: 'numeric', month: 'short' });
      bars += `<text x="${cx(i)}" y="${H - 6}" text-anchor="middle" style="${d.cur ? 'fill:var(--ink);font-weight:600' : ''}">${lab}</text>`;
      if ((d.cur || over) && d.v) bars += `<text x="${cx(i)}" y="${top - 5}" text-anchor="middle" style="fill:var(--ink);font-size:10.5px">${over ? '⚠ ' : ''}${shortNum(d.v)}</text>`;
    });
    const bl = budget ? `<line x1="${padL}" x2="${W - padR}" y1="${y(budget)}" y2="${y(budget)}" stroke="var(--muted)" stroke-width="1.5" stroke-dasharray="5 4"/>` : '';
    box.innerHTML = svgEl(W, H, `${g}${bars}<line class="base" x1="${padL}" x2="${W - padR}" y1="${y(0)}" y2="${y(0)}"/>${bl}`);
    attachTip(box, n, cx, (i) => {
      const d = data[i], diff = budget ? d.v - budget : 0;
      return { y: y(d.v), text: `<b>${esc(periodLabel(d.p))}</b><br>المصروف: ${moneyTxt(d.v, 0)}${budget ? '<br>' + (diff > 0 ? 'فوق الخطة بـ ' : 'أقل من الخطة بـ ') + moneyTxt(Math.abs(diff), 0) : ''}` };
    });
  }

  // ---------- tracking: commitments, debts, money owed to me, jamiyas, goals ----------
  const ymAdd = (ym, n) => { const d = new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1 + n, 1); return d.getFullYear() + '-' + String(d.getMonth() + 1).padStart(2, '0'); };
  const ymDiff = (a, b) => (+b.slice(0, 4) - +a.slice(0, 4)) * 12 + (+b.slice(5, 7) - +a.slice(5, 7));
  const ymName = (ym) => fmtDate(new Date(+ym.slice(0, 4), +ym.slice(5, 7) - 1, 1), { month: 'long', year: 'numeric' });
  const inCur = (t, cur) => (t.cur === cur ? t.orig ?? t.amount : fromSar(t.amount, cur));
  const amtCur = (n, cur) => curTxt(n, cur, Math.abs(n) < 1000 && n % 1 ? 2 : 0);
  const withSar = (n, cur) => amtCur(n, cur) + (cur === 'EGP' ? ` <span class="muted small">≈ ${moneyTxt(toSar(n, 'EGP'), 0)}</span>` : '');

  // Debt balance: last recorded balance, minus payments after it, minus spending on its linked line after it.
  function debtLeft(x) {
    const since = x.asof || '';
    let r = x.amount;
    (x.pays || []).forEach((p) => { if (p.date > since) r -= p.amount; });
    if (x.line) expand(realTxns()).forEach((t) => { if (t.type === 'expense' && !t.xfer && lineOf(t) === x.line && t.date > since) r -= inCur(t, x.cur); });
    if (x.wallet) realTxns().forEach((t) => {
      if (t.date <= since) return;
      if (walletOf(t).id === x.wallet) r += (t.type === 'expense' ? 1 : -1) * inCur(t, x.cur);
      if (t.xfer && t.to === x.wallet) r -= inCur(t, x.cur);
    });
    return Math.max(0, r2(r));
  }
  const debtsOf = (dir) => (state.profile.debts || []).filter((x) => x.dir === dir);
  const sumSar = (list) => list.reduce((a, x) => a + toSar(debtLeft(x), x.cur), 0);

  function jamState(j, pk) {
    const turn = ymDiff(j.start, pk) + 1;
    const payoutMonth = ymAdd(j.start, (j.myTurn || 1) - 1);
    const payout = j.payout ? j.payout : j.askPayout ? 0 : j.turns ? j.monthly * j.turns : 0;
    return { turn, active: turn >= 1 && turn <= j.turns, payoutMonth, payout, toPayout: ymDiff(pk, payoutMonth) };
  }

  // This period's commitments: fixed bills plus each running jamiya's payment.
  function commitments(p) {
    const pk = periodKey(p), list = inPeriod(p), manual = (state.profile.paid || {})[pk] || {};
    const items = [];
    for (const b of state.profile.bills || []) {
      let left = null;
      if (b.left && b.from) { const gone = ymDiff(b.from, pk); if (gone < 0 || gone >= b.left) continue; left = b.left - gone; }
      if (b.every > 1 && !onMonth(b, pk)) continue;
      items.push({ id: b.id, src: b, name: b.name, amount: b.amount, cur: b.cur, day: b.day || 1, line: b.line, left, kind: 'bill' });
    }
    for (const j of state.profile.jams || []) {
      const js = jamState(j, pk); if (!js.active) continue;
      if (j.skipMine && js.turn === j.myTurn) continue; // no payment in the month I collect
      items.push({ id: 'jam:' + j.id, src: j, name: j.name, sub: 'الدور ' + js.turn + ' من ' + j.turns + (js.payoutMonth === pk ? ' · 🎉 دورك هذا الشهر' : ''), amount: j.monthly, cur: j.cur, day: j.day || 1, line: j.line, kind: 'jam' });
    }
    const now = new Date();
    for (const it of items) {
      const got = it.line ? expand(list).filter((t) => t.type === 'expense' && lineOf(t) === it.line).reduce((a, t) => a + inCur(t, it.cur), 0) : 0;
      it.auto = got >= it.amount * 0.9;
      it.paid = manual[it.id] !== undefined ? manual[it.id] : it.auto;
      it.sar = toSar(it.amount, it.cur);
      let due = new Date(p.start.getFullYear(), p.start.getMonth(), it.day);
      if (due < p.start) due = new Date(p.start.getFullYear(), p.start.getMonth() + 1, it.day);
      it.due = due; it.late = !it.paid && now > new Date(due.getTime() + 86400000);
    }
    return items.sort((a, b) => a.due - b.due);
  }

  // The monthly amount set aside for debts or a goal: fixed, or automatically whatever this month's plan leaves.
  const surplusTarget = () => [...(state.profile.debts || []), ...(state.profile.goals || [])].find((x) => x.id === state.profile.surplusDebt);
  function surplusFor() {
    if (state.profile.surplusAuto) return Math.max(0, Math.floor(((state.profile.planIncome || 0) - planTotal()) / 10) * 10);
    return state.profile.surplus || 0;
  }
  function surplusNote(rem) {
    const s = surplusFor();
    if (!s) return '';
    const d = surplusTarget();
    return `<div class="surplus-note">🎯 <b>${moneyTxt(s, 0)}</b> مخصصة ${d && d.target ? 'لـ«' + esc(d.name) + '»' : 'لسداد ' + esc(d ? d.name : 'الديون')} · المتاح لك للصرف <b class="${rem - s < 0 ? 'delta-up' : ''}">${moneyTxt(rem - s, 0)}</b></div>`;
  }

  function homeTrack(p, tt) {
    const cm = commitments(p);
    const pend = realTxns().reduce((a, t) => { const r = reimbOf(t); return a + (r ? toSar(r.left, t.cur) : 0); }, 0);
    const owe = debtsOf('owe');
    if (!cm.length && !pend && !owe.length) return '';
    const paid = cm.filter((x) => x.paid), next = cm.find((x) => !x.paid);
    const left = cm.filter((x) => !x.paid).reduce((a, x) => a + x.sar, 0);
    const orig = owe.reduce((a, x) => a + toSar(x.orig || x.amount, x.cur), 0), now = sumSar(owe);
    return `<button class="card trackmini" data-go="track">
      ${cm.length ? `<div class="tm-row"><span>📋 التزامات الشهر</span><b>${fmt(paid.length, 0)} / ${fmt(cm.length, 0)} مدفوعة</b></div>
      ${next ? `<div class="tm-sub ${next.late ? 'delta-up' : ''}">${next.late ? '⚠ متأخر: ' : 'التالي: '}${esc(next.name)} · ${amtCur(next.amount, next.cur)} · ${esc(fmtDate(next.due, { day: 'numeric', month: 'short' }))} · المتبقي ${moneyTxt(left, 0)}</div>` : '<div class="tm-sub delta-down">✓ كل التزامات الشهر مدفوعة</div>'}` : ''}
      ${owe.length ? `<div class="tm-row"><span>⛓ الديون المتبقية</span><b>${moneyTxt(now, 0)}</b></div><span class="bar"><i style="width:${orig ? Math.min(100, ((orig - now) / orig) * 100).toFixed(1) : 0}%"></i></span>` : ''}
      ${pend ? `<div class="tm-row"><span>↩︎ مبالغ ستُسترد</span><b>${moneyTxt(pend)}</b></div>` : ''}
    </button>`;
  }

  // Salary distribution: where this month's income should go, section by section, ticked off as it's moved.
  function distCard(p, tt, base) {
    const pk = periodKey(p), dist = (state.profile.dist || {})[pk] || {};
    const rows = sections().map((sec) => ({ sec, v: state.profile.lines.filter((l) => l.s === sec).reduce((a, l) => a + planOf(l), 0) })).filter((x) => x.v > 0.5);
    const s = surplusFor();
    if (!rows.length && !s) return '';
    const d = surplusTarget();
    if (s) rows.push({ sec: '__surplus', v: s });
    const total = rows.reduce((a, x) => a + x.v, 0), done = rows.filter((x) => dist[x.sec]).length;
    return `<details class="card dist" ${tt.income && done < rows.length ? 'open' : ''}><summary><span>💸 توزيع الراتب</span><span class="small muted">${fmt(done, 0)} / ${fmt(rows.length, 0)}</span></summary>
      <p class="small muted" style="margin:6px 0 10px">أول ما ينزل الراتب: جهّز مبلغ كل قسم، وعلّم عليه بعد ما تحوّله أو تخصصه.</p>
      ${rows.map((x) => `<label class="distrow ${dist[x.sec] ? 'done' : ''}"><input type="checkbox" data-dist="${esc(x.sec)}" ${dist[x.sec] ? 'checked' : ''}>
        <span>${x.sec === '__surplus' ? '🎯 ' + (d && d.target ? esc(d.name) : 'سداد ' + esc(d ? d.name : 'الديون')) : secIcon(x.sec) + ' ' + esc(x.sec)}</span><b class="num">${fmt(x.v, 0)}</b></label>`).join('')}
      <div class="distfoot"><span>الإجمالي ${moneyTxt(total, 0)} من ${moneyTxt(base, 0)}</span><span class="${base - total < 0 ? 'delta-up' : 'delta-down'}">${base - total >= 0 ? 'غير موزع ' : 'عجز '}${moneyTxt(Math.abs(base - total), 0)}</span></div>
    </details>`;
  }

  function renderTrack(el) {
    const p = periodAt(state.offset), pk = periodKey(p);
    const cm = commitments(p);
    const owe = debtsOf('owe'), owed = debtsOf('owed');
    const wallets = state.profile.wallets.filter((w) => !w.card).map((w) => ({ w, b: walletBalance(w) }));
    const cash = wallets.reduce((a, x) => a + toSar(x.b, x.w.cur), 0);
    const recv = sumSar(owed), debt = sumSar(owe);
    const origOwe = owe.reduce((a, x) => a + toSar(x.orig || x.amount, x.cur), 0);
    const pendR = realTxns().map((t) => ({ t, r: reimbOf(t) })).filter((x) => x.r && x.r.left > 0.009);
    const doneR = realTxns().map((t) => ({ t, r: reimbOf(t) })).filter((x) => x.r && x.r.got > 0).sort((a, b) => (a.t.date < b.t.date ? 1 : -1)).slice(0, 30);
    const byFrom = {}; pendR.forEach((x) => (byFrom[x.r.from] = byFrom[x.r.from] || []).push(x));
    const cmLeft = cm.filter((x) => !x.paid).reduce((a, x) => a + x.sar, 0), cmAll = cm.reduce((a, x) => a + x.sar, 0);
    const debtRow = (x) => {
      const left = debtLeft(x), o = x.orig || x.amount, pct = o ? Math.min(100, ((o - left) / o) * 100) : 0;
      const nextDue = (x.due || []).find((d) => d[0] >= pk);
      return `<div class="drow"><div class="drow-h"><b>${esc(x.name)}</b><span class="num">${withSar(left, x.cur)}</span></div>
        <span class="bar"><i class="${x.dir === 'owed' ? 'in' : ''}" style="width:${pct.toFixed(1)}%"></i></span>
        <div class="drow-f"><span class="small muted">${pct >= 0.5 ? (x.dir === 'owe' ? 'سددت ' : 'استلمت ') + fmt(pct, 0) + '٪ · ' : ''}${nextDue ? 'مستحق ' + esc(ymName(nextDue[0])) + ': ' + amtCur(nextDue[1], x.cur) + ' · ' : ''}${esc(x.note || '')}</span>
          <span class="btns tight"><button class="btn ghost small-btn" data-modal="debt-pay" data-id="${esc(x.id)}">${x.dir === 'owe' ? 'دفعة' : 'استلمت'}</button><button class="btn ghost small-btn" data-modal="debt-update" data-id="${esc(x.id)}">تحديث</button><button class="iconbtn sm" data-modal="debt-edit" data-id="${esc(x.id)}" aria-label="تعديل">✎</button></span></div></div>`;
    };
    el.innerHTML = `${periodBar()}
    <div class="card"><h2>الوضع المالي الآن</h2>
      <div class="kv">
        <div><div class="small muted">فلوسك (المحافظ)</div><div class="num big-n">${moneyTxt(cash, 0)}</div></div>
        <div><div class="small muted">لك عند الآخرين</div><div class="num big-n" style="color:var(--income)">${moneyTxt(recv, 0)}</div></div>
        <div><div class="small muted">عليك ديون</div><div class="num big-n" style="color:var(--bad)">${moneyTxt(debt, 0)}</div></div>
        <div><div class="small muted">الصافي</div><div class="num big-n" style="color:${cash + recv - debt >= 0 ? 'var(--good)' : 'var(--bad)'}">${moneyTxt(cash + recv - debt, 0)}</div></div>
      </div>
      ${origOwe ? `<div class="goalbar"><div class="tm-row"><span>🎯 هدف: التخلص من الديون</span><b>${fmt(((origOwe - debt) / origOwe) * 100, 0)}٪</b></div><span class="bar big"><i style="width:${Math.max(0, Math.min(100, ((origOwe - debt) / origOwe) * 100)).toFixed(1)}%"></i></span><div class="small muted">سددت ${moneyTxt(origOwe - debt, 0)} من ${moneyTxt(origOwe, 0)} منذ بدأت المتابعة</div></div>` : ''}
      <p class="small muted" style="margin:8px 0 0">المبالغ بالجنيه محوّلة بسعر ${fmt(rate(), 2)}. أرصدة المحافظ من «الإعدادات ← المحافظ».</p>
    </div>

    <div class="card"><h2>📋 التزامات ${esc(periodLabel(p))} <button class="link" data-modal="bill-new">＋ التزام</button></h2>
      ${cm.length ? cm.map((x) => `<div class="citem ${x.paid ? 'paid' : x.late ? 'late' : ''}">
        <button class="ccheck" data-paid="${esc(x.id)}" aria-pressed="${x.paid}" aria-label="${x.paid ? 'مدفوع' : 'غير مدفوع'}">${x.paid ? '✓' : ''}</button>
        <span class="cname"><b>${esc(x.name)}</b><span class="small muted">${esc(fmtDate(x.due, { weekday: 'short', day: 'numeric', month: 'short' }))}${x.sub ? ' · ' + esc(x.sub) : ''}${x.left ? ' · باقي ' + fmt(x.left, 0) + ' أقساط' : ''}${x.paid && x.auto ? ' · سُجّل تلقائياً' : ''}${x.late ? ' · ⚠ متأخر' : ''}</span></span>
        <span class="num camt">${amtCur(x.amount, x.cur)}</span>
        <button class="iconbtn sm" data-modal="${x.kind === 'jam' ? 'jam-edit' : 'bill-edit'}" data-id="${esc(x.src.id)}" aria-label="تعديل">✎</button></div>`).join('')
        + `<div class="distfoot"><span>الإجمالي ${moneyTxt(cmAll, 0)}</span><span class="${cmLeft ? '' : 'delta-down'}">${cmLeft ? 'المتبقي ' + moneyTxt(cmLeft, 0) : '✓ كلها مدفوعة'}</span></div>`
        : '<div class="empty">أضف التزاماتك الشهرية (الأقساط، الفواتير، التحويلات الثابتة) لتتابعها هنا كل شهر.</div>'}
      <p class="small muted" style="margin:6px 0 0">يُعلَّم الالتزام مدفوعاً تلقائياً عند تسجيل عملية على بنده، ويمكنك الضغط على الدائرة لتغييره.</p>
    </div>

    <div class="card"><h2>⛓ ديون عليّ <button class="link" data-modal="debt-new" data-dir="owe">＋ دين</button></h2>
      ${owe.length ? owe.map(debtRow).join('') + `<div class="distfoot"><span>الإجمالي</span><b class="num delta-up">${moneyTxt(debt, 0)}</b></div>` : '<div class="empty">لا توجد ديون مسجلة</div>'}
    </div>

    <div class="card"><h2>🤝 لي عند الآخرين <button class="link" data-modal="debt-new" data-dir="owed">＋ مبلغ</button></h2>
      ${owed.length ? owed.map(debtRow).join('') + `<div class="distfoot"><span>الإجمالي</span><b class="num" style="color:var(--income)">${moneyTxt(recv, 0)}</b></div>` : '<div class="empty">لا توجد مبالغ مسجلة</div>'}
    </div>

    <div class="card"><h2>🔄 الجمعيات <button class="link" data-modal="jam-new">＋ جمعية</button></h2>
      ${(state.profile.jams || []).length ? state.profile.jams.map((j) => { const js = jamState(j, pk); return `<div class="drow">
        <div class="drow-h"><b>${esc(j.name)}</b><span class="num">${amtCur(j.monthly, j.cur)} / شهر</span></div>
        <div class="jamline">${Array.from({ length: Math.min(j.turns, 24) }, (_, i) => `<i class="${i + 1 < js.turn ? 'done' : i + 1 === js.turn ? 'now' : ''} ${i + 1 === j.myTurn ? 'mine' : ''}" title="${i + 1}"></i>`).join('')}</div>
        <div class="drow-f"><span class="small muted">${js.turn > j.turns ? 'انتهت' : js.turn < 1 ? 'تبدأ ' + esc(ymName(j.start)) : 'الدور ' + fmt(js.turn, 0) + ' من ' + fmt(j.turns, 0)} · دورك ${esc(ymName(js.payoutMonth))}${js.toPayout > 0 ? ' (بعد ' + fmt(js.toPayout, 0) + ' شهر)' : js.toPayout === 0 ? ' — هذا الشهر 🎉' : ''} · تقبض ${js.payout ? withSar(js.payout, j.cur) : '<b>حدد المبلغ</b>'}${j.received ? ' · ✓ استلمت' : ''}</span>
        <button class="iconbtn sm" data-modal="jam-edit" data-id="${esc(j.id)}" aria-label="تعديل">✎</button></div></div>`; }).join('') : '<div class="empty">لا توجد جمعيات</div>'}
    </div>

    <div class="card"><h2>⭐ الأهداف <button class="link" data-modal="goal-new">＋ هدف</button></h2>
      ${(state.profile.goals || []).length ? state.profile.goals.map((g) => { const pct = g.target ? Math.min(100, ((g.saved || 0) / g.target) * 100) : 0; const ml = g.deadline ? ymDiff(pk, g.deadline) : null; return `<div class="drow">
        <div class="drow-h"><b>${esc(g.name)}</b><span class="num">${amtCur(g.saved || 0, g.cur)} / ${amtCur(g.target, g.cur)}</span></div>
        <span class="bar"><i class="in" style="width:${pct.toFixed(1)}%"></i></span>
        <div class="drow-f"><span class="small muted">${fmt(pct, 0)}٪${ml != null && ml > 0 && g.target > (g.saved || 0) ? ' · تحتاج ' + amtCur((g.target - (g.saved || 0)) / ml, g.cur) + ' شهرياً حتى ' + esc(ymName(g.deadline)) : ''}</span>
          <span class="btns tight"><button class="btn ghost small-btn" data-modal="goal-add" data-id="${esc(g.id)}">＋ مبلغ</button><button class="iconbtn sm" data-modal="goal-edit" data-id="${esc(g.id)}" aria-label="تعديل">✎</button></span></div></div>`; }).join('') : '<div class="empty">مثلاً: صندوق طوارئ، عمرة، مصاريف المدرسة</div>'}
    </div>

    <div class="card"><h2>↩︎ مبالغ ستُسترد</h2>
      ${pendR.length ? Object.entries(byFrom).map(([who, items]) => `<div class="rgroup"><div class="tm-row"><b>${esc(who)}</b><b class="num">${moneyTxt(items.reduce((a, x) => a + toSar(x.r.left, x.t.cur), 0))}</b></div>
        ${items.map(({ t, r }) => `<div class="rowline"><span>${esc(t.merchant || lineName(lineOf(t)) || '—')} <span class="small muted">${esc(fmtDate(parseIso(t.date), { day: 'numeric', month: 'short' }))}${r.amt < (t.orig ?? t.amount) ? ' · من ' + amtCur(t.orig ?? t.amount, t.cur) : ''}${r.got ? ' · استلمت ' + amtCur(r.got, t.cur) : ''}</span></span>
          <span class="btns tight"><b class="num">${amtCur(r.left, t.cur)}</b><button class="btn small-btn" data-modal="reimb-get" data-id="${esc(t.id)}">استلمت</button></span></div>`).join('')}</div>`).join('')
        + `<div class="distfoot"><span>الإجمالي</span><b class="num">${moneyTxt(pendR.reduce((a, x) => a + toSar(x.r.left, x.t.cur), 0))}</b></div>`
        + (doneR.length ? `<details class="rdone"><summary class="small muted">تم استلامه (${doneR.length}) — للتراجع</summary>${doneR.map(({ t, r }) => `<div class="rowline"><span>${esc(t.merchant || lineName(lineOf(t)) || '—')} <span class="small muted">· ${esc(r.from)} · استلمت ${amtCur(r.got, t.cur)}${r.left ? ' · باقي ' + amtCur(r.left, t.cur) : ''}</span></span><button class="btn small-btn ghost" data-act="reimb-undo" data-id="${esc(t.id)}">تراجع</button></div>`).join('')}</details>` : '')
        : doneR.length ? `<div class="empty">لا يوجد مبالغ باقية.</div><details class="rdone"><summary class="small muted">تم استلامه (${doneR.length}) — للتراجع</summary>${doneR.map(({ t, r }) => `<div class="rowline"><span>${esc(t.merchant || '—')} <span class="small muted">· ${esc(r.from)} · ${amtCur(r.got, t.cur)}</span></span><button class="btn small-btn ghost" data-act="reimb-undo" data-id="${esc(t.id)}">تراجع</button></div>`).join('')}</details>`
        : '<div class="empty">عند تسجيل مصروف سيرجع لك كله أو جزء منه (من الشركة أو صديق)، علّم «سيُسترد» فيظهر هنا. وعند استلامه يُسجَّل دخلاً تلقائياً.</div>'}
    </div>`;
  }

  // ----- tracking forms (shown in the bottom sheet) -----
  const curSel = (id, v) => `<select id="${id}"><option value="SAR" ${v !== 'EGP' ? 'selected' : ''}>ريال</option><option value="EGP" ${v === 'EGP' ? 'selected' : ''}>جنيه</option></select>`;
  const fld = (id, label, val, extra) => `<div class="field"><label for="${id}">${label}</label><input id="${id}" type="text" ${extra || ''} value="${esc(val ?? '')}"></div>`;
  function modalHtml(m) {
    const pr = state.profile, find = (arr) => (pr[arr] || []).find((x) => x.id === m.id) || {};
    const pkNow = periodKey(periodAt(0));
    const del = (kind) => (m.id ? (m.confirmDel ? `<button class="btn danger" data-act="m-del-yes">تأكيد الحذف</button>` : `<button class="btn ghost" data-act="m-del" style="color:var(--bad)">حذف</button>`) : '');
    let title = '', body = '';
    if (m.kind === 'debt-new' || m.kind === 'debt-edit') {
      const x = m.kind === 'debt-edit' ? find('debts') : { dir: m.dir, cur: 'SAR' };
      const dir = x.dir || m.dir;
      title = (m.id ? 'تعديل ' : 'إضافة ') + (dir === 'owe' ? 'دين عليّ' : 'مبلغ لي عند شخص');
      body = `${fld('m-name', dir === 'owe' ? 'لمن؟ (شخص أو جهة)' : 'عند مَن؟', x.name, 'dir="auto"')}
        <div class="row2">${fld('m-amount', m.id ? 'المبلغ الأصلي' : 'المبلغ', x.orig || x.amount, 'inputmode="decimal"')}<div class="field"><label for="m-cur">العملة</label>${curSel('m-cur', x.cur)}</div></div>
        ${fld('m-note', 'ملاحظة / مواعيد السداد', x.note, 'dir="auto"')}
        ${dir === 'owe' ? `<div class="field"><label for="m-line">يُخصم تلقائياً عند الصرف على بند (للأقساط)</label>${lineSelect(x.line || '', 'id="m-line"')}</div>` : ''}`;
    } else if (m.kind === 'debt-pay') {
      const x = find('debts');
      title = (x.dir === 'owe' ? 'دفعة لـ ' : 'استلمت من ') + x.name;
      body = `<p class="small muted" style="margin:0">المتبقي: ${withSar(debtLeft(x), x.cur)}</p>
        <div class="row2">${fld('m-amount', 'المبلغ (' + CUR_AR[x.cur] + ')', '', 'inputmode="decimal"')}<div class="field"><label for="m-wallet">${x.dir === 'owe' ? 'دفعت من' : 'استلمته في'}</label><select id="m-wallet">${pr.wallets.map((w) => `<option value="${esc(w.id)}">${esc(w.n)}</option>`).join('')}</select></div></div>
        ${x.line ? '<p class="small muted" style="margin:0">ستُسجَّل عملية على بنده وتُخصم من الدين تلقائياً.</p>'
          : x.wallet || x.dir === 'owed' ? '<p class="small muted" style="margin:0">تُسجَّل كتحويل: يتغير رصيد الحساب والدين، ولا تُحسب مصروفاً ولا دخلاً.</p>'
          : `<label class="check"><input type="checkbox" id="m-record" ${x.kind === 'card' ? '' : 'checked'}> سجّلها أيضاً ${x.dir === 'owe' ? 'كمصروف' : 'كدخل'} في عملياتي</label>${x.kind === 'card' ? '<p class="small muted" style="margin:0">سداد البطاقة لا يُسجَّل كمصروف، لأن مشتريات البطاقة مسجلة أصلاً.</p>' : ''}`}`;
    } else if (m.kind === 'debt-update') {
      const x = find('debts');
      title = 'تحديث رصيد ' + x.name;
      body = `<p class="small muted" style="margin:0">اكتب المبلغ المتبقي الآن كما في تطبيق البنك أو حسب اتفاقكم.</p>${fld('m-amount', 'المتبقي الآن (' + CUR_AR[x.cur] + ')', debtLeft(x), 'inputmode="decimal"')}`;
    } else if (m.kind === 'jam-new' || m.kind === 'jam-edit') {
      const j = m.id ? find('jams') : { cur: 'SAR', start: pkNow, turns: 10, myTurn: 1 };
      title = m.id ? 'تعديل الجمعية' : 'جمعية جديدة';
      body = `${fld('m-name', 'اسم الجمعية', j.name, 'dir="auto"')}
        <div class="row2">${fld('m-amount', 'القسط الشهري', j.monthly, 'inputmode="decimal"')}<div class="field"><label for="m-cur">العملة</label>${curSel('m-cur', j.cur)}</div></div>
        <div class="row2">${fld('m-turns', 'عدد الأدوار', j.turns, 'inputmode="numeric"')}${fld('m-my', 'رقم دوري', j.myTurn, 'inputmode="numeric"')}</div>
        <div class="row2"><div class="field"><label for="m-start">شهر الدور الأول</label><input id="m-start" type="month" value="${esc(j.start)}"></div>${fld('m-payout', 'مبلغ القبض (اختياري)', j.payout, 'inputmode="decimal" placeholder="القسط × الأدوار"')}</div>
        <div class="field"><label for="m-line">بند الدفع في الخطة</label>${lineSelect(j.line || '', 'id="m-line"')}</div>
        ${m.id ? `<label class="check"><input type="checkbox" id="m-received" ${j.received ? 'checked' : ''}> استلمت دوري</label>` : ''}`;
    } else if (m.kind === 'bill-new' || m.kind === 'bill-edit') {
      const b = m.id ? find('bills') : { cur: 'SAR', day: 1 };
      title = m.id ? 'تعديل الالتزام' : 'التزام شهري جديد';
      body = `${fld('m-name', 'الاسم', b.name, 'dir="auto" placeholder="مثلاً: قسط السيارة"')}
        <div class="row2">${fld('m-amount', 'المبلغ الشهري', b.amount, 'inputmode="decimal"')}<div class="field"><label for="m-cur">العملة</label>${curSel('m-cur', b.cur)}</div></div>
        <div class="row2">${fld('m-day', 'يوم الاستحقاق', b.day, 'inputmode="numeric"')}${fld('m-left', 'أقساط باقية بدءاً من ' + fmtDate(periodAt(state.offset).end, { month: 'long' }) + ' (اختياري)', b.left && b.from ? Math.max(0, b.left - ymDiff(b.from, periodKey(periodAt(state.offset)))) : b.left, 'inputmode="numeric"')}</div>
        <div class="field"><label for="m-line">البند في الخطة (يُعلَّم مدفوعاً تلقائياً)</label>${lineSelect(b.line || '', 'id="m-line"')}</div>`;
    } else if (m.kind === 'goal-new' || m.kind === 'goal-edit') {
      const g = m.id ? find('goals') : { cur: 'SAR', saved: 0 };
      title = m.id ? 'تعديل الهدف' : 'هدف جديد';
      body = `${fld('m-name', 'الهدف', g.name, 'dir="auto" placeholder="مثلاً: صندوق طوارئ"')}
        <div class="row2">${fld('m-amount', 'المبلغ المطلوب', g.target, 'inputmode="decimal"')}<div class="field"><label for="m-cur">العملة</label>${curSel('m-cur', g.cur)}</div></div>
        <div class="row2">${fld('m-saved', 'جمعت حتى الآن', g.saved, 'inputmode="decimal"')}<div class="field"><label for="m-deadline">بحلول</label><input id="m-deadline" type="month" value="${esc(g.deadline || '')}"></div></div>`;
    } else if (m.kind === 'reimb-get') {
      const t = realTxns().find((x) => x.id === m.id) || {}, r = reimbOf(t) || { left: 0, from: '' };
      title = 'استلمت من ' + r.from;
      body = `<p class="small muted" style="margin:0">عن: ${esc(t.merchant || lineName(lineOf(t)) || '—')} · الباقي ${amtCur(r.left, t.cur)}. يُسجَّل المبلغ دخلاً تلقائياً.</p>
        <div class="row2">${fld('m-amount', 'المبلغ (' + CUR_AR[t.cur || 'SAR'] + ')', r.left, 'inputmode="decimal"')}<div class="field"><label for="m-wallet">استلمته في</label><select id="m-wallet">${pr.wallets.map((w) => `<option value="${esc(w.id)}">${esc(w.n)}</option>`).join('')}</select></div></div>`;
    } else if (m.kind === 'goal-add') {
      const g = find('goals');
      title = 'إضافة مبلغ إلى «' + g.name + '»';
      body = fld('m-amount', 'المبلغ (' + CUR_AR[g.cur] + ')', '', 'inputmode="decimal"');
    }
    const canDel = /-edit$/.test(m.kind);
    return `<div class="sheet-bg" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="m-title">
      <h3><span id="m-title">${esc(title)}</span><button class="iconbtn" data-act="close-sheet" aria-label="إغلاق">✕</button></h3>
      ${body}
      <div class="btns"><button class="btn" data-act="m-save" style="flex:1">حفظ</button>${canDel ? del() : ''}</div>
    </div></div>`;
  }
  const val = (id) => ($('#' + id) ? $('#' + id).value.trim() : '');
  const num = (id) => toNum(val(id));
  function saveModal() {
    const m = state.modal, pr = state.profile, now = iso(new Date());
    const upd = (arr, id, patch) => pr[arr].map((x) => (x.id === id ? { ...x, ...patch } : x));
    if (m.kind === 'debt-new' || m.kind === 'debt-edit') {
      const name = val('m-name'), amount = num('m-amount');
      if (!name || !(amount > 0)) { toast('اكتب الاسم والمبلغ'); return; }
      const patch = { name, cur: val('m-cur'), note: val('m-note'), line: $('#m-line') ? val('m-line') : '' };
      if (m.id) {
        const x = pr.debts.find((d) => d.id === m.id);
        // Changing the original amount re-bases the balance from now.
        const extra = amount !== (x.orig || x.amount) ? { orig: amount, amount, asof: now, pays: [] } : {};
        setProfile({ debts: upd('debts', m.id, { ...patch, ...extra }) });
      } else setProfile({ debts: [...pr.debts, { id: 'd' + uid(), dir: m.dir, amount, orig: amount, asof: now, pays: [], ...patch }] });
    } else if (m.kind === 'debt-pay') {
      const x = pr.debts.find((d) => d.id === m.id), a = num('m-amount'), w = walletById(val('m-wallet'));
      if (!(a > 0)) { toast('اكتب المبلغ'); return; }
      const sar = r2(toSar(a, x.cur));
      const txn = (extra) => ({ id: uid(), amount: sar, cur: x.cur, orig: a, rate: x.cur === 'EGP' ? rate() : undefined, date: now, wallet: w.id, method: '', source: 'manual', ...extra });
      if (x.line) addTxns([txn({ type: 'expense', cat: 'other', merchant: x.name, line: x.line, note: 'دفعة ' + x.name })]);
      else if (x.wallet) addTxns([txn({ type: 'expense', xfer: true, to: x.wallet, cat: 'other', merchant: 'سداد ' + x.name, note: '' })]); // the card's balance drops through the transfer itself
      else {
        setProfile({ debts: upd('debts', m.id, { pays: [...(x.pays || []), { id: uid(), date: now, amount: a }] }) });
        if (x.dir === 'owed') addTxns([txn({ type: 'income', xfer: true, cat: 'income_other', merchant: 'تحصيل من ' + x.name, note: '' })]);
        else if ($('#m-record') && $('#m-record').checked) {
          addTxns([x.dir === 'owe' ? txn({ type: 'expense', cat: 'other', merchant: x.name, line: (LINE()['سداد الديون - رد ديون'] ? 'سداد الديون - رد ديون' : ''), note: 'سداد دين' })
            : txn({ type: 'income', cat: 'income_other', merchant: 'تحصيل من ' + x.name, note: 'تحصيل دين' })]);
        }
      }
    } else if (m.kind === 'debt-update') {
      const a = num('m-amount'); if (!(a >= 0)) { toast('اكتب المبلغ'); return; }
      setProfile({ debts: upd('debts', m.id, { amount: a, asof: now }) });
    } else if (m.kind === 'jam-new' || m.kind === 'jam-edit') {
      const name = val('m-name'), monthly = num('m-amount'), turns = parseInt(val('m-turns'), 10), myTurn = parseInt(val('m-my'), 10), start = val('m-start');
      if (!name || !(monthly > 0) || !(turns > 0) || !(myTurn > 0) || !/^\d{4}-\d{2}$/.test(start)) { toast('أكمل بيانات الجمعية'); return; }
      const patch = { name, monthly, cur: val('m-cur'), turns, myTurn, start, payout: num('m-payout') > 0 ? num('m-payout') : null, askPayout: num('m-payout') > 0 ? false : !!(m.id && (pr.jams.find((x) => x.id === m.id) || {}).askPayout), line: val('m-line'), received: $('#m-received') ? $('#m-received').checked : false };
      setProfile({ jams: m.id ? upd('jams', m.id, patch) : [...pr.jams, { id: 'j' + uid(), ...patch }] });
    } else if (m.kind === 'bill-new' || m.kind === 'bill-edit') {
      const name = val('m-name'), amount = num('m-amount'), day = Math.min(28, Math.max(1, parseInt(val('m-day'), 10) || 1)), left = parseInt(val('m-left'), 10);
      if (!name || !(amount > 0)) { toast('اكتب الاسم والمبلغ'); return; }
      const old = m.id ? pr.bills.find((b) => b.id === m.id) : {};
      const pkNow = periodKey(periodAt(state.offset));
      const leftPatch = left > 0 ? (old.left && old.from ? (left !== old.left - ymDiff(old.from, pkNow) ? { left, from: pkNow } : {}) : { left, from: pkNow }) : { left: undefined, from: undefined };
      const patch = { name, amount, cur: val('m-cur'), day, line: val('m-line'), ...leftPatch };
      setProfile({ bills: m.id ? upd('bills', m.id, patch) : [...pr.bills, { id: 'b' + uid(), ...patch }] });
    } else if (m.kind === 'goal-new' || m.kind === 'goal-edit') {
      const name = val('m-name'), target = num('m-amount');
      if (!name || !(target > 0)) { toast('اكتب الهدف والمبلغ'); return; }
      const patch = { name, target, cur: val('m-cur'), saved: num('m-saved') || 0, deadline: val('m-deadline') };
      setProfile({ goals: m.id ? upd('goals', m.id, patch) : [...pr.goals, { id: 'g' + uid(), ...patch }] });
    } else if (m.kind === 'reimb-get') {
      const t = realTxns().find((x) => x.id === m.id), r = reimbOf(t), a = num('m-amount');
      if (!(a > 0)) { toast('اكتب المبلغ'); return; }
      if (a - r.left > 0.01) { toast('المبلغ أكبر من الباقي (' + amtCur(r.left, t.cur) + ')'); return; }
      const inc = { id: uid(), type: 'income', cat: 'reimbursement', amount: r2(toSar(a, t.cur)), cur: t.cur || 'SAR', orig: a, rate: t.cur === 'EGP' ? rate() : undefined,
        merchant: 'استرداد من ' + r.from, note: 'عن: ' + (t.merchant || lineName(lineOf(t)) || ''), date: now, wallet: val('m-wallet'), method: '', source: 'manual', reimbOf: t.id };
      addTxns([inc]);
      updateTxn(t.id, { reimbGot: [...(t.reimbGot || []), { d: now, a, tx: inc.id }] });
      state.modal = null; toast('سُجّل ' + amtCur(a, t.cur) + ' دخلاً من ' + r.from); render(); return;
    } else if (m.kind === 'goal-add') {
      const a = num('m-amount'), g = pr.goals.find((x) => x.id === m.id); if (!(a > 0)) { toast('اكتب المبلغ'); return; }
      setProfile({ goals: upd('goals', m.id, { saved: r2((g.saved || 0) + a) }) });
    }
    state.modal = null; toast('تم الحفظ'); render();
  }
  function deleteModalItem() {
    const m = state.modal, arr = { 'debt-edit': 'debts', 'jam-edit': 'jams', 'bill-edit': 'bills', 'goal-edit': 'goals' }[m.kind];
    setProfile({ [arr]: state.profile[arr].filter((x) => x.id !== m.id) });
    state.modal = null; toast('تم الحذف'); render();
  }

  // ----- settings ("المزيد") -----
  function walletBalance(w) {
    let b = w.open || 0;
    for (const t of realTxns()) {
      if (w.asof && t.date <= w.asof) continue;
      const v = t.cur === w.cur ? t.orig ?? t.amount : fromSar(t.amount, w.cur);
      if (t.xfer && t.to === w.id) b += v;
      if (walletOf(t).id === w.id) b += t.type === 'income' ? v : -v;
    }
    return b;
  }
  function renderSettings(el) {
    const pr = state.profile;
    const days = Array.from({ length: 28 }, (_, i) => i + 1);
    const nl = state.newLine;
    const TYPES = Object.keys(TYPE_AR);
    el.innerHTML = `
    <div class="card" style="display:grid;gap:12px"><h2 style="margin:0">الشهر والراتب</h2>
      <div class="row2">
        <div class="field"><label for="s-income">الراتب الشهري المخطط (ر.س)</label><input id="s-income" type="text" inputmode="decimal" value="${esc(pr.planIncome)}"></div>
        <div class="field"><label for="s-rate">سعر الريال بالجنيه</label><input id="s-rate" type="text" inputmode="decimal" value="${esc(rate())}"></div>
      </div>
      <div class="row2">
        <div class="field"><label for="s-start">يبدأ الشهر يوم</label><select id="s-start">${days.map((d) => `<option value="${d}" ${d === startDay() ? 'selected' : ''}>${d === 1 ? '1 (بداية الشهر)' : d}</option>`).join('')}</select></div>
        <div class="field"><label for="s-early">الراتب المبكر</label><select id="s-early"><option value="on" ${pr.earlySalary !== false ? 'selected' : ''}>يُحسب للشهر التالي</option><option value="off" ${pr.earlySalary === false ? 'selected' : ''}>حسب تاريخه</option></select></div>
      </div>
      <div class="row2">
        <div class="field"><label for="s-surplus">مبلغ شهري للسداد أو الادخار (ر.س)</label><input id="s-surplus" type="text" inputmode="decimal" value="${pr.surplusAuto ? '' : pr.surplus ? esc(pr.surplus) : ''}" placeholder="${pr.surplusAuto ? 'تلقائي: ' + fmt(surplusFor(), 0) : '0'}" ${pr.surplusAuto ? 'disabled' : ''}>
          <label class="check small"><input type="checkbox" id="s-sauto" ${pr.surplusAuto ? 'checked' : ''}> تلقائي: كل ما يتبقى بعد الخطة</label></div>
        <div class="field"><label for="s-sdebt">يذهب إلى</label><select id="s-sdebt"><option value="">—</option>${(pr.debts || []).filter((x) => x.dir === 'owe').map((x) => `<option value="${esc(x.id)}" ${pr.surplusDebt === x.id ? 'selected' : ''}>${esc(x.name)}</option>`).join('')}${(pr.goals || []).map((x) => `<option value="${esc(x.id)}" ${pr.surplusDebt === x.id ? 'selected' : ''}>⭐ ${esc(x.name)}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="s-mesec">قسمي الشخصي (لاقتراح البنود)</label><select id="s-mesec">${sections().map((x) => `<option ${x === (pr.meSec || 'شخصي') ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select></div>
      <p class="small muted" style="margin:0">الراتب الذي يصل في آخر 7 أيام من الشهر يُحسب للشهر التالي. ويمكنك نقل أي عملية لشهر آخر من شاشة تعديلها.</p>
      <div class="field"><span class="lbl">شكل الأرقام</span><div class="segs"><button class="seg" data-digits="latn" aria-pressed="${pr.digits !== 'arab'}">123</button><button class="seg" data-digits="arab" aria-pressed="${pr.digits === 'arab'}">١٢٣</button></div></div>
    </div>

    <details class="card" ${state.openSet === 'wallets' ? 'open' : ''} data-set="wallets"><summary>المحافظ ومصادر الفلوس</summary>
      <p class="small muted" style="margin-top:0">كل عملية تُدفع من محفظة. المحافظ «من الراتب» تُخصم من ميزانية الشهر، أما «لا تُخصم» مثل المدخرات فتُسجَّل في إجمالي صرفك فقط. اكتب الرصيد الافتتاحي ليظهر لك الرصيد الحالي.</p>
      <div class="wallets">${pr.wallets.map((w, i) => `<div class="wallet">
        <div class="row2"><div class="field"><label for="w-n-${i}">الاسم</label><input id="w-n-${i}" type="text" dir="auto" data-wallet="${i}" data-wf="n" value="${esc(w.n)}"></div>
          <div class="field"><label for="w-o-${i}">الرصيد الافتتاحي (${CUR_AR[w.cur]})</label><input id="w-o-${i}" type="text" inputmode="decimal" data-wallet="${i}" data-wf="open" value="${w.open ? esc(w.open) : ''}" placeholder="0"></div></div>
        <div class="row2"><div class="field"><label for="w-c-${i}">العملة</label><select id="w-c-${i}" data-wallet="${i}" data-wf="cur"><option value="SAR" ${w.cur === 'SAR' ? 'selected' : ''}>ريال</option><option value="EGP" ${w.cur === 'EGP' ? 'selected' : ''}>جنيه</option></select></div>
          <div class="field"><label for="w-b-${i}">من الراتب؟</label><select id="w-b-${i}" data-wallet="${i}" data-wf="budget"><option value="1" ${w.budget !== false ? 'selected' : ''}>نعم، تُخصم من الراتب</option><option value="0" ${w.budget === false ? 'selected' : ''}>لا تُخصم (مدخرات)</option></select></div></div>
        <div class="wallet-foot"><span>الرصيد الحالي: <b class="num">${curTxt(walletBalance(w), w.cur, 0)}</b></span>${w.id !== 'bank' ? `<button class="btn ghost small-btn" data-delwallet="${i}" style="color:var(--bad)">حذف</button>` : ''}</div>
      </div>`).join('')}</div>
      <button class="btn ghost" data-act="add-wallet">＋ محفظة جديدة</button>
    </details>

    <details class="card" ${state.openSet === 'lines' ? 'open' : ''} data-set="lines"><summary>البنود والخطة الشهرية</summary>
      <p class="small muted" style="margin-top:0">نفس بنود ملف الإكسيل. عدّل المبلغ المخطط لكل بند، وبنود مصر تُكتب بالجنيه وتتحول للريال تلقائياً. إجمالي الخطة الآن: <b>${moneyTxt(planTotal(), 0)}</b> من راتب ${moneyTxt(pr.planIncome || 0, 0)}.</p>
      <div class="btns" style="margin-bottom:10px"><button class="btn ghost" data-act="plan-suggest">اقترح الخطة من صرف الشهر السابق</button></div>
      ${sections().map((sec) => `<div class="secblock"><div class="sechead">${secIcon(sec)} ${esc(sec)} <span class="muted small">${fmt(state.profile.lines.filter((l) => l.s === sec).reduce((a, l) => a + planOf(l), 0), 0)} ر.س</span></div>
        ${state.profile.lines.map((l, i) => (l.s !== sec ? '' : `<div class="linerow">
          <span class="lname"><input type="text" dir="auto" aria-label="اسم البند" data-line="${i}" data-lf="n" value="${esc(l.n)}">${l.only ? `<span class="small muted">${esc(ymName(l.only))} فقط</span>` : l.every > 1 ? `<span class="small muted">كل ${fmt(l.every, 0)} أشهر · من ${esc(ymName(l.from))}</span>` : ''}</span>
          <select aria-label="النوع" data-line="${i}" data-lf="t">${TYPES.map((t) => `<option value="${t}" ${l.t === t ? 'selected' : ''}>${TYPE_AR[t]}</option>`).join('')}</select>
          <span class="planin"><input type="text" inputmode="decimal" aria-label="المخطط" data-line="${i}" data-lf="plan" value="${l.cur === 'EGP' ? (l.pe ? esc(l.pe) : '') : l.p ? esc(r2(l.p)) : ''}" placeholder="0"><span class="muted small">${CUR_AR[l.cur]}</span></span>
          ${state.confirmLine === i ? `<button class="btn danger small-btn" data-delline="${i}">تأكيد</button>` : `<button class="iconbtn sm" data-askdel="${i}" aria-label="حذف البند">✕</button>`}
        </div>`)).join('')}</div>`).join('')}
      <div class="newline">
        <div class="lbl" style="font-weight:600">＋ بند جديد</div>
        <div class="row2">
          <div class="field"><label for="nl-s">القسم</label><input id="nl-s" type="text" dir="auto" list="nl-secs" value="${esc(nl ? nl.s : '')}" placeholder="مثلاً: مصر"><datalist id="nl-secs">${sections().map((s) => `<option value="${esc(s)}"></option>`).join('')}</datalist></div>
          <div class="field"><label for="nl-n">اسم البند</label><input id="nl-n" type="text" dir="auto" value="${esc(nl ? nl.n : '')}" placeholder="مثلاً: مصاريف المدرسة"></div>
        </div>
        <div class="row2">
          <div class="field"><label for="nl-p">المبلغ المخطط</label><input id="nl-p" type="text" inputmode="decimal" placeholder="0"></div>
          <div class="field"><label for="nl-c">العملة / النوع</label><div class="row2 tight"><select id="nl-c"><option value="SAR">ريال</option><option value="EGP">جنيه</option></select><select id="nl-t">${TYPES.map((t) => `<option value="${t}">${TYPE_AR[t]}</option>`).join('')}</select></div></div>
        </div>
        <button class="btn" data-act="add-line">إضافة البند</button>
      </div>
    </details>

    ${Native ? `<div class="card" style="display:grid;gap:10px"><h2 style="margin:0">قراءة رسائل البنك تلقائياً</h2>
      ${nativeSmsOn() ? `<div class="pill good" style="justify-self:start">✓ مفعّلة</div>
      <p class="small muted" style="margin:0">يقرأ رسائل البنوك الجديدة كلما فتحت التطبيق.${pr.smsSyncedAt ? ' آخر مزامنة: ' + esc(fmtDate(new Date(pr.smsSyncedAt), { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })) : ''}</p>
      <div class="btns"><button class="btn" data-act="sms-sync">مزامنة الآن</button><button class="btn ghost" data-act="sms-resync">إعادة فحص آخر 3 أشهر</button></div>`
      : `<button class="btn" data-act="sms-enable" style="justify-self:start">تفعيل القراءة التلقائية</button>`}</div>` : `
    <details class="card"><summary>تسجيل رسائل البنك بسرعة</summary>
      <ol class="steps">
        <li><b>آيفون:</b> اضغط مطولاً على رسالة البنك ← نسخ ← افتح التطبيق ← ＋ ← «من رسالة البنك» ← الصق.</li>
        <li><b>أندرويد:</b> ثبّت <a href="https://aboubakrzakaria91-cloud.github.io/mizaniyati/mizaniyati.apk" style="color:var(--accent);font-weight:600">تطبيق الأندرويد</a> ليقرأ الرسائل تلقائياً.</li>
      </ol>
    </details>`}

    <div class="card" style="display:grid;gap:10px"><h2 style="margin:0">ملف الإكسيل والبيانات</h2>
      <p class="small muted" style="margin:0">«تصدير Excel» يعطيك ملفاً أعمدته من A إلى I بنفس ترتيب ورقة «الحركات» في ملفك، فتلصقه من الصف 6 ويتحدث «اجمالي الدفع الفعلي». الصرف من المدخرات يُصدَّر بنوع «مصروف من المدخرات» فلا يُخصم من الراتب في الإكسيل.</p>
      <div class="btns"><button class="btn" data-act="export" ${realTxns().length ? '' : 'disabled'}>تصدير Excel</button><button class="btn ghost" data-act="backup" ${realTxns().length ? '' : 'disabled'}>حفظ نسخة احتياطية</button>
        <label class="btn ghost" for="restore-file" style="cursor:pointer">استعادة نسخة</label><input id="restore-file" type="file" accept=".json,application/json" hidden></div>
      <div class="small muted">عدد العمليات: ${fmt(realTxns().length, 0)}</div>
      <div>${state.confirmClear ? `<button class="btn danger" data-act="clear-yes">نعم، احذف كل العمليات</button> <button class="btn ghost" data-act="clear-no">إلغاء</button>` : `<button class="btn ghost" data-act="clear" ${realTxns().length ? '' : 'disabled'} style="color:var(--bad)">حذف كل العمليات</button>`}</div>
    </div>`;
  }

  // ----- edit sheet -----
  function bmSelect(t, attrs) {
    const own = periodOfDate(t.date), prev = periodOfDate(iso(new Date(own.start.getTime() - 86400000))), next = periodOfDate(own.e);
    const opt = (v, label) => `<option value="${v}" ${(t.bm || '') === v ? 'selected' : ''}>${esc(label)}</option>`;
    return `<select ${attrs}>${opt('', 'حسب التاريخ (' + periodLabel(own) + ')')}${opt(periodKey(next), 'الشهر التالي: ' + periodLabel(next))}${opt(periodKey(prev), 'الشهر السابق: ' + periodLabel(prev))}</select>`;
  }
  function renderSheet() {
    const host = $('#sheet');
    if (state.modal) { host.hidden = false; host.innerHTML = modalHtml(state.modal); return; }
    const e = state.editing;
    if (!e) { host.hidden = true; host.innerHTML = ''; return; }
    host.hidden = false;
    const t = e.t;
    const k = t.line !== undefined ? t.line : lineOf(t);
    host.innerHTML = `<div class="sheet-bg" data-act="close-sheet"><div class="sheet" role="dialog" aria-modal="true" aria-labelledby="sh-title">
      <h3><span id="sh-title">${t.sample ? 'عملية توضيحية' : 'تعديل العملية'}</span><button class="iconbtn" data-act="close-sheet" aria-label="إغلاق">✕</button></h3>
      ${t.sample ? '<div class="banner sample small">هذه عملية توضيحية ولا يمكن تعديلها.</div>' : ''}
      <div class="segs"><button class="seg" data-etype="expense" aria-pressed="${t.type === 'expense'}">مصروف</button><button class="seg" data-etype="income" aria-pressed="${t.type === 'income'}">دخل</button></div>
      <div class="row2">
        <div class="field"><label for="e-amount">المبلغ</label><input id="e-amount" type="text" inputmode="decimal" value="${esc(t.cur === 'EGP' ? t.orig : t.amount)}"></div>
        <div class="field"><label for="e-cur">العملة</label><select id="e-cur"><option value="SAR" ${t.cur !== 'EGP' ? 'selected' : ''}>ريال</option><option value="EGP" ${t.cur === 'EGP' ? 'selected' : ''}>جنيه</option></select></div>
      </div>
      ${t.type === 'expense' && e.split ? splitEditor(t) : t.type === 'expense' ? `<div class="field"><label for="e-line">البند</label>${lineSelect(k, 'id="e-line"')}</div>
        <button type="button" class="btn ghost small-btn" data-act="split-on" style="justify-self:start">🔀 تقسيم على أكثر من بند</button>`
        : `<div class="field"><label for="e-inc">نوع الدخل</label><select id="e-inc">${INC_CATS.map((c) => `<option value="${c.id}" ${t.cat === c.id ? 'selected' : ''}>${c.icon} ${esc(c.name)}</option>`).join('')}</select></div>
           ${t.cat === 'refund' ? `<div class="field"><label for="e-line">يُخصم من بند</label>${lineSelect(k, 'id="e-line"')}</div>` : ''}`}
      <div class="row2">
        <div class="field"><label for="e-wallet">${t.type === 'income' ? 'استلمته في' : 'دفعت من'}</label><select id="e-wallet">${state.profile.wallets.map((w) => `<option value="${esc(w.id)}" ${walletOf(t).id === w.id ? 'selected' : ''}>${esc(w.n)}</option>`).join('')}</select></div>
        <div class="field"><label for="e-method">طريقة الدفع</label><select id="e-method">${(METHODS.includes(t.method || '') ? METHODS : [t.method, ...METHODS]).map((m) => `<option value="${esc(m)}" ${m === (t.method || '') ? 'selected' : ''}>${esc(m || '—')}</option>`).join('')}</select></div>
      </div>
      <div class="field"><label for="e-merchant">المتجر أو الوصف</label><input id="e-merchant" type="text" dir="auto" value="${esc(t.merchant)}"></div>
      <div class="row2">
        <div class="field"><label for="e-date">التاريخ والوقت</label><input id="e-date" type="datetime-local" value="${esc(t.date)}"></div>
        <div class="field"><label for="e-bm">يُحسب في شهر</label>${bmSelect(t, 'id="e-bm"')}</div>
      </div>
      <div class="field"><label for="e-note">ملاحظة</label><input id="e-note" type="text" dir="auto" value="${esc(t.note || '')}"></div>
      ${t.type === 'expense' ? xferFields('e', t.xfer, t.to, walletOf(t).id) : ''}
      ${t.type === 'expense' ? (() => { const r = reimbOf(t); const raw = t.reimb === true ? { from: 'الشركة', amt: t.orig ?? t.amount } : t.reimb || {}; return reimbFields('e', !!t.reimb, raw.from, raw.amt, t.cur) + (r && r.got ? `<div class="small muted">استلمت ${amtCur(r.got, t.cur)}${r.left ? ' · باقي ' + amtCur(r.left, t.cur) : ' · ✓ اكتمل'} <button class="linkbtn" data-act="reimb-undo" data-id="${esc(t.id)}">تراجع عن الاستلام</button></div>` : ''); })() : ''}
      ${t.merchant ? `<label class="check"><input type="checkbox" id="e-remember"> طبّق نفس البند على كل عمليات «${esc(t.merchant)}»</label>` : ''}
      ${t.raw ? `<details><summary class="small muted">نص الرسالة الأصلية</summary><div class="small muted" dir="auto" style="white-space:pre-line">${esc(t.raw)}</div></details>` : ''}
      ${t.sample ? '' : `<div class="btns"><button class="btn" data-act="save-edit" style="flex:1">حفظ</button>
        ${e.confirmDel ? '<button class="btn danger" data-act="del-yes">تأكيد الحذف</button>' : '<button class="btn ghost" data-act="del" style="color:var(--bad)">حذف</button>'}</div>`}
    </div></div>`;
  }
  function splitEditor(t) {
    const rows = t.splits || [];
    const total = t.orig ?? t.amount, used = rows.reduce((a, sp) => a + (sp.amt || 0), 0), rest = r2(total - used);
    const secs = sections().filter((x) => state.profile.lines.some((l) => l.s === x && planOf(l) > 0));
    const first = rows.find((sp) => sp.line && LINE()[sp.line]);
    const guessSec = first ? LINE()[first.line].s : t.cur === 'EGP' && secs.includes('مصر') ? 'مصر' : secs[0];
    return `<div class="splitbox">
      <div class="tm-row"><b>🔀 تقسيم العملية</b><button type="button" class="link" data-act="split-off">إلغاء التقسيم</button></div>
      <p class="small muted" style="margin:0">عملية واحدة من البنك، موزعة على بنودها. المبالغ ${t.cur === 'EGP' ? 'بالجنيه' : 'بالريال'}.</p>
      <div class="splitfill"><select id="sp-sec" aria-label="القسم">${secs.map((x) => `<option ${x === guessSec ? 'selected' : ''}>${esc(x)}</option>`).join('')}</select><button type="button" class="btn ghost small-btn" data-act="split-fill">املأ من خطة القسم</button></div>
      ${rows.map((sp, i) => `<div class="splitrow">${lineSelect(sp.line || '', `id="sp-l-${i}" aria-label="البند"`)}
        <input id="sp-a-${i}" type="text" inputmode="decimal" aria-label="المبلغ" value="${sp.amt ? esc(r2(sp.amt)) : ''}" placeholder="0">
        <button type="button" class="iconbtn sm" data-splitdel="${i}" aria-label="حذف السطر">✕</button>
        <input id="sp-n-${i}" type="text" dir="auto" class="splitnote" aria-label="ملاحظة" placeholder="ملاحظة (اختياري)" value="${esc(sp.note || '')}"></div>`).join('')}
      <div class="btns"><button type="button" class="btn ghost small-btn" data-act="split-add">＋ بند</button>${rest > 0.009 && rows.length ? `<button type="button" class="btn ghost small-btn" data-act="split-rest">ضع الباقي في آخر بند</button>` : ''}</div>
      <div class="distfoot"><span>الإجمالي ${amtCur(total, t.cur)}</span><span class="${Math.abs(rest) < 0.01 ? 'delta-down' : 'delta-up'}">${Math.abs(rest) < 0.01 ? '✓ موزعة بالكامل' : rest > 0 ? 'غير موزع ' + amtCur(rest, t.cur) : 'زيادة ' + amtCur(-rest, t.cur)}</span></div>
    </div>`;
  }
  function readSplits() {
    const t = state.editing.t;
    if (!state.editing.split) return t.splits;
    return (t.splits || []).map((sp, i) => ({ line: $('#sp-l-' + i) ? $('#sp-l-' + i).value : sp.line, amt: $('#sp-a-' + i) ? toNum($('#sp-a-' + i).value) || 0 : sp.amt, note: $('#sp-n-' + i) ? $('#sp-n-' + i).value.trim() : sp.note || '' }));
  }
  function readEditForm() {
    const t = state.editing.t;
    if (state.editing.split) t.splits = readSplits();
    const amt = toNum($('#e-amount').value), cur = $('#e-cur').value;
    return { ...t, cur, orig: isNaN(amt) ? t.orig : amt, amount: isNaN(amt) ? t.amount : r2(toSar(amt, cur)), rate: cur === 'EGP' ? rate() : undefined,
      line: $('#e-line') ? $('#e-line').value : t.line, cat: $('#e-inc') ? $('#e-inc').value : t.cat, wallet: $('#e-wallet').value, method: $('#e-method').value,
      merchant: $('#e-merchant').value, date: $('#e-date').value || t.date, bm: $('#e-bm').value, note: $('#e-note').value,
      xfer: $('#e-xfer') ? $('#e-xfer').checked || undefined : t.xfer, to: $('#e-xfer') && $('#e-xfer').checked ? ($('#e-to') ? $('#e-to').value : t.to || (state.profile.wallets.find((w) => w.id !== $('#e-wallet').value) || {}).id) : undefined,
      reimb: !$('#e-reimb') ? t.reimb : !$('#e-reimb').checked ? undefined
        : { from: ($('#e-rfrom') && $('#e-rfrom').value.trim()) || (t.reimb && t.reimb.from) || 'الشركة', amt: $('#e-ramt') && toNum($('#e-ramt').value) > 0 ? toNum($('#e-ramt').value) : (t.reimb && t.reimb.amt) || (isNaN(toNum($('#e-amount').value)) ? t.orig : toNum($('#e-amount').value)) } };
  }

  // ---------- actions ----------
  function readParsedField(el) {
    const i = +el.dataset.pi, f = el.dataset.pf, r = state.parsed[i]; if (!r) return;
    if (f === 'amount') { const n = toNum(el.value); if (!isNaN(n)) r.amount = n; }
    else r[f] = el.value;
  }
  function doParse() {
    const msgs = splitMessages($('#sms-in').value);
    if (!msgs.length) { toast('الصق رسالة البنك أولاً'); return; }
    const hashes = knownHashes(), seen = new Set();
    state.parsed = msgs.map((s) => {
      const r = parseSms(s, { rules: state.profile.rules });
      if (r.ok) { r.dup = hashes.has(r.hash) || seen.has(r.hash); r.include = !r.dup; seen.add(r.hash); }
      return r;
    });
    render();
  }
  function saveParsed() {
    const list = state.parsed.filter((r) => r.ok && r.include && r.amount > 0).map((r) => smsToTxn({ ...r, amount: r2(r.amount) }, r.line !== undefined ? { line: r.line } : {}));
    if (!list.length) return;
    addTxns(list);
    state.parsed = []; if ($('#sms-in')) $('#sms-in').value = '';
    toast('تم حفظ ' + fmt(list.length, 0) + (list.length === 1 ? ' عملية' : ' عمليات'));
    state.tab = 'home'; state.offset = 0; render();
  }
  function saveDraft(thenSplit) {
    readDraft();
    const d = state.draft, n = toNum(d.orig);
    if (!(n > 0)) { toast('اكتب المبلغ'); $('#d-amount').focus(); return; }
    const amount = r2(toSar(n, d.cur));
    const cat = d.type === 'income' ? d.inc : categorize(d.merchant, d.note, 'expense', state.profile.rules);
    const t = { id: uid(), type: d.type, amount, cur: d.cur, orig: n, rate: d.cur === 'EGP' ? rate() : undefined, cat, merchant: d.merchant.trim(),
      date: d.date || iso(new Date()), wallet: d.wallet, method: '', note: d.note.trim(), source: 'manual', ...(d.type === 'expense' && d.reimb ? { reimb: { from: d.rfrom || 'الشركة', amt: Math.min(n, toNum(d.ramt) > 0 ? toNum(d.ramt) : n) } } : {}) };
    // A line the user picked is stored; one the app picked stays automatic (✨) so it keeps learning.
    if (d.type === 'expense' && d.line) t.line = d.line;
    if (d.type === 'expense' && d.xfer) { t.xfer = true; t.to = d.to || (state.profile.wallets.find((w) => w.id !== d.wallet) || {}).id; delete t.line; delete t.reimb; t.cat = 'other'; }
    addTxns([t]);
    const w = walletById(d.wallet);
    toast('تم الحفظ' + (d.cur === 'EGP' ? ' · ' + moneyTxt(amount) : '') + (w.budget === false ? ' · من ' + w.n : ''));
    state.draft = newDraft(d.cur === 'EGP' ? 'egp' : d.type === 'income' ? 'income' : '');
    state.tab = 'home'; state.offset = 0; render();
    if (thenSplit) { state.editing = { t: { ...t, splits: [{ line: t.line || suggestLine({ ...d, line: '' }) || '', amt: 0, note: '' }] }, split: true }; renderSheet(); }
  }
  function saveEdit() {
    const t = readEditForm();
    if (!(t.amount > 0)) { toast('المبلغ غير صحيح'); return; }
    let splits;
    if (state.editing.split) {
      splits = (t.splits || []).filter((sp) => sp.amt > 0);
      const used = splits.reduce((a, sp) => a + sp.amt, 0);
      if (used - t.orig > 0.01) { toast('مجموع التقسيم أكبر من مبلغ العملية'); return; }
      if (!splits.length) splits = undefined;
    }
    if ($('#e-remember') && $('#e-remember').checked && t.merchant && !splits) {
      const nm = normalizeMerchant(t.merchant);
      // Generic names (a bare «حوالة») would capture every transfer, so no rule is saved for them.
      if (!/^(حوال[ةه]|تحويل|transfer|تسوق|شراء|سحب)$/.test(nm)) setProfile({ lineRules: { ...(state.profile.lineRules || {}), [nm]: t.line || '' } });
    }
    updateTxn(t.id, { type: t.type, amount: t.amount, cur: t.cur, orig: t.orig, rate: t.rate, line: t.line, cat: t.cat, wallet: t.wallet, method: t.method, merchant: t.merchant.trim(), date: t.date, bm: t.bm, note: t.note.trim(), reimb: t.reimb || undefined, reimbDone: undefined, xfer: t.xfer, to: t.to, splits });
    state.editing = null; toast(splits ? 'تم حفظ التقسيم على ' + fmt(splits.length, 0) + ' بنود' : 'تم الحفظ'); render();
  }

  async function exportCsv() {
    const rows = [['التاريخ', 'النوع', 'المبلغ', 'البند', 'الجهة', 'طريقة الدفع', 'المصدر', 'ملاحظة', 'البند في الميزانية', 'المحفظة', 'العملة', 'المبلغ بالعملة', 'سعر التحويل']];
    // One row per part, so the Excel sheet adds each part to its own line.
    expand(realTxns()).sort((a, b) => (a.date < b.date ? -1 : 1)).forEach((t) => {
      const w = walletOf(t), k = lineOf(t);
      const type = t.type === 'income' ? 'دخل' : w.budget === false ? 'مصروف من المدخرات' : 'مصروف';
      rows.push([t.date.replace('T', ' '), type, t.amount, t.type === 'income' ? (CAT[t.cat] || CAT.income_other).name : lineName(k), t.merchant, t.method || w.n, t.source === 'sms' ? 'رسالة' : 'يدوي', t.note || '', k, w.n, CUR_AR[t.cur || 'SAR'], t.orig ?? t.amount, t.cur === 'EGP' ? t.rate || rate() : '']);
    });
    const csv = '﻿' + rows.map((r) => r.map((v) => '"' + String(v ?? '').replace(/"/g, '""') + '"').join(',')).join('\r\n');
    await offerFile('mizaniyati-' + iso(new Date()).slice(0, 10) + '.csv', csv, 'text/csv');
  }
  async function offerFile(filename, text, type) {
    let dl = null;
    try { dl = window.claude && window.claude.use ? await window.claude.use('downloads') : null; } catch (e) { dl = null; }
    if (dl) { try { await dl.save({ filename, data: text }); } catch (e) { if (e && e.code !== 'declined') toast('تعذّر حفظ الملف'); } return; }
    if (Native && Native.saveFile) { try { toast(Native.saveFile(filename, text)); } catch (e) { toast('تعذّر حفظ الملف'); } return; }
    const blob = new Blob([text], { type });
    try {
      const file = new File([blob], filename, { type });
      if (navigator.canShare && navigator.canShare({ files: [file] })) { await navigator.share({ files: [file], title: filename }); return; }
    } catch (e) { if (e && e.name === 'AbortError') return; }
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click(); a.remove();
    setTimeout(() => URL.revokeObjectURL(a.href), 4000);
  }
  function exportBackup() {
    const data = JSON.stringify({ app: 'mizaniyati', v: 2, at: new Date().toISOString(), profile: state.profile, months: state.months });
    offerFile('mizaniyati-backup-' + iso(new Date()).slice(0, 10) + '.json', data, 'application/json');
  }
  function importBackup(file) {
    const rd = new FileReader();
    rd.onload = () => {
      try {
        const d = JSON.parse(rd.result);
        if (!d || d.app !== 'mizaniyati' || typeof d.months !== 'object') throw new Error('bad');
        const have = new Set(realTxns().map((t) => t.id));
        const list = Object.values(d.months).flat().filter((t) => t && t.id && !have.has(t.id) && t.date && t.amount > 0);
        // A v2 backup carries the plan and wallets; a v1 backup only adds its transactions.
        if (d.profile && d.v >= 2) setProfile(ensureProfile(d.profile));
        if (list.length) addTxns(list);
        toast((d.profile && d.v >= 2 ? 'تم تحديث الخطة والإعدادات' + (list.length ? ' و' : '') : '') + (list.length || !(d.profile && d.v >= 2) ? 'تمت استعادة ' + fmt(list.length, 0) + ' عملية' : ''));
        render();
      } catch (e) { toast('الملف غير صالح — اختر ملف نسخة احتياطية من ميزانيتي'); }
    };
    rd.readAsText(file);
  }
  function clearAll() {
    const keys = Object.keys(state.months);
    state.months = {};
    keys.forEach((k) => Store.saveMonth(k));
    if (state.mode !== 'cloud') Store.saveLocal();
    state.confirmClear = false; toast('تم حذف كل العمليات'); render();
  }
  function updateLine(i, patch) {
    const lines = state.profile.lines.slice();
    lines[i] = { ...lines[i], ...patch };
    setProfile({ lines });
  }
  function addLine() {
    const s = $('#nl-s').value.trim(), n = $('#nl-n').value.trim();
    if (!s || !n) { toast('اكتب القسم واسم البند'); return; }
    const cur = $('#nl-c').value, t = $('#nl-t').value, amt = toNum($('#nl-p').value) || 0;
    let k = s + ' - ' + n, i = 2;
    while (LINE()[k]) k = s + ' - ' + n + ' ' + i++;
    const line = { k, s, n, t, cur, p: cur === 'SAR' ? amt : 0, ...(cur === 'EGP' ? { pe: amt } : {}) };
    // Keep sections together: insert after the last line of the same section.
    const lines = state.profile.lines.slice();
    let at = -1; lines.forEach((l, j) => { if (l.s === s) at = j; });
    if (at < 0) lines.push(line); else lines.splice(at + 1, 0, line);
    setProfile({ lines }); state.newLine = null; state.openSet = 'lines';
    toast('تمت إضافة «' + n + '»'); render();
  }

  function goFilter(line) {
    state.tab = 'txns'; state.txFilter = { q: '', type: '', line, wallet: '' }; render(); window.scrollTo(0, 0);
  }

  document.addEventListener('click', (ev) => {
    const t = ev.target.closest('[data-splitplan],[data-splitdel],[data-modal],[data-paid],[data-go],[data-act],[data-edit],[data-ftype],[data-addmode],[data-dtype],[data-dcur],[data-dsec],[data-dline],[data-dinc],[data-dwallet],[data-ddate],[data-quick],[data-digits],[data-etype],[data-filter-line],[data-delwallet],[data-askdel],[data-delline],[data-addsms]');
    if (!t) return;
    const d = t.dataset;
    if (d.modal) { state.modal = { kind: d.modal, id: d.id, dir: d.dir }; renderSheet(); return; }
    if (d.paid) {
      const p = periodAt(state.offset), pk = periodKey(p), it = commitments(p).find((x) => x.id === d.paid);
      const paid = { ...(state.profile.paid || {}) }; paid[pk] = { ...(paid[pk] || {}), [d.paid]: !(it && it.paid) };
      setProfile({ paid }); render(); return;
    }
    if (d.go) { if (state.tab === 'add') readDraft(); state.tab = d.go; state.editing = null; render(); window.scrollTo(0, 0); return; }
    if (d.addsms) { state.addMode = 'sms'; state.tab = 'add'; render(); window.scrollTo(0, 0); return; }
    if (d.quick) { state.draft = newDraft(d.quick === 'egp' ? 'egp' : d.quick); state.addMode = 'manual'; state.tab = 'add'; render(); window.scrollTo(0, 0); setTimeout(() => { const a = $('#d-amount'); if (a) a.focus(); }, 50); return; }
    if (d.filterLine !== undefined) { goFilter(d.filterLine); return; }
    if (d.edit) { const tx = allTxns().find((x) => x.id === d.edit); if (tx) { state.editing = { t: { ...tx, cur: tx.cur || 'SAR', orig: tx.orig ?? tx.amount, splits: tx.splits ? tx.splits.map((x) => ({ ...x })) : undefined }, split: isSplit(tx) }; renderSheet(); } return; }
    if (d.act === 'split-fill') { d.splitplan = $('#sp-sec').value; }
    if (d.splitplan) {
      // Fill the split from this month's plan for a section, in the transaction's currency; leftover stays visible.
      const e = state.editing; e.t = readEditForm();
      const pk = periodKey(periodOfDate(e.t.date));
      const rows = state.profile.lines.filter((l) => l.s === d.splitplan && planOf(l, pk) > 0).map((l) => ({ line: l.k, amt: r2(fromSar(planOf(l, pk), e.t.cur)), note: '' }));
      const keep = (e.t.splits || []).filter((sp) => sp.amt > 0 && !rows.some((r) => r.line === sp.line));
      e.t.splits = [...keep, ...rows]; renderSheet(); return;
    }
    if (d.splitdel !== undefined) { const e = state.editing; e.t = readEditForm(); e.t.splits.splice(+d.splitdel, 1); renderSheet(); return; }
    if (d.ftype !== undefined) { state.txFilter.type = d.ftype; render(); return; }
    if (d.addmode) { readDraft(); state.addMode = d.addmode; render(); return; }
    const draft = state.draft;
    if (d.dtype) { readDraft(); draft.type = d.dtype; draft.line = ''; render(); return; }
    if (d.dcur) { readDraft(); draft.cur = d.dcur; render(); return; }
    if (d.dsec) { readDraft(); draft.sec = d.dsec; render(); return; }
    if (d.dline) { readDraft(); draft.line = draft.line === d.dline ? '' : d.dline; if (draft.line) draft.sec = LINE()[draft.line].s; render(); return; }
    if (d.dinc) { readDraft(); draft.inc = d.dinc; render(); return; }
    if (d.dwallet) { readDraft(); draft.wallet = d.dwallet; const w = walletById(d.dwallet); if (w.cur !== draft.cur && !toNum(draft.orig)) draft.cur = w.cur; render(); return; }
    if (d.ddate !== undefined) { readDraft(); const x = new Date(); x.setDate(x.getDate() - +d.ddate); draft.date = iso(x); render(); return; }
    if (d.digits) { setProfile({ digits: d.digits }); render(); return; }
    if (d.delwallet !== undefined) {
      const w = state.profile.wallets[+d.delwallet];
      if (realTxns().some((x) => walletOf(x).id === w.id)) { toast('لا يمكن حذف محفظة عليها عمليات'); return; }
      setProfile({ wallets: state.profile.wallets.filter((_, i) => i !== +d.delwallet) }); state.openSet = 'wallets'; render(); return;
    }
    if (d.askdel !== undefined) { state.confirmLine = +d.askdel; state.openSet = 'lines'; render(); return; }
    if (d.delline !== undefined) {
      const l = state.profile.lines[+d.delline];
      setProfile({ lines: state.profile.lines.filter((_, i) => i !== +d.delline) }); state.confirmLine = null; state.openSet = 'lines';
      toast('حُذف «' + l.n + '» — عملياته صارت بدون بند'); render(); return;
    }
    if (d.etype) {
      const e = state.editing; e.t = { ...readEditForm(), type: d.etype };
      e.t.cat = d.etype === 'income' ? (CAT[e.t.cat] && CAT[e.t.cat].kind === 'income' ? e.t.cat : 'income_other') : (CAT[e.t.cat] && CAT[e.t.cat].kind === 'expense' ? e.t.cat : 'other');
      renderSheet(); return;
    }
    switch (d.act) {
      case 'prev': state.offset--; render(); break;
      case 'next': if (state.offset < 3) { state.offset++; render(); } break;
      case 'today': state.offset = 0; render(); break;
      case 'dismiss-migrated': state.migrated = false; render(); break;
      case 'parse': doParse(); break;
      case 'example': $('#sms-in').value = SMS_EXAMPLE; doParse(); break;
      case 'clear-sms': $('#sms-in').value = ''; state.parsed = []; render(); break;
      case 'save-parsed': saveParsed(); break;
      case 'save-draft': saveDraft(); break;
      case 'close-sheet': if (ev.target === t) { state.editing = null; state.modal = null; renderSheet(); } break;
      case 'm-save': saveModal(); break;
      case 'm-del': state.modal.confirmDel = true; renderSheet(); break;
      case 'm-del-yes': deleteModalItem(); break;
      case 'save-edit': saveEdit(); break;
      case 'split-on': { const e = state.editing; e.t = readEditForm(); const k = e.t.line !== undefined ? e.t.line : lineOf(e.t); e.split = true; e.t.splits = e.t.splits && e.t.splits.length ? e.t.splits : [{ line: k || '', amt: 0, note: '' }]; renderSheet(); break; }
      case 'reimb-undo': {
        const t = realTxns().find((x) => x.id === d.id); if (!t) break;
        const r = reimbOf(t);
        if (!confirm('التراجع عن استلام ' + amtCur(r.got, t.cur) + ' من ' + r.from + '؟ سيُحذف الدخل المسجَّل ويعود المبلغ «سيُسترد».')) break;
        (t.reimbGot || []).forEach((g) => g.tx && deleteTxn(g.tx));
        updateTxn(t.id, { reimbGot: undefined, reimbDone: undefined });
        state.editing = null; renderSheet(); toast('تم التراجع — المبلغ ظاهر في «مبالغ ستُسترد»'); render(); break;
      }
      case 'split-off': { const e = state.editing; e.split = false; e.t.splits = undefined; renderSheet(); break; }
      case 'split-add': { const e = state.editing; e.t = readEditForm(); e.t.splits = [...(e.t.splits || []), { line: '', amt: 0, note: '' }]; renderSheet(); break; }
      case 'split-rest': {
        const e = state.editing; e.t = readEditForm();
        const used = e.t.splits.reduce((a, sp) => a + sp.amt, 0), last = e.t.splits[e.t.splits.length - 1];
        last.amt = r2(last.amt + (e.t.orig - used)); renderSheet(); break;
      }
      case 'save-split-draft': saveDraft(true); break;
      case 'del': state.editing.confirmDel = true; renderSheet(); break;
      case 'del-yes': deleteTxn(state.editing.t.id); state.editing = null; toast('تم حذف العملية'); render(); break;
      case 'export': exportCsv(); break;
      case 'backup': exportBackup(); break;
      case 'clear': state.confirmClear = true; render(); break;
      case 'clear-no': state.confirmClear = false; render(); break;
      case 'clear-yes': clearAll(); break;
      case 'add-wallet': setProfile({ wallets: [...state.profile.wallets, { id: 'w' + uid(), n: 'محفظة جديدة', cur: 'SAR', open: 0, budget: true }] }); state.openSet = 'wallets'; render(); break;
      case 'add-line': addLine(); break;
      case 'plan-suggest': {
        const tt = totals(inPeriod(periodAt(state.offset - 1)));
        let n = 0;
        const lines = state.profile.lines.map((l) => {
          const a = tt.byLine[l.k] || 0;
          if (a <= planOf(l)) return l;
          n++;
          const v = Math.ceil(fromSar(a, l.cur) / 50) * 50;
          return l.cur === 'EGP' ? { ...l, pe: v } : { ...l, p: v };
        });
        setProfile({ lines }); state.openSet = 'lines';
        toast(n ? 'رُفعت ' + fmt(n, 0) + ' بنود حسب صرف الشهر السابق' : 'الخطة تغطي صرف الشهر السابق'); render(); break;
      }
      case 'sms-enable': if (Native) Native.requestSmsPermission(); break;
      case 'sms-sync': { const n = syncSms(); if (!n) toast('لا توجد رسائل بنك جديدة'); break; }
      case 'sms-resync': { const n = syncSms(periodAt(-2).start.getTime()); if (!n) toast('كل رسائل آخر 3 أشهر مسجلة مسبقاً'); break; }
    }
  });

  document.addEventListener('input', (ev) => {
    const el = ev.target;
    if (el.id === 'tx-q') { state.txFilter.q = el.value; render(); return; }
    if ((el.id === 'd-amount' || el.id === 'd-merchant' || el.id === 'd-note') && state.draft) {
      if (el.id === 'd-amount') { state.draft.orig = el.value; const c = $('#d-conv'); if (c) c.textContent = convLine(state.draft); }
      if (el.id === 'd-merchant') state.draft.merchant = el.value;
      if (el.id === 'd-note') state.draft.note = el.value;
      if (!state.draft.line) state.draft.sec = '';
      const box = $('#d-linebox'); if (box) box.innerHTML = lineBox(state.draft);
      return;
    }
    if (el.dataset.pf) { readParsedField(el); return; }
    if (/^sp-a-/.test(el.id) && state.editing) {
      const e = state.editing, rows = readSplits(), total = e.t.orig ?? e.t.amount, rest = r2(total - rows.reduce((a, sp) => a + sp.amt, 0));
      const foot = $('.splitbox .distfoot span:last-child');
      if (foot) { foot.textContent = Math.abs(rest) < 0.01 ? '✓ موزعة بالكامل' : rest > 0 ? 'غير موزع ' + amtCur(rest, e.t.cur) : 'زيادة ' + amtCur(-rest, e.t.cur); foot.className = Math.abs(rest) < 0.01 ? 'delta-down' : 'delta-up'; }
    }
  });
  document.addEventListener('change', (ev) => {
    const el = ev.target;
    if (el.dataset.dist !== undefined) {
      const pk = periodKey(periodAt(state.offset)), dist = { ...(state.profile.dist || {}) };
      dist[pk] = { ...(dist[pk] || {}), [el.dataset.dist]: el.checked }; setProfile({ dist }); render(); return;
    }
    if (el.id === 'restore-file') { if (el.files && el.files[0]) importBackup(el.files[0]); el.value = ''; return; }
    if (el.id === 'tx-line') { state.txFilter.line = el.value; render(); return; }
    if (el.id === 'tx-wallet') { state.txFilter.wallet = el.value; render(); return; }
    if (el.dataset.pinc !== undefined) { const r = state.parsed[+el.dataset.pinc]; r.include = el.checked; render(); return; }
    if (el.dataset.pf) { readParsedField(el); return; }
    if (el.id === 'd-reimb' && state.draft) { readDraft(); render(); return; }
    if (el.id === 'd-xfer' && state.draft) { readDraft(); render(); const o = $('.moreopts'); if (o) o.open = true; return; }
    if (el.id === 'e-xfer' && state.editing) { state.editing.t = readEditForm(); renderSheet(); return; }
    if (el.id === 'e-reimb' && state.editing) { state.editing.t = readEditForm(); if (state.editing.t.reimb === undefined && el.checked) state.editing.t.reimb = { from: 'الشركة', amt: state.editing.t.orig }; renderSheet(); return; }
    if (el.id === 'e-cur' && state.editing) { state.editing.t = readEditForm(); renderSheet(); return; }
    if (el.id === 'e-inc' && state.editing) { state.editing.t = readEditForm(); renderSheet(); return; }
    if (el.id === 's-income') { const n = toNum(el.value); if (n > 0) { setProfile({ planIncome: r2(n) }); toast('تم تحديث الراتب المخطط'); } return; }
    if (el.id === 's-rate') { const n = toNum(el.value); if (n > 0) { setProfile({ rates: { ...(state.profile.rates || {}), EGP: n } }); toast('تم تحديث سعر الجنيه'); } return; }
    if (el.id === 's-full') { setProfile({ simple: !el.checked }); state.tab = 'home'; render(); return; }
    if (el.id === 's-sauto') { setProfile({ surplusAuto: el.checked }); render(); return; }
    if (el.id === 's-surplus') { setProfile({ surplus: Math.max(0, toNum(el.value) || 0) }); toast('تم الحفظ'); return; }
    if (el.id === 's-sdebt') { setProfile({ surplusDebt: el.value }); toast('تم الحفظ'); return; }
    if (el.id === 's-mesec') { setProfile({ meSec: el.value }); toast('تم الحفظ'); return; }
    if (el.id === 's-early') { setProfile({ earlySalary: el.value === 'on' }); toast('تم الحفظ'); return; }
    if (el.id === 's-start') { setProfile({ startDay: +el.value }); state.offset = 0; sampleCache = null; toast('تم تحديث بداية الشهر'); return; }
    if (el.dataset.wallet !== undefined) {
      const i = +el.dataset.wallet, f = el.dataset.wf, ws = state.profile.wallets.slice(), w = { ...ws[i] };
      if (f === 'n') w.n = el.value.trim() || w.n;
      if (f === 'open') { w.open = toNum(el.value) || 0; w.asof = iso(new Date()); }
      if (f === 'cur') w.cur = el.value;
      if (f === 'budget') w.budget = el.value === '1';
      ws[i] = w; setProfile({ wallets: ws }); state.openSet = 'wallets'; if (f !== 'n') render(); return;
    }
    if (el.dataset.line !== undefined) {
      const i = +el.dataset.line, f = el.dataset.lf, l = state.profile.lines[i];
      if (f === 'n') { if (el.value.trim()) updateLine(i, { n: el.value.trim() }); return; }
      if (f === 't') { updateLine(i, { t: el.value }); return; }
      if (f === 'plan') { const v = Math.max(0, toNum(el.value) || 0); updateLine(i, l.cur === 'EGP' ? { pe: v } : { p: v }); state.openSet = 'lines'; render(); return; }
    }
  });
  document.addEventListener('toggle', (ev) => { const d = ev.target; if (d.dataset && d.dataset.set) state.openSet = d.open ? d.dataset.set : state.openSet === d.dataset.set ? null : state.openSet; }, true);
  document.addEventListener('keydown', (ev) => { if (ev.key === 'Escape' && (state.editing || state.modal)) { state.editing = null; state.modal = null; renderSheet(); } });
  let rz; window.addEventListener('resize', () => { clearTimeout(rz); rz = setTimeout(() => { if (state.tab === 'reports') render(); }, 150); });

  // Android share sheet: a bank SMS shared to the installed web app arrives as ?text=…
  let sharedText = '';
  try {
    const qs = new URLSearchParams(location.search);
    sharedText = [qs.get('title'), qs.get('text')].filter(Boolean).join('\n').trim();
    if (sharedText) history.replaceState(null, '', location.pathname);
  } catch (e) { sharedText = ''; }
  render();
  Store.init().then(() => {
    if (nativeSmsOn()) syncSms();
    if (!sharedText) return;
    state.tab = 'add'; state.addMode = 'sms'; render();
    $('#sms-in').value = sharedText; doParse();
  });
})();

// المتابعة: net position, commitments, debts, money owed, jamiyas, goals and reimbursements.
import { amtCur, commitments, debtLeft, debtsOf, jamState, lineName, lineOf, periodAt, periodKey, periodLabel, rate, realTxns, reimbOf, sumSar, toSar, walletBalance, withSar } from '../model.js';
import { state } from '../state.js';
import { dict, esc, fmt, fmtDate, moneyTxt, parseIso, ymDiff, ymName } from '../util.js';
import { periodBar } from './common.js';

export function renderTrack(el) {
  const p = periodAt(state.offset), pk = periodKey(p);
  const cm = commitments(p);
  const owe = debtsOf('owe'), owed = debtsOf('owed');
  const wallets = state.profile.wallets.map((w) => ({ w, b: walletBalance(w) }));
  const cash = wallets.reduce((a, x) => a + toSar(x.b, x.w.cur), 0);
  const recv = sumSar(owed), debt = sumSar(owe);
  const origOwe = owe.reduce((a, x) => a + toSar(x.orig || x.amount, x.cur), 0);
  const pendR = realTxns().map((t) => ({ t, r: reimbOf(t) })).filter((x) => x.r && x.r.left > 0.009);
  const doneR = realTxns().map((t) => ({ t, r: reimbOf(t) })).filter((x) => x.r && x.r.got > 0).sort((a, b) => (a.t.date < b.t.date ? 1 : -1)).slice(0, 30);
  const byFrom = dict(); pendR.forEach((x) => (byFrom[x.r.from] = byFrom[x.r.from] || []).push(x));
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
      ${items.map(({ t, r }) => `<div class="rowline"><span><bdi>${esc(t.merchant || lineName(lineOf(t)) || '—')}</bdi> <span class="small muted">${esc(fmtDate(parseIso(t.date), { day: 'numeric', month: 'short' }))}${r.amt < (t.orig ?? t.amount) ? ' · من ' + amtCur(t.orig ?? t.amount, t.cur) : ''}${r.got ? ' · استلمت ' + amtCur(r.got, t.cur) : ''}</span></span>
          <span class="btns tight"><b class="num">${amtCur(r.left, t.cur)}</b><button class="btn small-btn" data-modal="reimb-get" data-id="${esc(t.id)}">استلمت</button></span></div>`).join('')}</div>`).join('')
        + `<div class="distfoot"><span>الإجمالي</span><b class="num">${moneyTxt(pendR.reduce((a, x) => a + toSar(x.r.left, x.t.cur), 0))}</b></div>`
        + (doneR.length ? `<details class="rdone"><summary class="small muted">تم استلامه (${doneR.length}) — للتراجع</summary>${doneR.map(({ t, r }) => `<div class="rowline"><span><bdi>${esc(t.merchant || lineName(lineOf(t)) || '—')}</bdi> <span class="small muted">· <bdi>${esc(r.from)}</bdi> · استلمت ${amtCur(r.got, t.cur)}${r.left ? ' · باقي ' + amtCur(r.left, t.cur) : ''}</span></span><button class="btn small-btn ghost" data-act="reimb-undo" data-id="${esc(t.id)}">تراجع</button></div>`).join('')}</details>` : '')
        : doneR.length ? `<div class="empty">لا يوجد مبالغ باقية.</div><details class="rdone"><summary class="small muted">تم استلامه (${doneR.length}) — للتراجع</summary>${doneR.map(({ t, r }) => `<div class="rowline"><span><bdi>${esc(t.merchant || '—')}</bdi> <span class="small muted">· <bdi>${esc(r.from)}</bdi> · ${amtCur(r.got, t.cur)}</span></span><button class="btn small-btn ghost" data-act="reimb-undo" data-id="${esc(t.id)}">تراجع</button></div>`).join('')}</details>`
        : '<div class="empty">عند تسجيل مصروف سيرجع لك كله أو جزء منه (من الشركة أو صديق)، علّم «سيُسترد» فيظهر هنا. وعند استلامه يُسجَّل دخلاً تلقائياً.</div>'}
    </div>`;
}

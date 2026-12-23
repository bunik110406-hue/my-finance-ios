(function () {
  'use strict';

  const STORAGE_KEY = 'my_finance_ios_v1';
  const AI_ENDPOINT = 'https://finance-app-beta-ashen.vercel.app/api/ai';
  const CURRENCIES = ['€', '$', '₴', '₽', '£', 'zł'];
  const LANGS = ['ru', 'uk', 'en', 'de'];
  const COLORS = ['#30D5C8', '#30D158', '#0A84FF', '#FF9F0A', '#FF453A', '#BF5AF2', '#FF375F', '#5E5CE6'];
  const DEFAULT_WIDGET_ORDER = ['hero', 'food', 'piggy', 'fixed', 'goals'];

  /* ===== Native iOS Bridge Helpers ===== */
  function postNative(payload) {
    try {
      if (window.webkit && window.webkit.messageHandlers && window.webkit.messageHandlers.iosBridge) {
        window.webkit.messageHandlers.iosBridge.postMessage(payload);
        return true;
      }
    } catch {}
    return false;
  }

  function iosHaptic(style = 'light') {
    postNative({ type: 'haptic', style });
  }

  /* ===== Date & Number Helpers ===== */
  function round2(n) { return Math.round((Number(n) || 0) * 100) / 100; }
  function parseNum(v, def = 0) {
    const n = Number(String(v ?? '').replace(/\s+/g, '').replace(',', '.'));
    return Number.isFinite(n) ? n : def;
  }
  function pad2(n) { return String(n).padStart(2, '0'); }
  function isMonthId(s) { return typeof s === 'string' && /^\d{4}-\d{2}$/.test(s); }
  function monthIdToIndex(mId) {
    const [y, m] = mId.split('-').map(Number);
    return y * 12 + (m - 1);
  }
  function indexToMonthId(idx) {
    const y = Math.floor(idx / 12);
    const m = (idx % 12) + 1;
    return `${y}-${pad2(m)}`;
  }
  function addMonths(mId, delta) { return indexToMonthId(monthIdToIndex(mId) + delta); }
  function todayInfo() {
    const d = new Date();
    const y = d.getFullYear(), m = d.getMonth() + 1, day = d.getDate();
    return { year: y, month: m, day, monthId: `${y}-${pad2(m)}`, iso: `${y}-${pad2(m)}-${pad2(day)}` };
  }
  function daysInMonth(mId) {
    const [y, m] = mId.split('-').map(Number);
    return new Date(y, m, 0).getDate();
  }
  function defaultDateForMonth(mId) {
    const t = todayInfo();
    if (mId === t.monthId) return t.iso;
    return `${mId}-01`;
  }
  function formatShortDate(iso) {
    if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '';
    const [, m, d] = iso.split('-');
    return `${d}.${m}`;
  }
  function esc(s) {
    return String(s || '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;');
  }

  function detectLang() {
    const nav = String(navigator.language || 'ru').toLowerCase();
    if (nav.startsWith('uk')) return 'uk';
    if (nav.startsWith('de')) return 'de';
    if (nav.startsWith('en')) return 'en';
    return 'ru';
  }

  /* ===== State Model ===== */
  function makeDefaultState() {
    const t = todayInfo();
    return {
      tab: 'budget',
      monthId: t.monthId,
      extraMonthsAhead: 0,
      lang: detectLang(),
      theme: 'auto',
      welcomeDone: false,
      widgetOrder: [...DEFAULT_WIDGET_ORDER],
      settings: { salary: 0, payday: 31, currency: '€', defaultFoodBudget: 0 },
      ios: {
        faceId: false,
        notifAll: true,
        notifPayday: true,
        notifGoals: true,
        notifEvening: true,
        notifEveningTime: '20:30',
        notifMonthEnd: true,
        notifApplePay: true,
      },
      salaryReceived: {},
      foodBudgets: {},
      fixedItems: [],
      fixedPaid: {},
      goals: [],
      piggy: {
        balance: 0,
        monthlyPlan: 0,
        paidMonths: {},
        monthTransfers: {},
        history: [],
      },
      customCats: [],
      expenses: [],
      incomes: [],
    };
  }

  function sanitizeState(raw) {
    const def = makeDefaultState();
    const p = raw && typeof raw === 'object' ? raw : {};
    const lang = LANGS.includes(p.lang) ? p.lang : def.lang;
    const currency = CURRENCIES.includes(p.settings?.currency) ? p.settings.currency : '€';
    let widgetOrder = [...DEFAULT_WIDGET_ORDER];
    if (Array.isArray(p.widgetOrder)) {
      const valid = p.widgetOrder.filter((w) => DEFAULT_WIDGET_ORDER.includes(w));
      if (!valid.includes('food')) {
        const hi = valid.indexOf('hero');
        valid.splice(hi >= 0 ? hi + 1 : 0, 0, 'food');
      }
      const missing = DEFAULT_WIDGET_ORDER.filter((w) => !valid.includes(w));
      widgetOrder = [...new Set([...valid, ...missing])];
    }
    const fixedItems = Array.isArray(p.fixedItems)
      ? p.fixedItems.filter((x) => x && x.label && parseNum(x.amount, 0) > 0).map((x, i) => ({
          id: String(x.id || `fix-${Date.now()}-${i}`),
          label: String(x.label).trim(),
          amount: round2(x.amount),
          scope: x.scope === 'all' || isMonthId(x.scope) ? x.scope : 'all',
          color: String(x.color || COLORS[i % COLORS.length]),
        }))
      : [];

    const goals = Array.isArray(p.goals)
      ? p.goals.filter((x) => x && parseNum(x.total, 0) > 0).map((x, i) => {
          const start = isMonthId(x.startMonth) ? x.startMonth : def.monthId;
          const end = isMonthId(x.deadline) && monthIdToIndex(x.deadline) >= monthIdToIndex(start) ? x.deadline : addMonths(start, 3);
          return {
            id: String(x.id || `goal-${Date.now()}-${i}`),
            kind: x.kind === 'saving' ? 'saving' : 'debt',
            title: String(x.title || 'Goal').trim(),
            total: round2(x.total),
            startMonth: start,
            deadline: end,
            color: String(x.color || (x.kind === 'saving' ? '#30D5C8' : '#FF453A')),
            paidMonths: x.paidMonths && typeof x.paidMonths === 'object' ? x.paidMonths : {},
          };
        })
      : [];

    const piggyRaw = p.piggy && typeof p.piggy === 'object' ? p.piggy : {};
    const piggy = {
      balance: Math.max(0, round2(piggyRaw.balance || 0)),
      monthlyPlan: Math.max(0, round2(piggyRaw.monthlyPlan || 0)),
      paidMonths: piggyRaw.paidMonths && typeof piggyRaw.paidMonths === 'object' ? piggyRaw.paidMonths : {},
      monthTransfers: piggyRaw.monthTransfers && typeof piggyRaw.monthTransfers === 'object' ? piggyRaw.monthTransfers : {},
      history: Array.isArray(piggyRaw.history) ? piggyRaw.history.slice(0, 60) : [],
    };

    const foodBudgets = {};
    if (p.foodBudgets && typeof p.foodBudgets === 'object') {
      for (const [mk, val] of Object.entries(p.foodBudgets)) {
        if (isMonthId(mk)) foodBudgets[mk] = Math.max(0, round2(val));
      }
    }

    const iosRaw = p.ios && typeof p.ios === 'object' ? p.ios : {};
    return {
      tab: p.tab === 'ops' ? 'ops' : 'budget',
      monthId: isMonthId(p.monthId) ? p.monthId : def.monthId,
      extraMonthsAhead: Math.max(0, Math.min(24, Math.round(parseNum(p.extraMonthsAhead, 0)))),
      lang,
      theme: ['auto', 'light', 'dark'].includes(p.theme) ? p.theme : 'auto',
      welcomeDone: Boolean(p.welcomeDone),
      widgetOrder,
      settings: {
        salary: Math.max(0, round2(p.settings?.salary || 0)),
        payday: Math.min(31, Math.max(1, Math.round(parseNum(p.settings?.payday, 31)))),
        currency,
        defaultFoodBudget: Math.max(0, round2(p.settings?.defaultFoodBudget || 0)),
      },
      ios: {
        faceId: Boolean(iosRaw.faceId),
        notifAll: iosRaw.notifAll !== undefined ? Boolean(iosRaw.notifAll) : true,
        notifPayday: iosRaw.notifPayday !== undefined ? Boolean(iosRaw.notifPayday) : true,
        notifGoals: iosRaw.notifGoals !== undefined ? Boolean(iosRaw.notifGoals) : true,
        notifEvening: iosRaw.notifEvening !== undefined ? Boolean(iosRaw.notifEvening) : true,
        notifEveningTime: /^\d{2}:\d{2}$/.test(iosRaw.notifEveningTime || '') ? iosRaw.notifEveningTime : '20:30',
        notifMonthEnd: iosRaw.notifMonthEnd !== undefined ? Boolean(iosRaw.notifMonthEnd) : true,
        notifApplePay: iosRaw.notifApplePay !== undefined ? Boolean(iosRaw.notifApplePay) : true,
      },
      salaryReceived: p.salaryReceived && typeof p.salaryReceived === 'object' ? p.salaryReceived : {},
      foodBudgets,
      fixedItems,
      fixedPaid: p.fixedPaid && typeof p.fixedPaid === 'object' ? p.fixedPaid : {},
      goals,
      piggy,
      customCats: Array.isArray(p.customCats) ? p.customCats : [],
      expenses: Array.isArray(p.expenses) ? p.expenses : [],
      incomes: Array.isArray(p.incomes) ? p.incomes : [],
    };
  }

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return makeDefaultState();
      return sanitizeState(JSON.parse(raw));
    } catch {
      return makeDefaultState();
    }
  }

  let state = loadState();
  let inSettings = false;
  let reorderMode = false;
  let txFilter = 'all';
  let txSearch = '';
  let txModalKind = 'exp';
  let editingTxId = null;
  let selectedTxCat = 'food';
  let selectedTxTarget = 'budget';
  let editingFixId = null;
  let selectedFixScope = 'all';
  let selectedFixColor = COLORS[0];
  let editingGoalId = null;
  let selectedGoalKind = 'debt';
  let piggyModalMode = 'in';
  let piggyLinkToBalance = true;
  let selectedFoodScope = 'all';
  let selectedCatColor = COLORS[2];
  let welcomeLang = state.lang;
  let welcomeCur = state.settings.currency;
  let aiChatLog = [];
  let aiBusy = false;
  let toastTimer = null;
  let activeUndoFn = null;

  /* ===== Translation Helpers ===== */
  function dict() { return (window.I18N && window.I18N[state.lang]) || window.I18N.ru; }
  function tr(key, vars) {
    let s = dict()[key] ?? window.I18N.ru[key] ?? key;
    if (vars && typeof s === 'string') {
      for (const [k, v] of Object.entries(vars)) s = s.replaceAll(`{${k}}`, String(v));
    }
    return s;
  }
  function cur() { return state.settings.currency || '€'; }
  function fmtMoney(n) {
    const r = round2(n);
    const neg = r < 0;
    const abs = Math.abs(r);
    const str = Number.isInteger(abs) ? String(abs) : abs.toFixed(2).replace(/\.?0+$/, '');
    const grouped = str.replace(/\B(?=(\d{3})+(?!\d))/g, ' ');
    return `${neg ? '−' : ''}${grouped} ${cur()}`;
  }
  function makeMonthObj(mId) {
    const [y, m] = mId.split('-').map(Number);
    const d = dict();
    return { id: mId, year: y, month: m, name: d.months[m - 1], short: d.monthsShort[m - 1], days: daysInMonth(mId) };
  }

  function saveState() {
    try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); } catch {}
    syncNativeNotifications();
  }

  function applyTheme() {
    if (state.theme === 'auto') document.documentElement.removeAttribute('data-theme');
    else document.documentElement.setAttribute('data-theme', state.theme);
  }

  function syncNativeNotifications() {
    const t = todayInfo();
    const hasUnpaidGoals = state.goals.some((g) => {
      const slots = goalSchedule(g);
      return slots.some((s) => s.monthId === t.monthId && !(g.paidMonths && g.paidMonths[t.monthId]));
    });
    const mData = calcMonth(t.monthId);
    postNative({
      type: 'syncNotifications',
      lang: state.lang,
      currency: cur(),
      payday: state.settings.payday,
      notifAll: state.ios.notifAll,
      notifPayday: state.ios.notifPayday,
      notifGoals: state.ios.notifGoals,
      notifEvening: state.ios.notifEvening,
      notifEveningTime: state.ios.notifEveningTime,
      notifMonthEnd: state.ios.notifMonthEnd,
      notifApplePay: state.ios.notifApplePay,
      hasUnpaidGoals,
      currentBalance: mData.realBalance,
      piggyBalance: state.piggy.balance,
    });
  }

  /* ===== Core Financial Math (Real Bank Balance + Auto Daily Life Budget) ===== */
  function goalSchedule(g) {
    const sIdx = monthIdToIndex(g.startMonth);
    const eIdx = Math.max(sIdx, Math.min(sIdx + 35, monthIdToIndex(g.deadline)));
    const count = eIdx - sIdx + 1;
    const base = Math.floor((g.total / count) * 100) / 100;
    const slots = [];
    let sum = 0;
    for (let i = 0; i < count; i++) {
      const mId = indexToMonthId(sIdx + i);
      const amount = i === count - 1 ? round2(g.total - sum) : round2(base);
      sum = round2(sum + amount);
      slots.push({ monthId: mId, amount });
    }
    return slots;
  }

  function goalPaidInMonth(g, mId) {
    const pm = g.paidMonths || {};
    let paid = 0;
    for (const entry of Object.values(pm)) {
      if (entry && entry.paidInMonth === mId) paid = round2(paid + parseNum(entry.amount, 0));
    }
    return paid;
  }

  function goalUnpaidInMonth(g, mId) {
    const pm = g.paidMonths || {};
    const own = goalSchedule(g).find((s) => s.monthId === mId);
    return own && !pm[mId] ? own.amount : 0;
  }

  function goalChargeInMonth(g, mId) {
    return round2(goalPaidInMonth(g, mId) + goalUnpaidInMonth(g, mId));
  }

  function goalPaidTotal(g) {
    return round2(Object.values(g.paidMonths || {}).reduce((a, e) => a + parseNum(e?.amount, 0), 0));
  }

  function fixedItemsFor(mId) {
    return state.fixedItems.filter((i) => i.scope === 'all' || i.scope === mId);
  }

  function isFixedPaid(mId, fixId) {
    return Boolean(state.fixedPaid && state.fixedPaid[mId] && state.fixedPaid[mId][fixId]);
  }

  function getFoodBudgetFor(mId) {
    if (state.foodBudgets && Object.prototype.hasOwnProperty.call(state.foodBudgets, mId)) {
      return Math.max(0, round2(state.foodBudgets[mId]));
    }
    return Math.max(0, round2(state.settings.defaultFoodBudget || 0));
  }

  function calcMonth(mId) {
    const mObj = makeMonthObj(mId);
    const t = todayInfo();
    const salEntry = state.salaryReceived[mId] || null;
    const receivedSalary = salEntry ? round2(salEntry.amount) : 0;
    const plannedSalary = salEntry ? round2(salEntry.amount) : round2(state.settings.salary);

    const extraBudget = round2(
      state.incomes
        .filter((x) => x.monthId === mId && x.target === 'budget')
        .reduce((a, x) => a + parseNum(x.amount, 0), 0)
    );

    const fixedList = fixedItemsFor(mId);
    let paidFixed = 0, unpaidFixed = 0;
    fixedList.forEach((f) => {
      const paidRec = state.fixedPaid[mId]?.[f.id];
      if (paidRec) paidFixed = round2(paidFixed + parseNum(paidRec.amount, f.amount));
      else unpaidFixed = round2(unpaidFixed + parseNum(f.amount, 0));
    });
    const allFixed = round2(paidFixed + unpaidFixed);

    let paidGoals = 0, unpaidGoals = 0;
    state.goals.forEach((g) => {
      paidGoals = round2(paidGoals + goalPaidInMonth(g, mId));
      unpaidGoals = round2(unpaidGoals + goalUnpaidInMonth(g, mId));
    });
    const allGoals = round2(paidGoals + unpaidGoals);

    const piggyPlanRec = state.piggy.paidMonths[mId] || null;
    const paidPiggyPlan = piggyPlanRec ? round2(piggyPlanRec.amount) : 0;
    const unpaidPiggyPlan = !piggyPlanRec && state.piggy.monthlyPlan > 0 ? round2(state.piggy.monthlyPlan) : 0;
    const allPiggyPlan = round2(paidPiggyPlan + unpaidPiggyPlan);

    const transferredToPiggy = round2(state.piggy.monthTransfers[mId] || 0);
    let piggyManualNetOut = 0;
    (state.piggy.history || []).forEach((h) => {
      if (!h || !h.fromBalance || h.monthId !== mId) return;
      if (h.kind === 'in') piggyManualNetOut = round2(piggyManualNetOut + parseNum(h.amount, 0));
      else if (h.kind === 'out') piggyManualNetOut = round2(piggyManualNetOut - parseNum(h.amount, 0));
    });

    const mExps = state.expenses.filter((e) => e.monthId === mId);
    const spentFood = round2(mExps.filter((e) => e.cat === 'food').reduce((a, e) => a + parseNum(e.amount, 0), 0));
    const spentPersonal = round2(mExps.filter((e) => e.cat !== 'food').reduce((a, e) => a + parseNum(e.amount, 0), 0));
    const spentAll = round2(spentFood + spentPersonal);

    // POCKET 2: Dedicated Food Account (allocated from Main Account; Food expenses deduct ONLY here!)
    const foodAllocated = getFoodBudgetFor(mId);
    const foodLeft = round2(foodAllocated - spentFood);

    // POCKET 1: Main Account · Personal (deducts paid bills, goals, piggy transfers, food allocation, and personal non-food expenses!)
    const realBalance = round2(
      receivedSalary + extraBudget - paidFixed - paidGoals - paidPiggyPlan - transferredToPiggy - piggyManualNetOut - foodAllocated - spentPersonal
    );

    // Obligations still waiting for a checkmark this month
    const stillToPay = round2(unpaidFixed + unpaidGoals + unpaidPiggyPlan);

    // Planned Personal money remaining after ALL obligations + Food allocation
    const plannedTotalIncome = round2(plannedSalary + extraBudget);
    const plannedPersonalLeft = round2(
      plannedTotalIncome - allFixed - allGoals - allPiggyPlan - transferredToPiggy - piggyManualNetOut - foodAllocated - spentPersonal
    );

    // Dynamic daily allowance + traffic-light status for the Food Pocket
    const isCur = mId === t.monthId;
    const isPast = monthIdToIndex(mId) < monthIdToIndex(t.monthId);
    const daysLeft = isCur ? Math.max(1, mObj.days - t.day + 1) : mObj.days;
    const spentFoodToday = isCur
      ? round2(mExps.filter((e) => e.cat === 'food' && e.isoDate === t.iso).reduce((a, e) => a + parseNum(e.amount, 0), 0))
      : 0;

    const foodAvailAtStartOfToday = round2(foodLeft + spentFoodToday);
    const dailyAllowance = isCur
      ? round2(Math.max(0, foodAvailAtStartOfToday) / daysLeft)
      : round2(Math.max(0, foodLeft) / mObj.days);
    const todayLeft = round2(dailyAllowance - spentFoodToday);
    const nextDaysLeft = Math.max(1, daysLeft - 1);
    const nextDailyPace = round2(Math.max(0, foodLeft) / nextDaysLeft);

    let foodStatus = 'teal';
    if (foodAllocated > 0 && foodLeft <= 0) foodStatus = 'red';
    else if (isCur && foodAllocated > 0 && todayLeft < 0) foodStatus = 'amber';

    return {
      mObj,
      salEntry,
      receivedSalary,
      plannedSalary,
      extraBudget,
      fixedList,
      paidFixed,
      unpaidFixed,
      allFixed,
      paidGoals,
      unpaidGoals,
      allGoals,
      piggyPlanRec,
      paidPiggyPlan,
      unpaidPiggyPlan,
      allPiggyPlan,
      transferredToPiggy,
      piggyManualNetOut,
      spentFood,
      spentPersonal,
      spentAll,
      foodAllocated,
      foodLeft,
      realBalance,
      stillToPay,
      plannedTotalIncome,
      plannedPersonalLeft,
      daysLeft,
      spentFoodToday,
      dailyAllowance,
      todayLeft,
      nextDailyPace,
      foodStatus,
      isCur,
      isPast,
    };
  }

  function getVisibleMonths() {
    const t = todayInfo();
    const refs = [t.monthId, state.monthId];
    state.incomes.forEach((x) => isMonthId(x.monthId) && refs.push(x.monthId));
    state.expenses.forEach((x) => isMonthId(x.monthId) && refs.push(x.monthId));
    state.fixedItems.forEach((x) => isMonthId(x.scope) && refs.push(x.scope));
    state.goals.forEach((g) => { refs.push(g.startMonth, g.deadline); });
    const todayIdx = monthIdToIndex(t.monthId);
    const startIdx = Math.max(todayIdx - 12, Math.min(todayIdx, ...refs.map(monthIdToIndex)));
    const endIdx = Math.min(todayIdx + 36, Math.max(todayIdx + 5 + state.extraMonthsAhead, ...refs.map(monthIdToIndex)));
    const out = [];
    for (let i = startIdx; i <= endIdx; i++) out.push(makeMonthObj(indexToMonthId(i)));
    return out;
  }

  function getCats() {
    return [
      { id: 'food', label: tr('catFood'), color: '#30D5C8', builtin: true },
      { id: 'free', label: tr('catFree'), color: '#0A84FF', builtin: true },
      ...state.customCats.map((c) => ({ id: c.id, label: c.label, color: c.color || '#BF5AF2', builtin: false })),
    ];
  }

  function catById(id) {
    return getCats().find((c) => c.id === id) || { id: 'free', label: tr('catFree'), color: '#0A84FF' };
  }

  function getRecentNotes() {
    const seen = new Set();
    const out = [];
    for (let i = state.expenses.length - 1; i >= 0 && out.length < 4; i--) {
      const n = String(state.expenses[i].note || '').trim();
      if (n && !seen.has(n.toLowerCase())) {
        seen.add(n.toLowerCase());
        out.push(n);
      }
    }
    const defs = dict().defQuickNotes || ['Lidl', 'Edeka', 'Coffee'];
    for (const d of defs) {
      if (out.length >= 4) break;
      if (!seen.has(d.toLowerCase())) { seen.add(d.toLowerCase()); out.push(d); }
    }
    return out;
  }

  /* ===== Toast with Optional Undo ===== */
  function showToast(msg, undoFn) {
    const el = document.getElementById('ios-toast');
    const txt = document.getElementById('toast-msg');
    const btn = document.getElementById('toast-undo');
    txt.textContent = msg;
    activeUndoFn = undoFn || null;
    btn.textContent = tr('toastUndo');
    btn.classList.toggle('hidden', !undoFn);
    el.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => { el.classList.remove('show'); activeUndoFn = null; }, undoFn ? 4500 : 2500);
  }

  /* ===== Rendering ===== */
  function applyWidgetOrder() {
    const container = document.getElementById('home-widgets');
    state.widgetOrder.forEach((key) => {
      const el = container.querySelector(`[data-widget="${key}"]`);
      if (el) container.appendChild(el);
    });
  }

  function renderMonths() {
    const strip = document.getElementById('month-strip');
    const months = getVisibleMonths();
    const t = todayInfo();
    strip.innerHTML = months.map((m) => {
      const yr = m.year !== t.year ? ` ’${String(m.year).slice(2)}` : '';
      return `<button class="month-pill${m.id === state.monthId ? ' active' : ''}" data-mid="${m.id}">${esc(m.short)}${yr}</button>`;
    }).join('') + `<button class="month-pill add-m" id="add-month-btn">${esc(tr('addMonth'))}</button>`;
  }

  function renderHero(m) {
    document.getElementById('hero-title-lbl').textContent = tr('heroTitle');
    const pill = document.getElementById('salary-pill');
    const chk = document.getElementById('salary-check');
    const pillTxt = document.getElementById('salary-pill-txt');
    if (m.salEntry) {
      pill.classList.add('received');
      chk.className = 'ios-check checked green';
      chk.innerHTML = '✓';
      pillTxt.textContent = tr('salaryGot', { v: fmtMoney(m.salEntry.amount) });
    } else {
      pill.classList.remove('received');
      chk.className = 'ios-check';
      chk.innerHTML = '';
      pillTxt.textContent = state.settings.salary > 0
        ? tr('salaryAsk', { v: fmtMoney(state.settings.salary) })
        : tr('salaryAskZero');
    }

    const balEl = document.getElementById('hero-balance');
    balEl.textContent = fmtMoney(m.realBalance);
    balEl.classList.toggle('negative', m.realBalance < 0);

    document.getElementById('open-exp-btn').textContent = tr('btnExpense');
    document.getElementById('open-inc-btn').textContent = tr('btnIncome');

    document.getElementById('still-to-pay-txt').textContent = m.stillToPay > 0
      ? tr('stillToPay', { v: fmtMoney(m.stillToPay) })
      : tr('allPaid');
    const afterPlanEl = document.getElementById('hero-after-plan-txt');
    afterPlanEl.textContent = m.plannedTotalIncome > 0
      ? tr('heroAfterPlan', { v: fmtMoney(m.plannedPersonalLeft) })
      : '';
    const trBtn = document.getElementById('transfer-piggy-btn');
    trBtn.textContent = tr('toPiggyBtn');
    trBtn.style.opacity = m.realBalance > 0 ? '1' : '0.45';
  }

  function renderFoodCard(m) {
    document.getElementById('food-card-title-lbl').textContent = tr('foodCardTitle');
    const fBal = document.getElementById('food-balance');
    fBal.textContent = fmtMoney(m.foodLeft);
    fBal.style.color = m.foodLeft < 0 ? 'var(--red)' : 'var(--teal)';

    document.getElementById('open-food-exp-btn').textContent = tr('foodSpendBtn');
    document.getElementById('open-food-set-btn').textContent = tr('foodSetBtn');

    const box = document.getElementById('food-box');
    box.className = `life-box status-${m.foodStatus}`;
    const subL = document.getElementById('food-sub-left');
    const dailyVal = document.getElementById('food-daily-val');
    const fill = document.getElementById('food-bar-fill');
    const hintEl = document.getElementById('food-hint-lbl');
    const subR = document.getElementById('food-sub-right');

    if (m.foodAllocated <= 0) {
      subL.textContent = tr('foodAllocatedSub', { left: fmtMoney(m.foodLeft), budget: fmtMoney(0) });
      dailyVal.textContent = '—';
      fill.style.width = '0%';
      hintEl.textContent = tr('foodSetHint');
      subR.textContent = '';
    } else {
      const pct = Math.min(100, Math.max(0, Math.round((m.spentFood / m.foodAllocated) * 100)));
      fill.style.width = `${pct}%`;
      subL.textContent = tr('foodAllocatedSub', { left: fmtMoney(m.foodLeft), budget: fmtMoney(m.foodAllocated) });

      if (m.foodLeft <= 0) {
        dailyVal.textContent = tr('lifeEmpty');
        hintEl.textContent = '';
        subR.textContent = '';
      } else {
        const paceToShow = (m.isCur && m.todayLeft < 0) ? m.nextDailyPace : m.dailyAllowance;
        dailyVal.textContent = tr('lifePerDay', { v: fmtMoney(paceToShow) });
        hintEl.textContent = m.isCur
          ? (m.todayLeft >= 0 ? tr('lifeTodayLeft', { v: fmtMoney(m.todayLeft) }) : tr('lifeTodayOver', { v: fmtMoney(Math.abs(m.todayLeft)) }))
          : `${m.mObj.days} d`;
        subR.textContent = `${pct}%`;
      }
    }
  }

  function renderPiggy(m) {
    document.getElementById('piggy-title-lbl').textContent = tr('piggyTitle');
    document.getElementById('piggy-balance').textContent = fmtMoney(state.piggy.balance);
    document.getElementById('piggy-put-btn').textContent = tr('piggyPut');
    document.getElementById('piggy-take-btn').textContent = tr('piggyTake');
    document.getElementById('piggy-plan-edit-inline').textContent = tr('piggyPlanEdit');

    const chk = document.getElementById('piggy-plan-check');
    const txt = document.getElementById('piggy-plan-txt');
    if (state.piggy.monthlyPlan <= 0 && !m.piggyPlanRec) {
      chk.className = 'ios-check';
      chk.innerHTML = '';
      txt.textContent = tr('piggyPlanNone');
    } else if (m.piggyPlanRec) {
      chk.className = 'ios-check checked green';
      chk.innerHTML = '✓';
      txt.textContent = tr('piggyPlanDone', { v: fmtMoney(m.piggyPlanRec.amount) });
    } else {
      chk.className = 'ios-check';
      chk.innerHTML = '';
      txt.textContent = tr('piggyPlanLabel', { v: fmtMoney(state.piggy.monthlyPlan) });
    }

    const histEl = document.getElementById('piggy-hist');
    const recent = state.piggy.history.slice(0, 6);
    if (!recent.length) {
      histEl.innerHTML = `<div style="font-size:12.5px; color:var(--ink-3);">${esc(tr('piggyEmptyHist'))}</div>`;
    } else {
      histEl.innerHTML = recent.map((h) => {
        const sign = h.kind === 'out' ? '−' : '+';
        const col = h.kind === 'out' ? 'var(--red)' : 'var(--green)';
        return `<div class="piggy-hist-row">
          <span style="min-width:0; overflow:hidden; text-overflow:ellipsis; white-space:nowrap;">${esc(h.note)} · <span style="color:var(--ink-3);">${esc(h.date)}</span></span>
          <div class="piggy-hist-right">
            <span class="num" style="font-weight:600; color:${col};">${sign}${fmtMoney(h.amount)}</span>
            <button type="button" class="piggy-hist-del" data-del-piggy="${esc(h.id)}" aria-label="Delete">×</button>
          </div>
        </div>`;
      }).join('');
    }
  }

  function renderFixed(m) {
    document.getElementById('fixed-title-lbl').textContent = tr('fixedTitle');
    document.getElementById('add-fixed-btn').textContent = tr('addBtn');
    const sub = document.getElementById('fixed-sub-lbl');
    sub.textContent = m.fixedList.length
      ? `${fmtMoney(m.paidFixed)} / ${fmtMoney(m.allFixed)}`
      : '';

    const listEl = document.getElementById('fixed-list');
    if (!m.fixedList.length) {
      listEl.innerHTML = `<div class="goal-empty">${esc(tr('fixedEmpty'))}</div>`;
      return;
    }

    listEl.innerHTML = m.fixedList.map((f) => {
      const paid = isFixedPaid(state.monthId, f.id);
      const scopeTxt = f.scope === 'all'
        ? tr('scopeAll')
        : tr('scopeOne', { m: makeMonthObj(f.scope).short, y: f.scope.slice(0, 4) });
      return `<div class="fixed-row${paid ? ' is-paid' : ''}" data-fix-id="${esc(f.id)}">
        <button class="ios-check${paid ? ' checked green' : ''}" data-fix-toggle="${esc(f.id)}" aria-label="Toggle paid">${paid ? '✓' : ''}</button>
        <span class="color-bar" style="background:${esc(f.color)};"></span>
        <div class="fixed-body" data-fix-edit="${esc(f.id)}">
          <div class="fixed-info">
            <div class="fixed-name">${esc(f.label)}</div>
            <div class="fixed-scope">${esc(scopeTxt)}</div>
          </div>
          <div class="fixed-amt num">${fmtMoney(f.amount)}</div>
        </div>
      </div>`;
    }).join('');
  }

  function renderGoals(m) {
    document.getElementById('goals-title-lbl').textContent = tr('goalsTitle');
    document.getElementById('add-goal-btn').textContent = tr('addBtn');
    document.getElementById('goals-sub-lbl').textContent = state.goals.length
      ? `${fmtMoney(m.paidGoals)} / ${fmtMoney(m.allGoals)}`
      : '';

    const listEl = document.getElementById('goals-list');
    if (!state.goals.length) {
      listEl.innerHTML = `<div class="goal-empty">${esc(tr('goalsEmpty'))}</div>`;
      return;
    }

    listEl.innerHTML = state.goals.map((g) => {
      const slots = goalSchedule(g);
      const paidTotal = goalPaidTotal(g);
      const pct = Math.min(100, Math.round((paidTotal / g.total) * 100));
      const pm = g.paidMonths || {};
      const curSlot = slots.find((s) => s.monthId === state.monthId);
      const curPaidEarly = curSlot && pm[state.monthId] && pm[state.monthId].paidInMonth !== state.monthId;

      const chipsHtml = slots.map((s) => {
        const entry = pm[s.monthId];
        const mName = makeMonthObj(s.monthId).short;
        let cls = 'goal-m-chip';
        let icon = '☐';
        let extra = '';
        if (entry) {
          icon = '☑';
          if (entry.paidInMonth && entry.paidInMonth !== s.monthId) {
            cls += ' is-early';
            extra = ` · ${tr('goalPaidEarlyBadge', { m: makeMonthObj(entry.paidInMonth).short })}`;
          } else {
            cls += ' is-paid';
          }
        } else if (s.monthId === state.monthId) {
          cls += ' is-cur';
        }
        return `<button class="${cls}" data-goal-m="${esc(g.id)}|${esc(s.monthId)}">${icon} ${esc(mName)} · <span class="num">${fmtMoney(s.amount)}</span>${esc(extra)}</button>`;
      }).join('');

      return `<div class="goal-item kind-${esc(g.kind)}">
        <div class="goal-head">
          <div data-goal-edit="${esc(g.id)}" style="flex:1; min-width:0; cursor:pointer;">
            <span class="goal-tag ${esc(g.kind)}">${g.kind === 'debt' ? '💳 ' + esc(tr('goalTagDebt')) : '🎯 ' + esc(tr('goalTagSaving'))}</span>
            ${curPaidEarly ? `<span class="goal-tag saving" style="margin-left:4px;">${esc(tr('goalFreeMonth'))}</span>` : ''}
            <div class="goal-name">${esc(g.title)}</div>
          </div>
          <div class="num" style="text-align:right; font-size:13px; font-weight:600; color:var(--ink-2);" data-goal-edit="${esc(g.id)}">
            ${esc(tr('goalPaidOf', { p: fmtMoney(paidTotal), t: fmtMoney(g.total) }))}
          </div>
        </div>
        <div class="goal-progress-bar"><div class="goal-progress-fill" style="width:${pct}%;"></div></div>
        <div class="goal-months">${chipsHtml}</div>
      </div>`;
    }).join('');
  }

  function renderOps() {
    document.getElementById('ops-chart-title').textContent = tr('opsChartTitle');
    document.getElementById('ops-search').placeholder = tr('searchPh');
    document.getElementById('seg-all').textContent = tr('segAll');
    document.getElementById('seg-exp').textContent = tr('segExp');
    document.getElementById('seg-inc').textContent = tr('segInc');

    // Category Donut Chart
    const mExps = state.expenses.filter((e) => e.monthId === state.monthId);
    const totalExp = round2(mExps.reduce((a, e) => a + parseNum(e.amount, 0), 0));
    const chartBody = document.getElementById('ops-chart-body');
    if (totalExp <= 0) {
      chartBody.innerHTML = `<div class="goal-empty">${esc(tr('opsChartEmpty'))}</div>`;
    } else {
      const byCat = {};
      mExps.forEach((e) => { byCat[e.cat] = round2((byCat[e.cat] || 0) + parseNum(e.amount, 0)); });
      const rows = Object.entries(byCat)
        .map(([id, sum]) => ({ cat: catById(id), sum }))
        .sort((a, b) => b.sum - a.sum);
      const R = 48, C = 2 * Math.PI * R;
      let offset = 0;
      const segs = rows.map((r) => {
        const len = (r.sum / totalExp) * C;
        const el = `<circle cx="63" cy="63" r="${R}" fill="none" stroke="${esc(r.cat.color)}" stroke-width="14" stroke-dasharray="${len.toFixed(2)} ${(C - len).toFixed(2)}" stroke-dashoffset="${(-offset).toFixed(2)}" transform="rotate(-90 63 63)" />`;
        offset += len;
        return el;
      }).join('');
      const legend = rows.map((r) => `
        <div class="legend-row">
          <div class="legend-left">
            <span class="legend-dot" style="background:${esc(r.cat.color)};"></span>
            <span class="legend-name">${esc(r.cat.label)}</span>
          </div>
          <span class="num" style="font-weight:600;">${fmtMoney(r.sum)}</span>
        </div>`).join('');
      chartBody.innerHTML = `<div class="donut-wrap">
        <div class="donut-svg-box">
          <svg width="126" height="126" viewBox="0 0 126 126">
            <circle cx="63" cy="63" r="${R}" fill="none" stroke="rgba(120,120,128,0.16)" stroke-width="14"/>
            ${segs}
          </svg>
          <div class="donut-center">
            <span class="donut-center-lbl">${esc(tr('opsTotal'))}</span>
            <span class="donut-center-val num">${fmtMoney(totalExp)}</span>
          </div>
        </div>
        <div class="donut-legend">${legend}</div>
      </div>`;
    }

    // Unified Activity Feed (with Swipe-Left-to-Delete!)
    const q = txSearch.trim().toLowerCase();
    const items = [];
    if (txFilter !== 'inc') {
      state.expenses.filter((e) => e.monthId === state.monthId).forEach((e) => {
        const c = catById(e.cat);
        if (q && !`${e.note || ''} ${c.label}`.toLowerCase().includes(q)) return;
        items.push({ kind: 'exp', id: e.id, iso: e.isoDate, date: e.date, amount: e.amount, title: e.note || c.label, sub: c.label, color: c.color, source: e.source });
      });
    }
    if (txFilter !== 'exp') {
      state.incomes.filter((i) => i.monthId === state.monthId).forEach((i) => {
        const sub = i.target === 'piggy' ? tr('tPiggy') : tr('tBudget');
        if (q && !`${i.note || ''} ${sub}`.toLowerCase().includes(q)) return;
        items.push({ kind: 'inc', id: i.id, iso: i.isoDate, date: i.date, amount: i.amount, title: i.note || tr('incDefaultNote'), sub, color: '#30D158' });
      });
    }
    items.sort((a, b) => String(b.iso || '').localeCompare(String(a.iso || '')) || String(b.id).localeCompare(String(a.id)));

    const listEl = document.getElementById('ops-list');
    if (!items.length) {
      listEl.innerHTML = `<div class="goal-empty">${esc(tr('opsEmpty', { m: makeMonthObj(state.monthId).name }))}</div>`;
      return;
    }

    listEl.innerHTML = items.map((it) => `
      <div class="tx-swipe-wrap" data-swipe-kind="${it.kind}" data-swipe-id="${esc(it.id)}">
        <button class="tx-delete-bg" data-del-tx="${it.kind}|${esc(it.id)}">${esc(tr('swipeDel'))}</button>
        <div class="tx-row-fg" data-edit-tx="${it.kind}|${esc(it.id)}">
          <div class="tx-row-left">
            <div class="tx-dot-icon" style="background:${esc(it.color)}24; color:${esc(it.color)};">${it.kind === 'inc' ? '+' : '−'}</div>
            <div style="min-width:0;">
              <div class="tx-title">${esc(it.title)}</div>
              <div class="tx-meta">
                <span>${esc(it.sub)} · ${esc(it.date)}</span>
                ${it.source === 'applepay' ? '<span class="ap-badge"> Pay</span>' : ''}
              </div>
            </div>
          </div>
          <div class="tx-amt num${it.kind === 'inc' ? ' inc' : ''}">${it.kind === 'inc' ? '+' : '−'}${fmtMoney(it.amount)}</div>
        </div>
      </div>`).join('');

    bindSwipeRows();
  }

  function renderSettings() {
    document.getElementById('close-settings-btn').textContent = tr('backBtn');
    document.getElementById('sec-security-lbl').textContent = tr('secSecurity');
    document.getElementById('set-faceid-lbl').textContent = tr('setFaceId');
    document.getElementById('set-faceid-sub').textContent = tr('setFaceIdSub');
    document.getElementById('sec-notif-lbl').textContent = tr('secNotif');
    document.getElementById('set-notif-all-lbl').textContent = tr('setNotifAll');
    document.getElementById('set-notif-payday-lbl').textContent = tr('setNotifPayday');
    document.getElementById('set-notif-payday-sub').textContent = tr('setNotifPaydaySub');
    document.getElementById('set-notif-goals-lbl').textContent = tr('setNotifGoals');
    document.getElementById('set-notif-goals-sub').textContent = tr('setNotifGoalsSub');
    document.getElementById('set-notif-evening-lbl').textContent = tr('setNotifEvening');
    document.getElementById('set-notif-evening-sub').textContent = tr('setNotifEveningSub');
    document.getElementById('set-notif-monthend-lbl').textContent = tr('setNotifMonthEnd');
    document.getElementById('set-notif-monthend-sub').textContent = tr('setNotifMonthEndSub');
    document.getElementById('set-notif-ap-lbl').textContent = tr('setNotifApplePay');
    document.getElementById('set-notif-ap-sub').textContent = tr('setNotifApplePaySub');
    document.getElementById('sec-ap-lbl').textContent = tr('secApplePay');
    document.getElementById('ap-guide-html').innerHTML = tr('apGuideHtml');
    document.getElementById('ap-open-shortcuts-btn').textContent = tr('apOpenBtn');
    document.getElementById('ap-test-btn').textContent = tr('apTestBtn');
    document.getElementById('sec-general-lbl').textContent = tr('secGeneral');
    document.getElementById('set-salary-lbl').textContent = tr('setSalary');
    document.getElementById('set-payday-lbl').textContent = tr('setPayday');
    document.getElementById('set-cur-lbl').textContent = tr('setCurrency');
    document.getElementById('set-lang-lbl').textContent = tr('setLang');
    document.getElementById('set-theme-lbl').textContent = tr('setTheme');
    document.getElementById('opt-th-auto').textContent = tr('thAuto');
    document.getElementById('opt-th-dark').textContent = tr('thDark');
    document.getElementById('opt-th-light').textContent = tr('thLight');
    document.getElementById('set-cats-lbl').textContent = tr('setCats');
    document.getElementById('set-cats-sub').textContent = tr('setCatsSub');
    document.getElementById('open-cat-btn').textContent = tr('addBtn');
    document.getElementById('sec-owner-lbl').textContent = tr('secOwner');
    document.getElementById('owner-title-lbl').textContent = tr('ownerTitle');
    document.getElementById('owner-link').textContent = tr('ownerBtn');
    document.getElementById('sec-data-lbl').textContent = tr('secData');
    document.getElementById('export-lbl').textContent = tr('exportBtn');
    document.getElementById('import-lbl').textContent = tr('importBtn');
    document.getElementById('reset-lbl').textContent = tr('resetBtn');

    document.getElementById('sw-faceid').checked = state.ios.faceId;
    document.getElementById('sw-notif-all').checked = state.ios.notifAll;
    document.getElementById('sw-notif-payday').checked = state.ios.notifPayday;
    document.getElementById('sw-notif-goals').checked = state.ios.notifGoals;
    document.getElementById('sw-notif-evening').checked = state.ios.notifEvening;
    document.getElementById('inp-notif-time').value = state.ios.notifEveningTime;
    document.getElementById('sw-notif-monthend').checked = state.ios.notifMonthEnd;
    document.getElementById('sw-notif-ap').checked = state.ios.notifApplePay;
    document.querySelectorAll('.notif-child-row').forEach((r) => r.classList.toggle('disabled-row', !state.ios.notifAll));

    document.getElementById('inp-set-salary').value = state.settings.salary || '';
    document.getElementById('inp-set-payday').value = state.settings.payday || 31;
    document.getElementById('sel-currency').value = state.settings.currency;
    document.getElementById('sel-lang').value = state.lang;
    document.getElementById('sel-theme').value = state.theme;

    const catsBox = document.getElementById('custom-cats-list');
    if (!state.customCats.length) {
      catsBox.innerHTML = '';
    } else {
      catsBox.innerHTML = `<div class="chips-row">${state.customCats.map((c) => `
        <button class="chip-btn" data-del-cat="${esc(c.id)}" style="border-color:${esc(c.color)}55;">
          <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${esc(c.color)};margin-right:5px;"></span>${esc(c.label)} ×
        </button>`).join('')}</div>`;
    }
  }

  function render() {
    applyTheme();
    const titleEl = document.getElementById('nav-title');
    if (inSettings) {
      titleEl.textContent = tr('setTitle');
    } else if (state.tab === 'ops') {
      titleEl.textContent = tr('tabOps');
    } else {
      titleEl.textContent = tr('appName');
    }

    document.getElementById('nav-main-actions').classList.toggle('hidden', inSettings);
    document.getElementById('nav-settings-actions').classList.toggle('hidden', !inSettings);
    document.getElementById('toggle-reorder-btn').classList.toggle('hidden', state.tab !== 'budget' || inSettings);
    document.getElementById('toggle-reorder-btn').classList.toggle('active', reorderMode);
    document.getElementById('month-strip').classList.toggle('hidden', inSettings);
    document.getElementById('ios-tabbar').classList.toggle('hidden', inSettings);

    document.getElementById('view-budget').classList.toggle('hidden', inSettings || state.tab !== 'budget');
    document.getElementById('view-ops').classList.toggle('hidden', inSettings || state.tab !== 'ops');
    document.getElementById('view-settings').classList.toggle('hidden', !inSettings);

    document.getElementById('tab-budget').classList.toggle('active', state.tab === 'budget');
    document.getElementById('tab-ops').classList.toggle('active', state.tab === 'ops');
    document.getElementById('tab-budget-lbl').textContent = tr('tabBudget');
    document.getElementById('tab-ops-lbl').textContent = tr('tabOps');

    const widgetsEl = document.getElementById('home-widgets');
    widgetsEl.classList.toggle('reorder-mode', reorderMode);
    document.getElementById('reorder-banner').classList.toggle('hidden', !reorderMode || state.tab !== 'budget' || inSettings);
    document.getElementById('reorder-hint-txt').textContent = tr('reorderHint');
    document.getElementById('reorder-done-btn').textContent = tr('reorderDone');
    widgetsEl.querySelectorAll('.ios-card').forEach((c) => c.classList.toggle('reorder-active', reorderMode));

    if (!inSettings) {
      renderMonths();
      const m = calcMonth(state.monthId);
      if (state.tab === 'budget') {
        applyWidgetOrder();
        renderHero(m);
        renderFoodCard(m);
        renderPiggy(m);
        renderFixed(m);
        renderGoals(m);
      } else {
        renderOps();
      }
    } else {
      renderSettings();
    }

    if (!state.welcomeDone) openWelcome();
  }

  /* ===== TRUE LIVE NATIVE-FEELING DRAG-AND-DROP (with Floating Card + Slot Placeholder!) ===== */
  function initLiveDragAndDrop() {
    const stack = document.getElementById('home-widgets');
    let dragging = null;
    let slot = null;
    let offsetY = 0;
    let startX = 0, startY = 0;
    let lpTimer = null;
    let scrollRaf = null;
    let lastClientY = 0;

    function startDrag(card, clientY) {
      if (dragging) return;
      iosHaptic('medium');
      if (!reorderMode) {
        reorderMode = true;
        stack.classList.add('reorder-mode');
        document.getElementById('reorder-banner').classList.remove('hidden');
        document.getElementById('toggle-reorder-btn').classList.add('active');
        stack.querySelectorAll('.ios-card').forEach((c) => c.classList.toggle('reorder-active', true));
      }

      const rect = card.getBoundingClientRect();
      offsetY = clientY - rect.top;
      lastClientY = clientY;

      slot = document.createElement('div');
      slot.className = 'drag-slot';
      slot.style.height = `${rect.height}px`;
      slot.textContent = tr('dropHere');
      stack.insertBefore(slot, card);

      card.style.left = `${rect.left}px`;
      card.style.top = `${rect.top}px`;
      card.style.width = `${rect.width}px`;
      card.classList.add('is-dragging');
      dragging = card;

      const autoScroll = () => {
        if (!dragging) return;
        const vh = window.innerHeight;
        if (lastClientY < 96) window.scrollBy(0, -8);
        else if (lastClientY > vh - 110) window.scrollBy(0, 8);
        scrollRaf = requestAnimationFrame(autoScroll);
      };
      scrollRaf = requestAnimationFrame(autoScroll);
    }

    function moveDrag(clientY) {
      if (!dragging || !slot) return;
      lastClientY = clientY;
      dragging.style.top = `${clientY - offsetY}px`;

      const siblings = [...stack.children].filter((el) => el !== dragging && el !== slot);
      for (const sib of siblings) {
        const r = sib.getBoundingClientRect();
        const mid = r.top + r.height / 2;
        if (clientY < mid) {
          if (slot.nextSibling !== sib) {
            stack.insertBefore(slot, sib);
            iosHaptic('selection');
          }
          return;
        }
      }
      if (stack.lastElementChild !== slot) {
        stack.appendChild(slot);
        iosHaptic('selection');
      }
    }

    function endDrag() {
      clearTimeout(lpTimer);
      if (scrollRaf) { cancelAnimationFrame(scrollRaf); scrollRaf = null; }
      if (!dragging || !slot) return;

      stack.insertBefore(dragging, slot);
      slot.remove();
      slot = null;
      dragging.classList.remove('is-dragging');
      dragging.style.left = '';
      dragging.style.top = '';
      dragging.style.width = '';
      dragging = null;

      state.widgetOrder = [...stack.querySelectorAll('.ios-card')].map((el) => el.dataset.widget);
      iosHaptic('light');
      saveState();
    }

    stack.addEventListener('touchstart', (e) => {
      if (e.touches.length !== 1) return;
      const t = e.touches[0];
      const handle = e.target.closest('[data-drag-handle]');
      const card = e.target.closest('.ios-card');
      if (!card) return;
      if (handle) {
        e.preventDefault();
        startDrag(card, t.clientY);
        return;
      }
      if (e.target.closest('button, input, select, a')) return;
      startX = t.clientX;
      startY = t.clientY;
      clearTimeout(lpTimer);
      lpTimer = setTimeout(() => startDrag(card, startY), 380);
    }, { passive: false });

    window.addEventListener('touchmove', (e) => {
      if (dragging) {
        e.preventDefault();
        moveDrag(e.touches[0].clientY);
      } else if (lpTimer && e.touches.length === 1) {
        const dx = Math.abs(e.touches[0].clientX - startX);
        const dy = Math.abs(e.touches[0].clientY - startY);
        if (dx > 10 || dy > 10) { clearTimeout(lpTimer); lpTimer = null; }
      }
    }, { passive: false });

    window.addEventListener('touchend', endDrag);
    window.addEventListener('touchcancel', endDrag);

    // Mouse fallback for desktop preview
    stack.addEventListener('mousedown', (e) => {
      const handle = e.target.closest('[data-drag-handle]');
      const card = e.target.closest('.ios-card');
      if (handle && card) {
        e.preventDefault();
        startDrag(card, e.clientY);
      }
    });
    window.addEventListener('mousemove', (e) => { if (dragging) moveDrag(e.clientY); });
    window.addEventListener('mouseup', endDrag);
  }

  /* ===== Native iOS Swipe-Left-to-Delete on Transactions ===== */
  function bindSwipeRows() {
    let openFg = null;
    document.querySelectorAll('.tx-row-fg').forEach((fg) => {
      let sx = 0, sy = 0, curX = 0, locked = null;
      fg.addEventListener('touchstart', (e) => {
        if (openFg && openFg !== fg) { openFg.style.transform = 'translateX(0)'; openFg = null; }
        sx = e.touches[0].clientX;
        sy = e.touches[0].clientY;
        curX = fg.dataset.open === '1' ? -84 : 0;
        locked = null;
        fg.style.transition = 'none';
      }, { passive: true });

      fg.addEventListener('touchmove', (e) => {
        const dx = e.touches[0].clientX - sx;
        const dy = e.touches[0].clientY - sy;
        if (locked === null && (Math.abs(dx) > 8 || Math.abs(dy) > 8)) {
          locked = Math.abs(dx) > Math.abs(dy) ? 'x' : 'y';
        }
        if (locked === 'x') {
          const next = Math.max(-92, Math.min(0, curX + dx));
          fg.style.transform = `translateX(${next}px)`;
        }
      }, { passive: true });

      fg.addEventListener('touchend', (e) => {
        fg.style.transition = '';
        if (locked !== 'x') return;
        const dx = e.changedTouches[0].clientX - sx;
        const finalX = curX + dx;
        if (finalX < -42) {
          fg.style.transform = 'translateX(-84px)';
          fg.dataset.open = '1';
          openFg = fg;
          iosHaptic('light');
        } else {
          fg.style.transform = 'translateX(0)';
          fg.dataset.open = '0';
          if (openFg === fg) openFg = null;
        }
      });
    });
  }

  /* ===== Modals & Actions ===== */
  function openTxModal(kind, editId = null, defaultCat = 'free') {
    txModalKind = kind;
    editingTxId = editId;
    const isExp = kind === 'exp';
    const rec = editId
      ? (isExp ? state.expenses : state.incomes).find((x) => x.id === editId)
      : null;

    document.getElementById('tx-modal-title').textContent = editId
      ? tr(isExp ? 'mExpEdit' : 'mIncEdit')
      : tr(isExp ? 'mExpTitle' : 'mIncTitle');
    document.getElementById('tx-amt-lbl').textContent = tr('mAmount', { c: cur() });
    document.getElementById('tx-cat-lbl').textContent = tr('mCat');
    document.getElementById('tx-target-lbl').textContent = tr('mTarget');
    document.getElementById('tx-note-lbl').textContent = tr('mNote');
    document.getElementById('tx-note').placeholder = tr('mNotePh');
    document.getElementById('tx-date-lbl').textContent = tr('mDate');
    document.getElementById('tx-save-btn').textContent = tr('saveBtn');
    document.getElementById('tx-del-btn').textContent = tr('deleteBtn');
    document.getElementById('tx-del-btn').classList.toggle('hidden', !editId);

    document.getElementById('tx-cat-field').classList.toggle('hidden', !isExp);
    document.getElementById('tx-target-field').classList.toggle('hidden', isExp);

    document.getElementById('tx-amt').value = rec ? rec.amount : '';
    document.getElementById('tx-note').value = rec ? rec.note : '';
    document.getElementById('tx-date').value = rec ? rec.isoDate : defaultDateForMonth(state.monthId);

    if (isExp) {
      selectedTxCat = rec ? rec.cat : defaultCat;
      renderTxCatChips();
      const qn = document.getElementById('tx-quick-notes');
      qn.innerHTML = getRecentNotes().map((n) => `<button type="button" class="chip-btn" data-qnote="${esc(n)}">${esc(n)}</button>`).join('');
    } else {
      selectedTxTarget = rec ? rec.target : 'budget';
      renderTxTargetChips();
      document.getElementById('tx-quick-notes').innerHTML = '';
    }

    document.getElementById('tx-backdrop').classList.remove('hidden');
    setTimeout(() => document.getElementById('tx-amt').focus(), 140);
  }

  function renderTxCatChips() {
    document.getElementById('tx-cat-chips').innerHTML = getCats().map((c) => `
      <button type="button" class="chip-btn${c.id === selectedTxCat ? ' active' : ''}" data-pick-cat="${esc(c.id)}">
        <span style="display:inline-block;width:8px;height:8px;border-radius:50%;background:${esc(c.color)};margin-right:5px;"></span>${esc(c.label)}
      </button>`).join('');
  }

  function renderTxTargetChips() {
    document.getElementById('tx-target-chips').innerHTML = [
      { id: 'budget', label: tr('tBudget') },
      { id: 'piggy', label: tr('tPiggy') },
    ].map((t) => `<button type="button" class="chip-btn${t.id === selectedTxTarget ? ' active' : ''}" data-pick-target="${t.id}">${esc(t.label)}</button>`).join('');
  }

  function deleteTx(kind, id) {
    const arrName = kind === 'exp' ? 'expenses' : 'incomes';
    const prev = JSON.parse(JSON.stringify(state));
    const rec = state[arrName].find((x) => x.id === id);
    if (!rec) return;
    if (kind === 'inc' && rec.target === 'piggy') {
      state.piggy.balance = Math.max(0, round2(state.piggy.balance - rec.amount));
      state.piggy.history = state.piggy.history.filter((h) => h.incomeId !== rec.id);
    }
    state[arrName] = state[arrName].filter((x) => x.id !== id);
    iosHaptic('warning');
    saveState();
    render();
    showToast(tr('toastDeleted'), () => {
      state = prev;
      saveState();
      render();
      showToast(tr('toastRestored'));
    });
  }

  function openSalaryModal() {
    const mObj = makeMonthObj(state.monthId);
    const existing = state.salaryReceived[state.monthId];
    document.getElementById('sal-modal-title').textContent = tr('salaryModalTitle', { m: mObj.name });
    document.getElementById('sal-modal-hint').textContent = tr('salaryModalHint');
    document.getElementById('sal-modal-amt').value = existing ? existing.amount : (state.settings.salary || '');
    document.getElementById('sal-mark-btn').textContent = tr('salaryMarkBtn');
    document.getElementById('sal-unmark-btn').textContent = tr('salaryUnmarkBtn');
    document.getElementById('sal-unmark-btn').classList.toggle('hidden', !existing);
    document.getElementById('salary-backdrop').classList.remove('hidden');
    setTimeout(() => document.getElementById('sal-modal-amt').focus(), 140);
  }

  function setFoodBudget(amount, scope = 'all') {
    const amt = Math.max(0, round2(parseNum(amount, 0)));
    if (!state.foodBudgets || typeof state.foodBudgets !== 'object') state.foodBudgets = {};
    if (scope === 'all') {
      state.settings.defaultFoodBudget = amt;
      delete state.foodBudgets[state.monthId];
    } else {
      state.foodBudgets[state.monthId] = amt;
    }
    return amt;
  }

  function renderFoodScopeChips() {
    const mObj = makeMonthObj(state.monthId);
    const opts = [
      { id: 'all', label: tr('foodScopeAll') },
      { id: state.monthId, label: tr('foodScopeOne', { m: mObj.short, y: mObj.year }) },
    ];
    document.getElementById('food-scope-chips').innerHTML = opts.map((o) => `
      <button type="button" class="chip-btn${selectedFoodScope === o.id ? ' active' : ''}" data-food-scope="${esc(o.id)}">${esc(o.label)}</button>`).join('');
  }

  function openFoodModal() {
    const hasOverride = state.foodBudgets && Object.prototype.hasOwnProperty.call(state.foodBudgets, state.monthId);
    selectedFoodScope = hasOverride ? state.monthId : 'all';
    const current = getFoodBudgetFor(state.monthId);
    document.getElementById('food-modal-title').textContent = tr('foodModalTitle');
    document.getElementById('food-modal-sub').textContent = tr('foodModalSub');
    document.getElementById('food-scope-lbl').textContent = tr('foodScopeLbl');
    document.getElementById('food-save-btn').textContent = tr('saveBtn');
    document.getElementById('food-modal-amt').value = current > 0 ? current : '';
    renderFoodScopeChips();
    document.getElementById('food-backdrop').classList.remove('hidden');
    setTimeout(() => document.getElementById('food-modal-amt').focus(), 140);
  }

  function renderPiggyLinkChips() {
    const isIn = piggyModalMode === 'in';
    document.getElementById('piggy-link-lbl').textContent = tr(isIn ? 'piggyFromLbl' : 'piggyToLbl');
    const opts = isIn
      ? [{ id: '1', label: tr('piggyFromBal') }, { id: '0', label: tr('piggyExtCash') }]
      : [{ id: '1', label: tr('piggyToBal') }, { id: '0', label: tr('piggySpendCash') }];
    document.getElementById('piggy-link-chips').innerHTML = opts.map((o) => `
      <button type="button" class="chip-btn${(piggyLinkToBalance ? '1' : '0') === o.id ? ' active' : ''}" data-piggy-link="${o.id}">${esc(o.label)}</button>`).join('');
  }

  function addPiggyMovement(kind, amount, note, fromBalance) {
    const amt = round2(parseNum(amount, 0));
    if (amt <= 0) return null;
    const entry = {
      id: `ph-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
      date: formatShortDate(todayInfo().iso),
      monthId: state.monthId,
      amount: amt,
      note: String(note || '').trim() || tr(kind === 'out' ? 'piggyOutDefault' : 'piggyInDefault'),
      kind,
      fromBalance: Boolean(fromBalance),
    };
    if (kind === 'out') {
      state.piggy.balance = Math.max(0, round2(state.piggy.balance - amt));
    } else {
      state.piggy.balance = round2(state.piggy.balance + amt);
    }
    state.piggy.history.unshift(entry);
    return entry;
  }

  function deletePiggyEntry(entryId) {
    const idx = state.piggy.history.findIndex((h) => h.id === entryId);
    if (idx === -1) return;
    const prev = JSON.parse(JSON.stringify(state));
    const h = state.piggy.history[idx];
    const amt = round2(parseNum(h.amount, 0));

    // Reverse piggy balance
    if (h.kind === 'out') {
      state.piggy.balance = round2(state.piggy.balance + amt);
    } else {
      state.piggy.balance = Math.max(0, round2(state.piggy.balance - amt));
    }

    // Reverse linked month records if any
    if (h.kind === 'leftover' && h.monthId) {
      const curT = round2(state.piggy.monthTransfers[h.monthId] || 0);
      const nextT = Math.max(0, round2(curT - amt));
      if (nextT <= 0) delete state.piggy.monthTransfers[h.monthId];
      else state.piggy.monthTransfers[h.monthId] = nextT;
    } else if (h.kind === 'plan' && h.monthId) {
      delete state.piggy.paidMonths[h.monthId];
    } else if (h.incomeId) {
      state.incomes = state.incomes.filter((x) => x.id !== h.incomeId);
    }

    // Remove entry (for kind==='in'/'out' with fromBalance:true, removing it automatically restores monthly realBalance & lifeBudget!)
    state.piggy.history.splice(idx, 1);
    iosHaptic('warning');
    saveState();
    render();
    showToast(tr('toastDeleted'), () => {
      state = prev;
      saveState();
      render();
      showToast(tr('toastRestored'));
    });
  }

  function openPiggyModal(mode) {
    piggyModalMode = mode;
    piggyLinkToBalance = true;
    const titleKey = mode === 'in' ? 'piggyModalIn' : mode === 'out' ? 'piggyModalOut' : 'piggyModalPlan';
    document.getElementById('piggy-modal-title').textContent = tr(titleKey);
    document.getElementById('piggy-amt-lbl').textContent = tr('mAmount', { c: cur() });
    document.getElementById('piggy-note-lbl').textContent = tr('mNote');
    document.getElementById('piggy-modal-note').placeholder = tr('piggyNotePh');
    document.getElementById('piggy-save-btn').textContent = tr('saveBtn');
    document.getElementById('piggy-link-field').classList.toggle('hidden', mode === 'plan');
    document.getElementById('piggy-note-field').classList.toggle('hidden', mode === 'plan');
    if (mode !== 'plan') renderPiggyLinkChips();
    document.getElementById('piggy-modal-amt').value = mode === 'plan' ? (state.piggy.monthlyPlan || '') : '';
    document.getElementById('piggy-modal-note').value = '';
    document.getElementById('piggy-backdrop').classList.remove('hidden');
    setTimeout(() => document.getElementById('piggy-modal-amt').focus(), 140);
  }

  function openFixModal(editId = null) {
    editingFixId = editId;
    const rec = editId ? state.fixedItems.find((x) => x.id === editId) : null;
    document.getElementById('fix-modal-title').textContent = tr(editId ? 'fxEditTitle' : 'fxNewTitle');
    document.getElementById('fix-name-lbl').textContent = tr('fxName');
    document.getElementById('fix-name').placeholder = tr('fxNamePh');
    document.getElementById('fix-amt-lbl').textContent = tr('mAmount', { c: cur() });
    document.getElementById('fix-scope-lbl').textContent = tr('fxScope');
    document.getElementById('fix-color-lbl').textContent = tr('fxColor');
    document.getElementById('fix-save-btn').textContent = tr('saveBtn');
    document.getElementById('fix-del-btn').textContent = tr('deleteBtn');
    document.getElementById('fix-del-btn').classList.toggle('hidden', !editId);

    document.getElementById('fix-name').value = rec ? rec.label : '';
    document.getElementById('fix-amt').value = rec ? rec.amount : '';
    selectedFixScope = rec ? rec.scope : 'all';
    selectedFixColor = rec ? rec.color : COLORS[state.fixedItems.length % COLORS.length];
    renderFixChips();
    document.getElementById('fix-backdrop').classList.remove('hidden');
    setTimeout(() => document.getElementById('fix-name').focus(), 140);
  }

  function renderFixChips() {
    const mObj = makeMonthObj(state.monthId);
    document.getElementById('fix-scope-chips').innerHTML = [
      { id: 'all', label: tr('scopeAll') },
      { id: state.monthId, label: tr('scopeOne', { m: mObj.short, y: mObj.year }) },
    ].map((s) => `<button type="button" class="chip-btn${selectedFixScope === s.id ? ' active' : ''}" data-fix-scope="${s.id}">${esc(s.label)}</button>`).join('');

    document.getElementById('fix-colors').innerHTML = COLORS.map((c) => `
      <button type="button" class="color-dot-btn${selectedFixColor === c ? ' active' : ''}" data-fix-color="${c}" style="background:${c};"></button>`).join('');
  }

  function populateGoalMonthSelects(startVal, endVal) {
    const t = todayInfo();
    const baseIdx = monthIdToIndex(t.monthId) - 2;
    const opts = [];
    for (let i = 0; i < 36; i++) {
      const mId = indexToMonthId(baseIdx + i);
      const mo = makeMonthObj(mId);
      opts.push(`<option value="${mId}">${esc(mo.name)} ${mo.year}</option>`);
    }
    const html = opts.join('');
    const sEl = document.getElementById('goal-start');
    const eEl = document.getElementById('goal-end');
    sEl.innerHTML = html;
    eEl.innerHTML = html;
    sEl.value = startVal;
    eEl.value = endVal;
    updateGoalPreview();
  }

  function updateGoalPreview() {
    const total = parseNum(document.getElementById('goal-total').value, 0);
    const start = document.getElementById('goal-start').value;
    const end = document.getElementById('goal-end').value;
    const box = document.getElementById('goal-preview-box');
    if (total <= 0 || !isMonthId(start) || !isMonthId(end)) { box.textContent = ''; return; }
    const count = Math.max(1, monthIdToIndex(end) - monthIdToIndex(start) + 1);
    box.textContent = tr('goalPreview', { n: count, v: fmtMoney(total / count) });
  }

  function openGoalModal(editId = null) {
    editingGoalId = editId;
    const rec = editId ? state.goals.find((x) => x.id === editId) : null;
    document.getElementById('goal-modal-title').textContent = tr(editId ? 'goalEditTitle' : 'goalNewTitle');
    document.getElementById('goal-kind-lbl').textContent = tr('goalKindLbl');
    document.getElementById('goal-title-lbl').textContent = tr('goalTitleLbl');
    document.getElementById('goal-title').placeholder = tr('goalTitlePh');
    document.getElementById('goal-total-lbl').textContent = tr('goalTotalLbl', { c: cur() });
    document.getElementById('goal-start-lbl').textContent = tr('goalStartLbl');
    document.getElementById('goal-end-lbl').textContent = tr('goalEndLbl');
    document.getElementById('goal-save-btn').textContent = tr('saveBtn');
    document.getElementById('goal-del-btn').textContent = tr('deleteBtn');
    document.getElementById('goal-del-btn').classList.toggle('hidden', !editId);

    selectedGoalKind = rec ? rec.kind : 'debt';
    document.getElementById('goal-title').value = rec ? rec.title : '';
    document.getElementById('goal-total').value = rec ? rec.total : '';
    renderGoalKindChips();
    populateGoalMonthSelects(rec ? rec.startMonth : state.monthId, rec ? rec.deadline : addMonths(state.monthId, 4));
    document.getElementById('goal-backdrop').classList.remove('hidden');
  }

  function renderGoalKindChips() {
    document.getElementById('goal-kind-chips').innerHTML = [
      { id: 'debt', label: `💳 ${tr('goalTagDebt')}` },
      { id: 'saving', label: `🎯 ${tr('goalTagSaving')}` },
    ].map((k) => `<button type="button" class="chip-btn${selectedGoalKind === k.id ? ' active' : ''}" data-goal-kind="${k.id}">${esc(k.label)}</button>`).join('');
  }

  function openCatModal() {
    document.getElementById('cat-modal-title').textContent = tr('catModalTitle');
    document.getElementById('cat-name').value = '';
    document.getElementById('cat-name').placeholder = tr('catNamePh');
    document.getElementById('cat-save-btn').textContent = tr('saveBtn');
    selectedCatColor = COLORS[(state.customCats.length + 2) % COLORS.length];
    document.getElementById('cat-colors').innerHTML = COLORS.map((c) => `
      <button type="button" class="color-dot-btn${selectedCatColor === c ? ' active' : ''}" data-cat-color="${c}" style="background:${c};"></button>`).join('');
    document.getElementById('cat-backdrop').classList.remove('hidden');
    setTimeout(() => document.getElementById('cat-name').focus(), 140);
  }

  function openWelcome() {
    welcomeLang = state.lang;
    welcomeCur = state.settings.currency;
    updateWelcomeUI();
    document.getElementById('welcome-backdrop').classList.remove('hidden');
  }

  function updateWelcomeUI() {
    const d = (window.I18N && window.I18N[welcomeLang]) || window.I18N.ru;
    document.getElementById('w-title').textContent = d.welcomeTitle;
    document.getElementById('w-sub').textContent = d.welcomeSub;
    document.getElementById('w-sal-lbl').textContent = `${d.setSalary} (${welcomeCur})`;
    document.getElementById('w-start-btn').textContent = d.welcomeStart;
    document.querySelectorAll('#w-langs .pick-btn').forEach((b) => b.classList.toggle('active', b.dataset.lang === welcomeLang));
    document.querySelectorAll('#w-curs .pick-btn').forEach((b) => b.classList.toggle('active', b.dataset.cur === welcomeCur));
  }

  /* ===== AI Assistant (Offline-First + Auto Gemini when Online) ===== */
  function resolveMonthKeyword(low, curM) {
    const [cy, cm] = curM.split('-').map(Number);
    const nextMonthNum = (targetM) => {
      let y = cy;
      if (targetM <= cm) y += 1;
      return `${y}-${pad2(targetM)}`;
    };
    if (/(до\s+лет|к\s+лет|до\s+літ|until\s+summer|by\s+summer|bis\s+sommer)/.test(low)) return nextMonthNum(5);
    if (/(до\s+осен|к\s+осен|до\s+осен|until\s+autumn|until\s+fall|bis\s+herbst)/.test(low)) return nextMonthNum(8);
    if (/(до\s+зим|к\s+зим|until\s+winter|bis\s+winter)/.test(low)) return nextMonthNum(11);
    if (/(до\s+весн|к\s+весн|until\s+spring|bis\s+frühling)/.test(low)) return nextMonthNum(2);
    const monthsMap = [
      [/(январ|січн|january|januar)/, 1], [/(феврал|лют|february|februar)/, 2],
      [/(март|берез|march|märz)/, 3], [/(апрел|квіт|april)/, 4],
      [/(мая|май|трав|may|mai)/, 5], [/(июн|черв|june|juni)/, 6],
      [/(июл|лип|july|juli)/, 7], [/(август|серп|august)/, 8],
      [/(сентябр|верес|september)/, 9], [/(октябр|жовт|october|oktober)/, 10],
      [/(ноябр|листоп|november)/, 11], [/(декабр|груд|december|dezember)/, 12],
    ];
    for (const [rx, num] of monthsMap) {
      if (rx.test(low)) return nextMonthNum(num);
    }
    const inMo = low.match(/(?:за|через|на|in|for)\s+(\d{1,2})\s*(?:мес|міс|month|monat)/);
    if (inMo) return addMonths(curM, Math.max(1, Number(inMo[1]) - 1));
    return addMonths(curM, 4);
  }

  function localAiParse(message) {
    const low = message.toLowerCase().replace(/(\d)[.,](\d{3})(?!\d)/g, '$1$2');
    const actions = [];
    const curM = state.monthId;

    // Pure question about daily budget
    if (/(сколько\s+(?:можно|осталось)|скільки\s+(?:можна|залишилось)|how\s+much|wie\s+viel)/.test(low) && !/\d/.test(low)) {
      const m = calcMonth(curM);
      const foodPart = m.foodAllocated > 0
        ? `${tr('foodCardTitle')}: ${fmtMoney(m.foodLeft)} (${tr('lifePerDay', { v: fmtMoney(m.dailyAllowance) })}).`
        : `${tr('foodCardTitle')}: ${fmtMoney(m.foodLeft)}.`;
      return {
        reply: `${tr('heroTitle')}: ${fmtMoney(m.realBalance)}. ${foodPart}`,
        actions: [],
      };
    }

    if (/(доллар|\$|usd)/.test(low)) actions.push({ type: 'set_currency', currency: '$' });
    else if (/(гривн|грн|₴|uah)/.test(low)) actions.push({ type: 'set_currency', currency: '₴' });
    else if (/(рубл|₽|rub)/.test(low)) actions.push({ type: 'set_currency', currency: '₽' });
    else if (/(евро|євро|€|eur)/.test(low)) actions.push({ type: 'set_currency', currency: '€' });

    const salMatch = low.match(/(?:доход|дохід|зарплат[ауы]?|з\/п|зп|income|salary|gehalt|einkommen)[^,\d.;!?]{0,20}(\d+(?:[.,]\d+)?)/);
    if (salMatch && !/(подработк|підробіт|подарок|подарун|бонус|extra|bonus)/.test(low)) {
      actions.push({ type: 'set_salary', amount: parseNum(salMatch[1]) });
    }

    if (/(пришла\s+зарплат|получил\s+зарплат|отримав\s+зарплат|salary\s+received|gehalt\s+erhalten)/.test(low)) {
      actions.push({ type: 'mark_salary_received', amount: salMatch ? parseNum(salMatch[1]) : undefined });
    }

    const isExpense = /(потратил|витратив|купил|купив|списал|spent|bought|ausgegeben)/.test(low);

    const foodMatch = !isExpense && (
      low.match(/(?:на\s+ед\w*|на\s+їж\w*|на\s+продукт\w*|food\s*budget|for\s+food|für\s+essen|essen\s*budget)[^,\d.;!?]{0,16}(\d+(?:[.,]\d+)?)/) ||
      low.match(/(?:выдел\w*|виділ\w*|отлож\w*|відклад\w*|allocate)\s+(\d+(?:[.,]\d+)?)\s*(?:€|\$|₴|₽|евро|євро|eur)?\s*(?:на\s+ед\w*|на\s+їж\w*|на\s+продукт\w*|for\s+food|für\s+essen)/)
    );
    if (foodMatch) {
      actions.push({ type: 'set_food_budget', amount: parseNum(foodMatch[1]) });
    }

    const saveMatch = low.match(/(?:в\s+копилк\w*|копилк\w*|скарбнич\w*|откладыв\w*|відкладат\w*|save|sparen)[^,\d.;!?]{0,20}(\d+(?:[.,]\d+)?)/);
    if (saveMatch && !/(коплю\s+на|збираю\s+на|save\s+for|spare\s+für)/.test(saveMatch[0]) && !/^(?:откладыв|відкладат)[^,\d]{0,12}(?:на\s+ед|на\s+їж)/.test(saveMatch[0])) {
      actions.push({ type: 'set_piggy_plan', amount: parseNum(saveMatch[1]) });
    }

    const debtMatch = low.match(/(?:долг\w*|борг\w*|кредит\w*|debt|schuld\w*)[^,\d.;!?]{0,22}(\d+(?:[.,]\d+)?)/);
    if (debtMatch) {
      actions.push({ type: 'add_goal', kind: 'debt', title: tr('goalTagDebt'), total: parseNum(debtMatch[1]), startMonth: curM, deadline: resolveMonthKeyword(low, curM) });
    }

    const goalMatch = low.match(/(?:коплю|накопить|збираю|назбирати|цель|ціль|goal|ziel)[^,\d.;!?]{0,20}(\d+(?:[.,]\d+)?)(?:\s*(?:€|\$|₴|₽|евро|євро|eur))?(?:\s+(?:на|for|für)\s+([a-zа-яёіїєґ0-9\s-]{2,22}))?/i);
    if (goalMatch && !debtMatch) {
      const rawTitle = (goalMatch[2] || '').replace(/\s+(?:до|к|until|by|bis)\s+.*$/i, '').trim();
      actions.push({
        type: 'add_goal',
        kind: 'saving',
        title: rawTitle ? rawTitle[0].toUpperCase() + rawTitle.slice(1) : tr('goalTagSaving'),
        total: parseNum(goalMatch[1]),
        startMonth: curM,
        deadline: resolveMonthKeyword(low, curM),
      });
    }

    const fixedPatterns = [
      [/(?:симк\w*|сімк\w*|связ\w*|sim|handy)[^,\d.;!?]{0,14}(\d+(?:[.,]\d+)?)/, 'SIM'],
      [/(?:дойч\w*\s*тикет\w*|deutschland\s*ticket|проездн\w*|проїзн\w*|ticket)[^,\d.;!?]{0,14}(\d+(?:[.,]\d+)?)/, 'Deutschlandticket'],
      [/(?:девушк\w*|дівчин\w*)[^,\d.;!?]{0,14}(\d+(?:[.,]\d+)?)/, 'Девушке'],
      [/(?:аренд\w*|оренд\w*|квартир\w*|rent|miete)[^,\d.;!?]{0,14}(\d+(?:[.,]\d+)?)/, 'Rent'],
      [/(?:интернет\w*|інтернет\w*|wifi|internet)[^,\d.;!?]{0,14}(\d+(?:[.,]\d+)?)/, 'Internet'],
      [/(?:подписк\w*|підписк\w*|subscription|abo)[^,\d.;!?]{0,14}(\d+(?:[.,]\d+)?)/, 'Subscription'],
    ];
    for (const [rx, fallback] of fixedPatterns) {
      const fm = low.match(rx);
      if (fm) {
        actions.push({ type: 'add_fixed', label: fallback, amount: parseNum(fm[1]), scope: 'all' });
      }
    }

    if (isExpense) {
      const pairs = [...low.matchAll(/(\d+(?:[.,]\d+)?)\s*(?:€|\$|₴|₽|евро|євро|eur)?\s*(?:на|в|за|at|on|for|bei|für)?\s*([a-zа-яёіїєґ]{2,20})?/gi)];
      pairs.forEach((p) => {
        const amt = parseNum(p[1]);
        if (amt <= 0) return;
        const noteRaw = (p[2] || '').trim();
        const isFood = /(ед|їж|продукт|lidl|лидл|edeka|едека|rewe|aldi|kaufland|netto|penny|food|essen)/.test(noteRaw);
        actions.push({
          type: 'add_expense',
          amount: amt,
          cat: isFood ? 'food' : 'free',
          note: noteRaw ? noteRaw[0].toUpperCase() + noteRaw.slice(1) : '',
        });
      });
    }

    const incMatch = low.match(/(?:подработк\w*|підробіт\w*|подарок|подарун\w*|пришл\w*|бонус|extra|bonus)[^,\d.;!?]{0,15}(\d+(?:[.,]\d+)?)/);
    if (incMatch && !/(зарплат|salary|gehalt)/.test(low)) {
      const toPiggy = /(копилк|скарбнич|наличк|piggy|spardose)/.test(low);
      actions.push({ type: 'add_income', amount: parseNum(incMatch[1]), target: toPiggy ? 'piggy' : 'budget', note: tr('incDefaultNote') });
    }

    return {
      reply: actions.length > 0 ? tr('toastSaved') + '!' : tr('aiNoAction'),
      actions,
    };
  }

  function executeAiActions(actions) {
    const log = [];
    for (const a of actions) {
      if (!a || typeof a !== 'object') continue;
      if (a.type === 'set_currency' && CURRENCIES.includes(a.currency)) {
        state.settings.currency = a.currency;
        log.push(`✓ ${tr('setCurrency')} → ${a.currency}`);
      } else if (a.type === 'set_salary' && parseNum(a.amount, -1) >= 0) {
        state.settings.salary = round2(a.amount);
        if (a.payday >= 1 && a.payday <= 31) state.settings.payday = Math.round(a.payday);
        log.push(`✓ ${tr('setSalary')} → ${fmtMoney(state.settings.salary)}`);
      } else if (a.type === 'mark_salary_received') {
        const amt = parseNum(a.amount, state.settings.salary);
        if (amt > 0) {
          state.salaryReceived[state.monthId] = { amount: round2(amt), date: todayInfo().iso };
          log.push(`✓ ${tr('salaryGot', { v: fmtMoney(amt) })}`);
        }
      } else if (a.type === 'set_food_budget' && parseNum(a.amount, -1) >= 0) {
        const scope = isMonthId(a.scope) ? a.scope : 'all';
        const amt = setFoodBudget(a.amount, scope);
        log.push(`✓ ${tr('foodCardTitle')} → ${fmtMoney(amt)}`);
      } else if (a.type === 'set_piggy_plan' && parseNum(a.amount, -1) >= 0) {
        const amt = round2(a.amount);
        state.piggy.monthlyPlan = amt;
        log.push(`✓ ${tr('piggyModalPlan')} → ${fmtMoney(amt)}`);
      } else if (a.type === 'set_plan') {
        if (a.food !== undefined && parseNum(a.food, -1) >= 0) {
          const amt = setFoodBudget(a.food, 'all');
          log.push(`✓ ${tr('foodCardTitle')} → ${fmtMoney(amt)}`);
        }
        if (a.save !== undefined && parseNum(a.save, -1) >= 0) {
          const amt = round2(a.save);
          state.piggy.monthlyPlan = amt;
          log.push(`✓ ${tr('piggyModalPlan')} → ${fmtMoney(amt)}`);
        }
      } else if (a.type === 'add_fixed' && a.label && parseNum(a.amount, 0) > 0) {
        const amt = round2(a.amount);
        const scope = a.scope === 'all' || isMonthId(a.scope) ? a.scope : 'all';
        state.fixedItems.push({ id: `fix-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, label: String(a.label).trim(), amount: amt, scope, color: COLORS[state.fixedItems.length % COLORS.length] });
        log.push(`✓ + ${a.label}: ${fmtMoney(amt)}`);
      } else if (a.type === 'delete_fixed' && a.matchLabel) {
        const before = state.fixedItems.length;
        state.fixedItems = state.fixedItems.filter((x) => !x.label.toLowerCase().includes(String(a.matchLabel).toLowerCase()));
        if (state.fixedItems.length < before) log.push(`✓ − ${a.matchLabel}`);
      } else if (a.type === 'add_goal' && parseNum(a.total, 0) > 0) {
        const kind = a.kind === 'saving' ? 'saving' : 'debt';
        const start = isMonthId(a.startMonth) ? a.startMonth : state.monthId;
        const end = isMonthId(a.deadline) && monthIdToIndex(a.deadline) >= monthIdToIndex(start) ? a.deadline : addMonths(start, 4);
        const goal = {
          id: `goal-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`,
          kind,
          title: String(a.title || (kind === 'saving' ? tr('goalTagSaving') : tr('goalTagDebt'))).trim(),
          total: round2(a.total),
          startMonth: start,
          deadline: end,
          color: kind === 'saving' ? '#30D5C8' : '#FF453A',
          paidMonths: {},
        };
        state.goals.push(goal);
        const slots = goalSchedule(goal);
        log.push(`✓ + ${goal.title}: ${fmtMoney(goal.total)} (${tr('goalPreview', { n: slots.length, v: fmtMoney(slots[0].amount) })})`);
      } else if (a.type === 'mark_goal_month' && isMonthId(a.monthId)) {
        const g = a.matchTitle
          ? state.goals.find((x) => x.title.toLowerCase().includes(String(a.matchTitle).toLowerCase()))
          : state.goals[0];
        if (g) {
          const sl = goalSchedule(g).find((x) => x.monthId === a.monthId);
          if (!g.paidMonths) g.paidMonths = {};
          if (a.paid) {
            g.paidMonths[a.monthId] = { paidInMonth: isMonthId(a.paidInMonth) ? a.paidInMonth : state.monthId, amount: sl ? sl.amount : 0, date: todayInfo().iso };
            log.push(`✓ ${g.title} · ${makeMonthObj(a.monthId).short} ✓`);
          } else {
            delete g.paidMonths[a.monthId];
            log.push(`✓ ${g.title} · ${makeMonthObj(a.monthId).short} ☐`);
          }
        }
      } else if (a.type === 'delete_goal' && a.matchTitle) {
        const before = state.goals.length;
        state.goals = state.goals.filter((x) => !x.title.toLowerCase().includes(String(a.matchTitle).toLowerCase()));
        if (state.goals.length < before) log.push(`✓ − ${a.matchTitle}`);
      } else if (a.type === 'add_expense' && parseNum(a.amount, 0) > 0) {
        const iso = (typeof a.isoDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.isoDate)) ? a.isoDate : defaultDateForMonth(state.monthId);
        const amt = round2(a.amount);
        state.expenses.push({ id: `exp-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, monthId: iso.slice(0, 7), isoDate: iso, date: formatShortDate(iso), amount: amt, cat: String(a.cat || 'free'), note: String(a.note || '') });
        log.push(`✓ −${fmtMoney(amt)}${a.note ? ` (${a.note})` : ''}`);
      } else if (a.type === 'add_income' && parseNum(a.amount, 0) > 0) {
        const iso = (typeof a.isoDate === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(a.isoDate)) ? a.isoDate : defaultDateForMonth(state.monthId);
        const amt = round2(a.amount);
        const target = a.target === 'piggy' || a.target === 'save' ? 'piggy' : 'budget';
        state.incomes.push({ id: `inc-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`, monthId: iso.slice(0, 7), isoDate: iso, date: formatShortDate(iso), amount: amt, target, note: String(a.note || tr('incDefaultNote')) });
        if (target === 'piggy') {
          state.piggy.balance = round2(state.piggy.balance + amt);
          state.piggy.history.unshift({ id: `ph-${Date.now()}`, date: formatShortDate(iso), amount: amt, note: String(a.note || tr('piggyInDefault')), kind: 'in' });
        }
        log.push(`✓ +${fmtMoney(amt)}${a.note ? ` (${a.note})` : ''}`);
      } else if (a.type === 'add_category' && a.label) {
        state.customCats.push({ id: `cat-${Date.now()}-${Math.random().toString(36).slice(2, 5)}`, label: String(a.label).trim(), color: COLORS[(state.customCats.length + 2) % COLORS.length] });
        log.push(`✓ + ${a.label}`);
      }
    }
    return log;
  }

  function renderAiChat() {
    document.getElementById('ai-title-lbl').textContent = `✨ ${tr('aiTitle')}`;
    document.getElementById('ai-sub-lbl').textContent = navigator.onLine ? tr('aiSubOnline') : tr('aiSubOffline');
    document.getElementById('ai-input').placeholder = tr('aiPh');
    document.getElementById('ai-chips').innerHTML = (dict().aiChips || []).map((c) => `
      <button type="button" class="chip-btn" data-ai-chip="${esc(c)}">${esc(c)}</button>`).join('');

    const box = document.getElementById('ai-messages');
    const msgs = aiChatLog.length ? aiChatLog : [{ role: 'bot', text: tr('aiWelcome') }];
    box.innerHTML = msgs.map((m, idx) => `
      <div class="ai-bubble ${m.role}">
        <div>${esc(m.text)}</div>
        ${m.changes && m.changes.length ? `<div class="ai-changes">${m.changes.map((c) => `<div>${esc(c)}</div>`).join('')}</div>` : ''}
        ${m.snapshot ? `<button class="ai-undo-btn" data-ai-undo="${idx}">${esc(tr('aiUndo'))}</button>` : ''}
      </div>`).join('');
    box.scrollTop = box.scrollHeight;
  }

  async function sendAiMessage(text) {
    const msg = String(text || '').trim();
    if (!msg || aiBusy) return;
    aiBusy = true;
    iosHaptic('light');
    aiChatLog.push({ role: 'user', text: msg });
    aiChatLog.push({ role: 'bot', text: '…' });
    renderAiChat();

    const prevSnapshot = JSON.parse(JSON.stringify(state));
    let result = null;

    if (navigator.onLine) {
      try {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 7500);
        const m = calcMonth(state.monthId);
        const resp = await fetch(AI_ENDPOINT, {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          signal: ctrl.signal,
          body: JSON.stringify({
            message: msg,
            context: {
              lang: state.lang,
              currency: cur(),
              monthId: state.monthId,
              salary: state.settings.salary,
              realBalance: m.realBalance,
              plannedPersonalLeft: m.plannedPersonalLeft,
              foodAllocated: m.foodAllocated,
              foodLeft: m.foodLeft,
              dailyAllowance: m.dailyAllowance,
              piggyBalance: state.piggy.balance,
              piggyMonthlyPlan: state.piggy.monthlyPlan,
              fixedItems: state.fixedItems.map((x) => ({ label: x.label, amount: x.amount, scope: x.scope })),
              goals: state.goals.map((g) => ({ title: g.title, kind: g.kind, total: g.total, startMonth: g.startMonth, deadline: g.deadline })),
              customCats: state.customCats.map((c) => ({ id: c.id, label: c.label })),
            },
          }),
        });
        clearTimeout(timer);
        if (resp.ok) {
          const data = await resp.json();
          if (data && !data.fallback && (data.reply || (Array.isArray(data.actions) && data.actions.length))) {
            result = data;
          }
        }
      } catch {}
    }

    if (!result) result = localAiParse(msg);

    const changes = Array.isArray(result.actions) && result.actions.length ? executeAiActions(result.actions) : [];
    aiChatLog.pop();
    aiChatLog.push({
      role: 'bot',
      text: result.reply || tr('toastSaved'),
      changes,
      snapshot: changes.length ? prevSnapshot : null,
    });

    if (changes.length) {
      iosHaptic('success');
      saveState();
      render();
    }
    aiBusy = false;
    renderAiChat();
  }

  /* ===== Apple Pay & Native iOS Bridge Entry Points ===== */
  function detectCategoryFromMerchant(merchant) {
    const low = String(merchant || '').toLowerCase();
    if (/(lidl|edeka|rewe|aldi|kaufland|netto|penny|norma|bäckerei|backerei|supermarkt|dm|rossmann|атб|сільпо|сильпо|новус|ашан|мак|mcdonald|kfc|burger|pizza|bakery|market|grocery|food)/.test(low)) {
      return 'food';
    }
    return 'free';
  }

  function ingestApplePayList(txs) {
    if (!Array.isArray(txs) || !txs.length) return;
    const t = todayInfo();
    let last = null;
    txs.forEach((raw) => {
      const amt = round2(parseNum(raw.amount, 0));
      if (amt <= 0) return;
      const iso = /^\d{4}-\d{2}-\d{2}$/.test(raw.isoDate || '') ? raw.isoDate : t.iso;
      const merchant = String(raw.merchant || 'Apple Pay').trim();
      const cat = raw.cat && getCats().some((c) => c.id === raw.cat) ? raw.cat : detectCategoryFromMerchant(merchant);
      state.expenses.push({
        id: `ap-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        monthId: iso.slice(0, 7),
        isoDate: iso,
        date: formatShortDate(iso),
        amount: amt,
        cat,
        note: merchant,
        source: 'applepay',
      });
      last = { amt, merchant };
    });
    if (last) {
      iosHaptic('success');
      saveState();
      render();
      showToast(tr('toastApplePay', { v: fmtMoney(last.amt), n: last.merchant }));
    }
  }

  window.__iosBridge = {
    ingestApplePay(list) { ingestApplePayList(list); },
    quickAction(kind) {
      inSettings = false;
      state.tab = 'budget';
      render();
      if (kind === 'expense') openTxModal('exp');
      else if (kind === 'income') openTxModal('inc');
      else if (kind === 'ai') {
        renderAiChat();
        document.getElementById('ai-backdrop').classList.remove('hidden');
      }
    },
    onFaceIdResult(enabled) {
      state.ios.faceId = Boolean(enabled);
      saveState();
      if (inSettings) renderSettings();
    },
  };

  /* ===== Event Listeners ===== */
  window.addEventListener('scroll', () => {
    document.getElementById('ios-nav').classList.toggle('scrolled', window.scrollY > 10);
  }, { passive: true });

  document.getElementById('month-strip').addEventListener('click', (e) => {
    const addBtn = e.target.closest('#add-month-btn');
    if (addBtn) {
      state.extraMonthsAhead = Math.min(24, state.extraMonthsAhead + 3);
      iosHaptic('light');
      saveState();
      render();
      return;
    }
    const pill = e.target.closest('.month-pill[data-mid]');
    if (pill) {
      state.monthId = pill.dataset.mid;
      iosHaptic('selection');
      saveState();
      render();
    }
  });

  document.getElementById('tab-budget').addEventListener('click', () => { state.tab = 'budget'; iosHaptic('selection'); saveState(); render(); });
  document.getElementById('tab-ops').addEventListener('click', () => { state.tab = 'ops'; reorderMode = false; iosHaptic('selection'); saveState(); render(); });
  document.getElementById('open-settings-btn').addEventListener('click', () => { inSettings = true; reorderMode = false; iosHaptic('light'); render(); window.scrollTo(0, 0); });
  document.getElementById('close-settings-btn').addEventListener('click', () => { inSettings = false; iosHaptic('light'); render(); window.scrollTo(0, 0); });
  document.getElementById('toggle-reorder-btn').addEventListener('click', () => { reorderMode = !reorderMode; iosHaptic('light'); render(); });
  document.getElementById('reorder-done-btn').addEventListener('click', () => { reorderMode = false; iosHaptic('light'); render(); });

  // Hero Actions
  document.getElementById('salary-pill').addEventListener('click', () => { iosHaptic('light'); openSalaryModal(); });
  document.getElementById('open-exp-btn').addEventListener('click', () => { iosHaptic('light'); openTxModal('exp', null, 'free'); });
  document.getElementById('open-inc-btn').addEventListener('click', () => { iosHaptic('light'); openTxModal('inc'); });

  // Food Pocket Card Actions
  document.getElementById('open-food-exp-btn').addEventListener('click', () => { iosHaptic('light'); openTxModal('exp', null, 'food'); });
  document.getElementById('open-food-set-btn').addEventListener('click', () => { iosHaptic('light'); openFoodModal(); });
  document.getElementById('transfer-piggy-btn').addEventListener('click', () => {
    const m = calcMonth(state.monthId);
    if (m.realBalance <= 0) { showToast(tr('toastNothingTransfer')); return; }
    const prev = JSON.parse(JSON.stringify(state));
    const amt = m.realBalance;
    state.piggy.monthTransfers[state.monthId] = round2((state.piggy.monthTransfers[state.monthId] || 0) + amt);
    state.piggy.balance = round2(state.piggy.balance + amt);
    state.piggy.history.unshift({
      id: `ph-${Date.now()}`,
      date: formatShortDate(todayInfo().iso),
      monthId: state.monthId,
      amount: amt,
      note: tr('piggyLeftoverNote', { m: m.mObj.short }),
      kind: 'leftover',
      fromBalance: true,
    });
    iosHaptic('success');
    saveState();
    render();
    showToast(tr('toastTransferred', { v: fmtMoney(amt) }), () => { state = prev; saveState(); render(); showToast(tr('toastRestored')); });
  });

  // Piggy Actions
  document.getElementById('piggy-put-btn').addEventListener('click', () => { iosHaptic('light'); openPiggyModal('in'); });
  document.getElementById('piggy-take-btn').addEventListener('click', () => { iosHaptic('light'); openPiggyModal('out'); });
  document.getElementById('piggy-plan-edit-inline').addEventListener('click', (e) => { e.stopPropagation(); iosHaptic('light'); openPiggyModal('plan'); });
  document.getElementById('piggy-hist').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-del-piggy]');
    if (btn) deletePiggyEntry(btn.dataset.delPiggy);
  });
  document.getElementById('piggy-plan-toggle').addEventListener('click', () => {
    if (state.piggy.monthlyPlan <= 0 && !state.piggy.paidMonths[state.monthId]) {
      openPiggyModal('plan');
      return;
    }
    const existing = state.piggy.paidMonths[state.monthId];
    const mObj = makeMonthObj(state.monthId);
    if (existing) {
      state.piggy.balance = Math.max(0, round2(state.piggy.balance - existing.amount));
      state.piggy.history = state.piggy.history.filter((h) => !(h.kind === 'plan' && h.monthId === state.monthId));
      delete state.piggy.paidMonths[state.monthId];
      iosHaptic('light');
    } else {
      const amt = round2(state.piggy.monthlyPlan);
      state.piggy.paidMonths[state.monthId] = { amount: amt, date: todayInfo().iso };
      state.piggy.balance = round2(state.piggy.balance + amt);
      state.piggy.history.unshift({
        id: `ph-${Date.now()}`,
        date: formatShortDate(todayInfo().iso),
        monthId: state.monthId,
        amount: amt,
        note: tr('piggyPlanNote', { m: mObj.short }),
        kind: 'plan',
        fromBalance: true,
      });
      iosHaptic('success');
    }
    saveState();
    render();
  });

  // Fixed Payments List
  document.getElementById('add-fixed-btn').addEventListener('click', () => { iosHaptic('light'); openFixModal(); });
  document.getElementById('fixed-list').addEventListener('click', (e) => {
    const tog = e.target.closest('[data-fix-toggle]');
    if (tog) {
      const id = tog.dataset.fixToggle;
      const item = state.fixedItems.find((x) => x.id === id);
      if (!item) return;
      if (!state.fixedPaid[state.monthId]) state.fixedPaid[state.monthId] = {};
      if (state.fixedPaid[state.monthId][id]) {
        delete state.fixedPaid[state.monthId][id];
        iosHaptic('light');
      } else {
        state.fixedPaid[state.monthId][id] = { amount: item.amount, date: todayInfo().iso };
        iosHaptic('success');
      }
      saveState();
      render();
      return;
    }
    const ed = e.target.closest('[data-fix-edit]');
    if (ed) { iosHaptic('light'); openFixModal(ed.dataset.fixEdit); }
  });

  // Goals & Debts List
  document.getElementById('add-goal-btn').addEventListener('click', () => { iosHaptic('light'); openGoalModal(); });
  document.getElementById('goals-list').addEventListener('click', (e) => {
    const chip = e.target.closest('[data-goal-m]');
    if (chip) {
      const [gId, mId] = chip.dataset.goalM.split('|');
      const g = state.goals.find((x) => x.id === gId);
      if (!g) return;
      if (!g.paidMonths) g.paidMonths = {};
      const slot = goalSchedule(g).find((s) => s.monthId === mId);
      if (g.paidMonths[mId]) {
        delete g.paidMonths[mId];
        iosHaptic('light');
      } else {
        g.paidMonths[mId] = { paidInMonth: state.monthId, amount: slot ? slot.amount : 0, date: todayInfo().iso };
        iosHaptic('success');
      }
      saveState();
      render();
      return;
    }
    const ed = e.target.closest('[data-goal-edit]');
    if (ed) { iosHaptic('light'); openGoalModal(ed.dataset.goalEdit); }
  });

  // Operations Tab
  document.getElementById('ops-search').addEventListener('input', (e) => { txSearch = e.target.value; renderOps(); });
  document.getElementById('ops-seg').addEventListener('click', (e) => {
    const b = e.target.closest('.ios-seg-btn');
    if (!b) return;
    txFilter = b.dataset.filter;
    document.querySelectorAll('#ops-seg .ios-seg-btn').forEach((x) => x.classList.toggle('active', x === b));
    iosHaptic('selection');
    renderOps();
  });
  document.getElementById('ops-list').addEventListener('click', (e) => {
    const del = e.target.closest('[data-del-tx]');
    if (del) {
      const [kind, id] = del.dataset.delTx.split('|');
      deleteTx(kind, id);
      return;
    }
    const ed = e.target.closest('[data-edit-tx]');
    if (ed && ed.dataset.open !== '1') {
      const [kind, id] = ed.dataset.editTx.split('|');
      iosHaptic('light');
      openTxModal(kind, id);
    }
  });

  // Sheet: Expense / Income
  document.getElementById('tx-close').addEventListener('click', () => document.getElementById('tx-backdrop').classList.add('hidden'));
  document.getElementById('tx-backdrop').addEventListener('click', (e) => { if (e.target.id === 'tx-backdrop') e.target.classList.add('hidden'); });
  document.getElementById('tx-cat-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick-cat]');
    if (b) { selectedTxCat = b.dataset.pickCat; iosHaptic('selection'); renderTxCatChips(); }
  });
  document.getElementById('tx-target-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-pick-target]');
    if (b) { selectedTxTarget = b.dataset.pickTarget; iosHaptic('selection'); renderTxTargetChips(); }
  });
  document.getElementById('tx-quick-notes').addEventListener('click', (e) => {
    const b = e.target.closest('[data-qnote]');
    if (b) {
      document.getElementById('tx-note').value = b.dataset.qnote;
      selectedTxCat = detectCategoryFromMerchant(b.dataset.qnote);
      renderTxCatChips();
      iosHaptic('selection');
    }
  });
  document.getElementById('tx-save-btn').addEventListener('click', () => {
    const amt = round2(parseNum(document.getElementById('tx-amt').value, 0));
    if (amt <= 0) return;
    const note = document.getElementById('tx-note').value.trim();
    const iso = document.getElementById('tx-date').value || defaultDateForMonth(state.monthId);
    const mId = iso.slice(0, 7);
    if (txModalKind === 'exp') {
      if (editingTxId) {
        const rec = state.expenses.find((x) => x.id === editingTxId);
        if (rec) Object.assign(rec, { amount: amt, cat: selectedTxCat, note, isoDate: iso, monthId: mId, date: formatShortDate(iso) });
      } else {
        state.expenses.push({ id: `exp-${Date.now()}`, monthId: mId, isoDate: iso, date: formatShortDate(iso), amount: amt, cat: selectedTxCat, note });
      }
    } else {
      if (editingTxId) {
        const rec = state.incomes.find((x) => x.id === editingTxId);
        if (rec) {
          if (rec.target === 'piggy') {
            state.piggy.balance = Math.max(0, round2(state.piggy.balance - rec.amount));
            state.piggy.history = state.piggy.history.filter((h) => h.incomeId !== rec.id);
          }
          Object.assign(rec, { amount: amt, target: selectedTxTarget, note: note || tr('incDefaultNote'), isoDate: iso, monthId: mId, date: formatShortDate(iso) });
          if (selectedTxTarget === 'piggy') {
            state.piggy.balance = round2(state.piggy.balance + amt);
            state.piggy.history.unshift({ id: `ph-${Date.now()}`, incomeId: rec.id, date: formatShortDate(iso), monthId: mId, amount: amt, note: rec.note, kind: 'in', fromBalance: false });
          }
        }
      } else {
        const incId = `inc-${Date.now()}`;
        const incNote = note || tr('incDefaultNote');
        state.incomes.push({ id: incId, monthId: mId, isoDate: iso, date: formatShortDate(iso), amount: amt, target: selectedTxTarget, note: incNote });
        if (selectedTxTarget === 'piggy') {
          state.piggy.balance = round2(state.piggy.balance + amt);
          state.piggy.history.unshift({ id: `ph-${Date.now()}`, incomeId: incId, date: formatShortDate(iso), monthId: mId, amount: amt, note: incNote, kind: 'in', fromBalance: false });
        }
      }
    }
    document.getElementById('tx-backdrop').classList.add('hidden');
    iosHaptic('success');
    saveState();
    render();
    showToast(tr('toastSaved'));
  });
  document.getElementById('tx-del-btn').addEventListener('click', () => {
    document.getElementById('tx-backdrop').classList.add('hidden');
    if (editingTxId) deleteTx(txModalKind, editingTxId);
  });

  // Sheet: Salary
  document.getElementById('sal-close').addEventListener('click', () => document.getElementById('salary-backdrop').classList.add('hidden'));
  document.getElementById('salary-backdrop').addEventListener('click', (e) => { if (e.target.id === 'salary-backdrop') e.target.classList.add('hidden'); });
  document.getElementById('sal-mark-btn').addEventListener('click', () => {
    const amt = round2(parseNum(document.getElementById('sal-modal-amt').value, 0));
    if (amt <= 0) return;
    state.salaryReceived[state.monthId] = { amount: amt, date: todayInfo().iso };
    if (state.settings.salary <= 0) state.settings.salary = amt;
    document.getElementById('salary-backdrop').classList.add('hidden');
    iosHaptic('success');
    saveState();
    render();
  });
  document.getElementById('sal-unmark-btn').addEventListener('click', () => {
    delete state.salaryReceived[state.monthId];
    document.getElementById('salary-backdrop').classList.add('hidden');
    iosHaptic('light');
    saveState();
    render();
  });

  // Sheet: Food Budget Allocation
  document.getElementById('food-close').addEventListener('click', () => document.getElementById('food-backdrop').classList.add('hidden'));
  document.getElementById('food-backdrop').addEventListener('click', (e) => { if (e.target.id === 'food-backdrop') e.target.classList.add('hidden'); });
  document.getElementById('food-scope-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-food-scope]');
    if (b) { selectedFoodScope = b.dataset.foodScope; iosHaptic('selection'); renderFoodScopeChips(); }
  });
  document.getElementById('food-save-btn').addEventListener('click', () => {
    const amt = Math.max(0, round2(parseNum(document.getElementById('food-modal-amt').value, 0)));
    setFoodBudget(amt, selectedFoodScope);
    document.getElementById('food-backdrop').classList.add('hidden');
    iosHaptic('success');
    saveState();
    render();
    showToast(tr('toastSaved'));
  });

  // Sheet: Piggy Bank
  document.getElementById('piggy-close').addEventListener('click', () => document.getElementById('piggy-backdrop').classList.add('hidden'));
  document.getElementById('piggy-backdrop').addEventListener('click', (e) => { if (e.target.id === 'piggy-backdrop') e.target.classList.add('hidden'); });
  document.getElementById('piggy-link-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-piggy-link]');
    if (b) { piggyLinkToBalance = b.dataset.piggyLink === '1'; iosHaptic('selection'); renderPiggyLinkChips(); }
  });
  document.getElementById('piggy-save-btn').addEventListener('click', () => {
    const amt = round2(parseNum(document.getElementById('piggy-modal-amt').value, 0));
    const note = document.getElementById('piggy-modal-note').value.trim();
    if (piggyModalMode === 'plan') {
      state.piggy.monthlyPlan = Math.max(0, amt);
    } else if (amt > 0) {
      addPiggyMovement(piggyModalMode, amt, note, piggyLinkToBalance);
    }
    document.getElementById('piggy-backdrop').classList.add('hidden');
    iosHaptic('success');
    saveState();
    render();
  });

  // Sheet: Fixed Payment
  document.getElementById('fix-close').addEventListener('click', () => document.getElementById('fix-backdrop').classList.add('hidden'));
  document.getElementById('fix-backdrop').addEventListener('click', (e) => { if (e.target.id === 'fix-backdrop') e.target.classList.add('hidden'); });
  document.getElementById('fix-scope-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fix-scope]');
    if (b) { selectedFixScope = b.dataset.fixScope; iosHaptic('selection'); renderFixChips(); }
  });
  document.getElementById('fix-colors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-fix-color]');
    if (b) { selectedFixColor = b.dataset.fixColor; iosHaptic('selection'); renderFixChips(); }
  });
  document.getElementById('fix-save-btn').addEventListener('click', () => {
    const label = document.getElementById('fix-name').value.trim();
    const amount = round2(parseNum(document.getElementById('fix-amt').value, 0));
    if (!label || amount <= 0) return;
    if (editingFixId) {
      const rec = state.fixedItems.find((x) => x.id === editingFixId);
      if (rec) {
        Object.assign(rec, { label, amount, scope: selectedFixScope, color: selectedFixColor });
        if (state.fixedPaid[state.monthId]?.[editingFixId]) {
          state.fixedPaid[state.monthId][editingFixId].amount = amount;
        }
      }
    } else {
      state.fixedItems.push({ id: `fix-${Date.now()}`, label, amount, scope: selectedFixScope, color: selectedFixColor });
    }
    document.getElementById('fix-backdrop').classList.add('hidden');
    iosHaptic('success');
    saveState();
    render();
  });
  document.getElementById('fix-del-btn').addEventListener('click', () => {
    if (!editingFixId) return;
    const prev = JSON.parse(JSON.stringify(state));
    state.fixedItems = state.fixedItems.filter((x) => x.id !== editingFixId);
    for (const mKey of Object.keys(state.fixedPaid || {})) {
      if (state.fixedPaid[mKey]) delete state.fixedPaid[mKey][editingFixId];
    }
    document.getElementById('fix-backdrop').classList.add('hidden');
    iosHaptic('warning');
    saveState();
    render();
    showToast(tr('toastDeleted'), () => { state = prev; saveState(); render(); showToast(tr('toastRestored')); });
  });

  // Sheet: Goal / Debt
  document.getElementById('goal-close').addEventListener('click', () => document.getElementById('goal-backdrop').classList.add('hidden'));
  document.getElementById('goal-backdrop').addEventListener('click', (e) => { if (e.target.id === 'goal-backdrop') e.target.classList.add('hidden'); });
  document.getElementById('goal-kind-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-goal-kind]');
    if (b) { selectedGoalKind = b.dataset.goalKind; iosHaptic('selection'); renderGoalKindChips(); }
  });
  ['goal-total', 'goal-start', 'goal-end'].forEach((id) => document.getElementById(id).addEventListener('input', updateGoalPreview));
  document.getElementById('goal-save-btn').addEventListener('click', () => {
    const title = document.getElementById('goal-title').value.trim() || tr(selectedGoalKind === 'debt' ? 'goalTagDebt' : 'goalTagSaving');
    const total = round2(parseNum(document.getElementById('goal-total').value, 0));
    const startMonth = document.getElementById('goal-start').value;
    let deadline = document.getElementById('goal-end').value;
    if (total <= 0) return;
    if (monthIdToIndex(deadline) < monthIdToIndex(startMonth)) deadline = startMonth;
    if (editingGoalId) {
      const rec = state.goals.find((x) => x.id === editingGoalId);
      if (rec) {
        Object.assign(rec, { kind: selectedGoalKind, title, total, startMonth, deadline, color: selectedGoalKind === 'debt' ? '#FF453A' : '#30D5C8' });
        const validMonths = new Set(goalSchedule(rec).map((s) => s.monthId));
        if (rec.paidMonths) {
          for (const mk of Object.keys(rec.paidMonths)) {
            if (!validMonths.has(mk)) delete rec.paidMonths[mk];
          }
        }
      }
    } else {
      state.goals.push({ id: `goal-${Date.now()}`, kind: selectedGoalKind, title, total, startMonth, deadline, color: selectedGoalKind === 'debt' ? '#FF453A' : '#30D5C8', paidMonths: {} });
    }
    document.getElementById('goal-backdrop').classList.add('hidden');
    iosHaptic('success');
    saveState();
    render();
  });
  document.getElementById('goal-del-btn').addEventListener('click', () => {
    if (!editingGoalId) return;
    const prev = JSON.parse(JSON.stringify(state));
    state.goals = state.goals.filter((x) => x.id !== editingGoalId);
    document.getElementById('goal-backdrop').classList.add('hidden');
    iosHaptic('warning');
    saveState();
    render();
    showToast(tr('toastDeleted'), () => { state = prev; saveState(); render(); showToast(tr('toastRestored')); });
  });

  // Sheet: Custom Category
  document.getElementById('open-cat-btn').addEventListener('click', (e) => { e.stopPropagation(); iosHaptic('light'); openCatModal(); });
  document.getElementById('cat-close').addEventListener('click', () => document.getElementById('cat-backdrop').classList.add('hidden'));
  document.getElementById('cat-backdrop').addEventListener('click', (e) => { if (e.target.id === 'cat-backdrop') e.target.classList.add('hidden'); });
  document.getElementById('cat-colors').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cat-color]');
    if (b) {
      selectedCatColor = b.dataset.catColor;
      document.querySelectorAll('#cat-colors .color-dot-btn').forEach((x) => x.classList.toggle('active', x === b));
      iosHaptic('selection');
    }
  });
  document.getElementById('cat-save-btn').addEventListener('click', () => {
    const label = document.getElementById('cat-name').value.trim();
    if (!label) return;
    state.customCats.push({ id: `cat-${Date.now()}`, label, color: selectedCatColor });
    document.getElementById('cat-backdrop').classList.add('hidden');
    iosHaptic('success');
    saveState();
    render();
  });
  document.getElementById('custom-cats-list').addEventListener('click', (e) => {
    const b = e.target.closest('[data-del-cat]');
    if (!b) return;
    state.customCats = state.customCats.filter((c) => c.id !== b.dataset.delCat);
    iosHaptic('warning');
    saveState();
    render();
  });

  // Sheet: AI Assistant
  document.getElementById('open-ai-btn').addEventListener('click', () => { iosHaptic('medium'); renderAiChat(); document.getElementById('ai-backdrop').classList.remove('hidden'); });
  document.getElementById('ai-close').addEventListener('click', () => document.getElementById('ai-backdrop').classList.add('hidden'));
  document.getElementById('ai-backdrop').addEventListener('click', (e) => { if (e.target.id === 'ai-backdrop') e.target.classList.add('hidden'); });
  document.getElementById('ai-chips').addEventListener('click', (e) => {
    const b = e.target.closest('[data-ai-chip]');
    if (b) sendAiMessage(b.dataset.aiChip);
  });
  document.getElementById('ai-send-btn').addEventListener('click', () => {
    const inp = document.getElementById('ai-input');
    const v = inp.value;
    inp.value = '';
    sendAiMessage(v);
  });
  document.getElementById('ai-input').addEventListener('keydown', (e) => {
    if (e.key === 'Enter') {
      const v = e.target.value;
      e.target.value = '';
      sendAiMessage(v);
    }
  });
  document.getElementById('ai-messages').addEventListener('click', (e) => {
    const btn = e.target.closest('[data-ai-undo]');
    if (!btn) return;
    const idx = Number(btn.dataset.aiUndo);
    const entry = aiChatLog[idx];
    if (entry && entry.snapshot) {
      state = entry.snapshot;
      entry.snapshot = null;
      iosHaptic('light');
      saveState();
      render();
      renderAiChat();
      showToast(tr('aiUndone'));
    }
  });

  // Settings Controls
  document.getElementById('sw-faceid').addEventListener('change', (e) => {
    const want = e.target.checked;
    state.ios.faceId = want;
    iosHaptic('selection');
    saveState();
    postNative({ type: 'setFaceId', enabled: want });
  });
  document.getElementById('sw-notif-all').addEventListener('change', (e) => { state.ios.notifAll = e.target.checked; iosHaptic('selection'); saveState(); renderSettings(); });
  document.getElementById('sw-notif-payday').addEventListener('change', (e) => { state.ios.notifPayday = e.target.checked; iosHaptic('selection'); saveState(); });
  document.getElementById('sw-notif-goals').addEventListener('change', (e) => { state.ios.notifGoals = e.target.checked; iosHaptic('selection'); saveState(); });
  document.getElementById('sw-notif-evening').addEventListener('change', (e) => { state.ios.notifEvening = e.target.checked; iosHaptic('selection'); saveState(); });
  document.getElementById('inp-notif-time').addEventListener('change', (e) => { state.ios.notifEveningTime = e.target.value || '20:30'; saveState(); });
  document.getElementById('sw-notif-monthend').addEventListener('change', (e) => { state.ios.notifMonthEnd = e.target.checked; iosHaptic('selection'); saveState(); });
  document.getElementById('sw-notif-ap').addEventListener('change', (e) => { state.ios.notifApplePay = e.target.checked; iosHaptic('selection'); saveState(); });
  const APPLE_PAY_SHORTCUT_URL = 'https://www.icloud.com/shortcuts/230d636c734440e3a763b6b525097be1';
  document.getElementById('ap-open-shortcuts-btn').addEventListener('click', () => {
    iosHaptic('medium');
    if (!postNative({ type: 'openUrl', url: APPLE_PAY_SHORTCUT_URL })) {
      window.open(APPLE_PAY_SHORTCUT_URL, '_blank');
    }
  });
  document.getElementById('ap-test-btn').addEventListener('click', () => {
    ingestApplePayList([{ amount: 1, merchant: 'Lidl (Test)', isoDate: todayInfo().iso }]);
  });
  document.getElementById('inp-set-salary').addEventListener('change', (e) => { state.settings.salary = Math.max(0, round2(parseNum(e.target.value, 0))); saveState(); });
  document.getElementById('inp-set-payday').addEventListener('change', (e) => { state.settings.payday = Math.min(31, Math.max(1, Math.round(parseNum(e.target.value, 31)))); saveState(); });
  document.getElementById('sel-currency').addEventListener('change', (e) => { state.settings.currency = e.target.value; iosHaptic('selection'); saveState(); render(); });
  document.getElementById('sel-lang').addEventListener('change', (e) => { state.lang = e.target.value; iosHaptic('selection'); saveState(); render(); });
  document.getElementById('sel-theme').addEventListener('change', (e) => { state.theme = e.target.value; iosHaptic('selection'); saveState(); applyTheme(); });

  // Export / Import / Reset
  document.getElementById('export-btn').addEventListener('click', () => {
    const json = JSON.stringify(state, null, 2);
    const filename = `my-finance-backup-${todayInfo().iso}.json`;
    iosHaptic('light');
    if (postNative({ type: 'exportBackup', filename, content: json })) {
      showToast(tr('toastExported'));
      return;
    }
    const blob = new Blob([json], { type: 'application/json' });
    const a = document.createElement('a');
    a.href = URL.createObjectURL(blob);
    a.download = filename;
    a.click();
    showToast(tr('toastExported'));
  });
  document.getElementById('import-btn').addEventListener('click', () => document.getElementById('import-file-input').click());
  document.getElementById('import-file-input').addEventListener('change', (e) => {
    const f = e.target.files?.[0];
    if (!f) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        state = sanitizeState(JSON.parse(String(reader.result || '{}')));
        state.welcomeDone = true;
        saveState();
        render();
        showToast(tr('toastImported'));
      } catch {
        showToast(tr('toastImportErr'));
      }
    };
    reader.readAsText(f);
    e.target.value = '';
  });
  document.getElementById('reset-btn').addEventListener('click', () => {
    document.getElementById('confirm-title').textContent = tr('confirmResetTitle');
    document.getElementById('confirm-text').textContent = tr('confirmResetText');
    document.getElementById('confirm-ok').textContent = tr('resetBtn');
    document.getElementById('confirm-cancel').textContent = tr('cancelBtn');
    document.getElementById('confirm-backdrop').classList.remove('hidden');
  });
  document.getElementById('confirm-cancel').addEventListener('click', () => document.getElementById('confirm-backdrop').classList.add('hidden'));
  document.getElementById('confirm-ok').addEventListener('click', () => {
    const prev = JSON.parse(JSON.stringify(state));
    state = makeDefaultState();
    state.welcomeDone = true;
    aiChatLog = [];
    document.getElementById('confirm-backdrop').classList.add('hidden');
    inSettings = false;
    iosHaptic('warning');
    saveState();
    render();
    showToast(tr('toastResetDone'), () => { state = prev; saveState(); render(); showToast(tr('toastRestored')); });
  });

  // Welcome Modal
  document.getElementById('w-langs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-lang]');
    if (b) { welcomeLang = b.dataset.lang; iosHaptic('selection'); updateWelcomeUI(); }
  });
  document.getElementById('w-curs').addEventListener('click', (e) => {
    const b = e.target.closest('[data-cur]');
    if (b) { welcomeCur = b.dataset.cur; iosHaptic('selection'); updateWelcomeUI(); }
  });
  document.getElementById('w-start-btn').addEventListener('click', () => {
    state.lang = welcomeLang;
    state.settings.currency = welcomeCur;
    const sal = round2(parseNum(document.getElementById('w-salary').value, 0));
    if (sal > 0) state.settings.salary = sal;
    state.welcomeDone = true;
    document.getElementById('welcome-backdrop').classList.add('hidden');
    iosHaptic('success');
    saveState();
    render();
  });

  document.getElementById('toast-undo').addEventListener('click', () => {
    if (activeUndoFn) {
      const fn = activeUndoFn;
      activeUndoFn = null;
      document.getElementById('ios-toast').classList.remove('show');
      fn();
    }
  });

  // Export core functions for unit tests in Node
  if (typeof window !== 'undefined') {
    window.__mfTest = {
      getState: () => state,
      setState: (s) => { state = sanitizeState(s); },
      makeDefaultState,
      goalSchedule,
      goalChargeInMonth,
      calcMonth,
      getFoodBudgetFor,
      setFoodBudget,
      localAiParse,
      executeAiActions,
      ingestApplePayList,
      addPiggyMovement,
      deletePiggyEntry,
      deleteTx,
    };
  }

  initLiveDragAndDrop();
  render();
  postNative({ type: 'ready' });
})();

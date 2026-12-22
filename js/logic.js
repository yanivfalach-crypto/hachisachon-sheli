(function (root, factory) {
  var api = factory();
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SavingsLogic = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
// Monthly credit day is the 1st.
// Interest for a month is annualRate/12 of the balance before that month's deposit,
// rounded half-up to the nearest agora. Missed months are applied oldest-first on open.
// Turning a promise on credits the current month only, not older months.

const CREDIT_DAY = 1;
const MAX_CATCH_UP_MONTHS = 240;
const CHILD_IDS = ['aviv', 'ziv', 'naomi', 'daniela'];

function defaultChildName(id) {
  const index = CHILD_IDS.indexOf(id);
  return index >= 0 ? `ילד ${index + 1}` : '';
}

function isDefaultChildName(id, name) {
  return Boolean(id) && String(name || '') === defaultChildName(id);
}

const MONTH_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const HEX_RE = /^#[0-9a-fA-F]{6}$/;
const TX_TYPES = new Set(['deposit', 'withdrawal', 'monthly', 'interest']);

const TEMPLATE = {
  version: 1,
  app: 'my-savings',
  pin: null,
  children: [
    childTemplate('aviv', defaultChildName('aviv'), '#c65312', '🦊', 'אופניים', 50000, '🚲'),
    childTemplate('ziv', defaultChildName('ziv'), '#0c7f6b', '🐻', 'לגו', 20000, '🧱'),
    childTemplate('naomi', defaultChildName('naomi'), '#2f6fbe', '🦁', 'כדור', 15000, '⚽'),
    childTemplate('daniela', defaultChildName('daniela'), '#d23b6e', '🦄', 'ספרים', 12000, '📚'),
  ],
};

function childTemplate(id, name, color, avatar, goalName, goalAmount, icon) {
  return {
    id,
    name,
    color,
    avatar,
    goal: { name: goalName, amountAgorot: goalAmount, icon },
    monthlyDepositAgorot: 0,
    annualRateHundredths: 0,
    settledThrough: null,
    transactions: [],
  };
}

function defaultState() {
  return structuredClone(TEMPLATE);
}

function formatMonth(year, month) {
  return `${year}-${String(month).padStart(2, '0')}`;
}

function eligibleMonth(today, creditDay = CREDIT_DAY) {
  let year = today.getFullYear();
  let month = today.getMonth() + 1;
  if (today.getDate() < creditDay) {
    month -= 1;
    if (month === 0) {
      month = 12;
      year -= 1;
    }
  }
  return formatMonth(year, month);
}

function nextMonth(ym) {
  let [year, month] = ym.split('-').map(Number);
  month += 1;
  if (month === 13) {
    month = 1;
    year += 1;
  }
  return formatMonth(year, month);
}

function previousMonth(ym) {
  let [year, month] = ym.split('-').map(Number);
  month -= 1;
  if (month === 0) {
    month = 12;
    year -= 1;
  }
  return formatMonth(year, month);
}

function compareMonths(a, b) {
  if (a === b) return 0;
  return a < b ? -1 : 1;
}

function creditDate(month, creditDay = CREDIT_DAY) {
  const [year, mon] = month.split('-');
  return `${year}-${mon}-${String(creditDay).padStart(2, '0')}`;
}

function todayISO(date) {
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function formatDate(iso) {
  const [year, month, day] = iso.split('-').map(Number);
  return `${day}.${month}.${year}`;
}

const HEBREW_MONTHS = [
  '',
  'ינואר',
  'פברואר',
  'מרץ',
  'אפריל',
  'מאי',
  'יוני',
  'יולי',
  'אוגוסט',
  'ספטמבר',
  'אוקטובר',
  'נובמבר',
  'דצמבר',
];

function formatHebrewMonth(ym) {
  const [year, month] = ym.split('-').map(Number);
  return `${HEBREW_MONTHS[month]} ${year}`;
}

function wholeShekels(agorot) {
  return Math.floor((Math.abs(agorot) + 50) / 100);
}

function formatAgorot(agorot) {
  const grouped = String(wholeShekels(agorot)).replace(/\B(?=(\d{3})+(?!\d))/g, ',');
  return `${agorot < 0 ? '-' : ''}₪${grouped}`;
}

function formatAgorotInput(agorot) {
  return String(wholeShekels(agorot));
}

function formatRate(hundredths) {
  const whole = Math.floor(hundredths / 100);
  const frac = hundredths % 100;
  if (frac === 0) return String(whole);
  if (frac % 10 === 0) return `${whole}.${frac / 10}`;
  return `${whole}.${String(frac).padStart(2, '0')}`;
}

function parseMoney(raw, { allowZero = false, zeroError } = {}) {
  let text = String(raw ?? '').trim().replace(/₪/g, '').replace(/\s/g, '').replace(',', '.');
  if (text.startsWith('-')) {
    return { ok: false, error: zeroError || 'צריך להזין סכום גדול מאפס' };
  }
  if (!text) {
    return {
      ok: false,
      error: allowZero ? 'צריך למלא סכום (אפשר 0)' : (zeroError || 'צריך להזין סכום גדול מאפס'),
    };
  }
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { ok: false, error: 'הסכום צריך להיות מספר, עד שתי ספרות אחרי הנקודה' };
  }
  const [whole, frac = ''] = text.split('.');
  const agorot = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (!Number.isSafeInteger(agorot) || agorot > 100_000_000) {
    return { ok: false, error: 'הסכום גדול מדי' };
  }
  if (agorot === 0 && !allowZero) {
    return { ok: false, error: zeroError || 'צריך להזין סכום גדול מאפס' };
  }
  return { ok: true, agorot };
}

function parseRate(raw) {
  const text = String(raw ?? '').trim().replace(/%/g, '').replace(/\s/g, '').replace(',', '.');
  if (!text) return { ok: false, error: 'צריך למלא אחוז (אפשר 0)' };
  if (text.startsWith('-')) return { ok: false, error: 'התשואה לא יכולה להיות שלילית' };
  if (!/^\d+(\.\d{1,2})?$/.test(text)) {
    return { ok: false, error: 'התשואה צריכה להיות מספר בין 0 ל-100, עד שתי ספרות אחרי הנקודה' };
  }
  const [whole, frac = ''] = text.split('.');
  const hundredths = Number(whole) * 100 + Number((frac + '00').slice(0, 2));
  if (hundredths > 10000) return { ok: false, error: 'התשואה יכולה להיות עד 100% בשנה' };
  return { ok: true, hundredths };
}

function balanceAgorot(transactions) {
  let total = 0;
  for (const tx of transactions) {
    if (tx.deleted) continue;
    total += tx.type === 'withdrawal' ? -tx.amountAgorot : tx.amountAgorot;
  }
  return total;
}

function sha256(ascii) {
  function rotate(value, amount) {
    return (value >>> amount) | (value << (32 - amount));
  }
  const k = [];
  const iv = [];
  const composite = {};
  for (let candidate = 2; k.length < 64; candidate += 1) {
    if (composite[candidate]) continue;
    for (let i = 0; i < 313; i += candidate) composite[i] = candidate;
    iv.push((candidate ** 0.5 * 4294967296) | 0);
    k.push((candidate ** (1 / 3) * 4294967296) | 0);
  }
  const bitLength = ascii.length * 8;
  let padded = `${ascii}\x80`;
  while ((padded.length % 64) !== 56) padded += '\x00';
  const words = [];
  for (let i = 0; i < padded.length; i += 1) {
    words[i >> 2] = (words[i >> 2] || 0) | (padded.charCodeAt(i) << ((3 - i) % 4) * 8);
  }
  words[words.length] = (bitLength / 4294967296) | 0;
  words[words.length] = bitLength;
  const hash = iv.slice(0, 8);
  for (let j = 0; j < words.length;) {
    const w = words.slice(j, j += 16);
    const old = hash.slice(0, 8);
    const next = hash.slice(0, 8);
    for (let i = 0; i < 64; i += 1) {
      const w15 = w[i - 15];
      const w2 = w[i - 2];
      const a = next[0];
      const e = next[4];
      const extra = (i < 16) ? w[i] : (
        w[i - 16]
        + (rotate(w15, 7) ^ rotate(w15, 18) ^ (w15 >>> 3))
        + w[i - 7]
        + (rotate(w2, 17) ^ rotate(w2, 19) ^ (w2 >>> 10))
      ) | 0;
      w[i] = extra;
      const temp1 = (next[7]
        + (rotate(e, 6) ^ rotate(e, 11) ^ rotate(e, 25))
        + ((e & next[5]) ^ ((~e) & next[6]))
        + k[i]
        + extra) | 0;
      const temp2 = ((rotate(a, 2) ^ rotate(a, 13) ^ rotate(a, 22))
        + ((a & next[1]) ^ (a & next[2]) ^ (next[1] & next[2]))) | 0;
      next.unshift((temp1 + temp2) | 0);
      next[4] = (next[4] + temp1) | 0;
      next.pop();
    }
    for (let i = 0; i < 8; i += 1) hash[i] = (next[i] + old[i]) | 0;
  }
  return hash.map((word) => {
    let part = '';
    for (let shift = 3; shift >= 0; shift -= 1) {
      const bite = (word >> (shift * 8)) & 255;
      part += (bite < 16 ? '0' : '') + bite.toString(16);
    }
    return part;
  }).join('');
}

function hashPin(pin) {
  return sha256(`my-savings:${pin}`);
}

function pinMatches(entered, stored) {
  const pin = validatePin(entered);
  if (!pin.ok || !stored) return false;
  if (/^\d{4}$/.test(stored)) return pin.pin === stored;
  return hashPin(pin.pin) === String(stored).toLowerCase();
}

function autoCreditId(childId, month, type) {
  const suffix = type === 'interest' ? 'interest' : 'deposit';
  return `auto-${childId}-${month}-${suffix}`;
}

function remainingAgorot(balance, goal) {
  return Math.max(0, goal - Math.max(0, balance));
}

function progressPercent(balance, goal) {
  if (goal <= 0 || balance <= 0) return 0;
  if (balance >= goal) return 100;
  return Math.floor((balance * 100) / goal);
}

// annualRateHundredths: 500 means 5.00%. Monthly rate is annual/12.
// interest agorot = round_half_up(balance * hundredths / 120000)
function interestAgorot(balance, annualRateHundredths) {
  if (!Number.isInteger(balance) || balance <= 0) return 0;
  if (!Number.isInteger(annualRateHundredths) || annualRateHundredths <= 0) return 0;
  const numerator = balance * annualRateHundredths;
  const denominator = 120000;
  return Math.floor((numerator + Math.floor(denominator / 2)) / denominator);
}

function forecastFrom(balance, monthlyDepositAgorot, annualRateHundredths, steps) {
  let bal = Math.max(0, balance);
  const monthly = Math.max(0, monthlyDepositAgorot);
  const count = Math.max(0, steps);
  let deposits = 0;
  let interest = 0;
  const rows = [];
  for (let i = 0; i < count; i += 1) {
    const interestPart = interestAgorot(bal, annualRateHundredths);
    bal += interestPart + monthly;
    deposits += monthly;
    interest += interestPart;
    rows.push({
      interestAgorot: interestPart,
      depositAgorot: monthly,
      balanceAgorot: bal,
    });
  }
  return {
    balanceAgorot: bal,
    depositsAgorot: deposits,
    interestAgorot: interest,
    rows,
  };
}

function projectBalance(balance, monthlyDepositAgorot, annualRateHundredths, months) {
  return forecastFrom(balance, monthlyDepositAgorot, annualRateHundredths, months).balanceAgorot;
}

function upcomingCreditMonths(child, today, limit) {
  const eligible = eligibleMonth(today);
  let start;
  if (!child.settledThrough) {
    if (child.monthlyDepositAgorot <= 0 && child.annualRateHundredths <= 0) return [];
    start = eligible;
  } else {
    start = nextMonth(child.settledThrough);
  }
  const months = [];
  let month = start;
  let guard = 0;
  const cap = Math.max(0, limit);
  while (months.length < cap && guard < MAX_CATCH_UP_MONTHS) {
    months.push(month);
    month = nextMonth(month);
    guard += 1;
  }
  return months;
}

function forecastChild(child, today) {
  const balance = balanceAgorot(child.transactions);
  const monthly = Math.max(0, child.monthlyDepositAgorot);
  const rate = Math.max(0, child.annualRateHundredths);
  const yearMonths = upcomingCreditMonths(child, today, 24)
    .filter((month) => compareMonths(month, formatMonth(today.getFullYear(), 12)) <= 0);
  const twelveMonths = upcomingCreditMonths(child, today, 12);
  const pack = (monthIds) => {
    const forecast = forecastFrom(balance, monthly, rate, monthIds.length);
    forecast.rows = forecast.rows.map((row, index) => ({ ...row, month: monthIds[index] }));
    return forecast;
  };
  return {
    nowAgorot: balance,
    yearEnd: pack(yearMonths),
    inTwelveMonths: pack(twelveMonths),
  };
}

function nextCreditDateISO(child, today) {
  if (child.monthlyDepositAgorot <= 0 && child.annualRateHundredths <= 0) return null;
  if (!child.settledThrough) return creditDate(eligibleMonth(today));
  return creditDate(nextMonth(child.settledThrough));
}

function validateName(name, emptyError = 'השם לא יכול להיות ריק', max = 24) {
  const text = String(name ?? '').trim();
  if (!text) return { ok: false, error: emptyError };
  if ([...text].length > max) return { ok: false, error: `אפשר עד ${max} תווים` };
  return { ok: true, name: text };
}

function validatePin(pin) {
  const text = String(pin ?? '').trim();
  if (!/^\d{4}$/.test(text)) return { ok: false, error: 'הקוד צריך להיות 4 ספרות' };
  return { ok: true, pin: text };
}

function validateDate(value) {
  const text = String(value ?? '').trim();
  if (!/^\d{4}-\d{2}-\d{2}$/.test(text)) return { ok: false, error: 'צריך לבחור תאריך' };
  const [year, month, day] = text.split('-').map(Number);
  const dt = new Date(Date.UTC(year, month - 1, day));
  if (dt.getUTCFullYear() !== year || dt.getUTCMonth() !== month - 1 || dt.getUTCDate() !== day) {
    return { ok: false, error: 'התאריך לא תקין' };
  }
  return { ok: true, date: text };
}

function validateNote(note) {
  const text = String(note ?? '').trim();
  if ([...text].length > 80) return { ok: false, error: 'ההערה ארוכה מדי (עד 80 תווים)' };
  return { ok: true, note: text };
}

function createId() {
  if (globalThis.crypto?.randomUUID) return crypto.randomUUID();
  return `id-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`;
}

function applyManualTransaction(child, input, now = new Date()) {
  if (input.type !== 'deposit' && input.type !== 'withdrawal') {
    return { ok: false, error: 'סוג התנועה לא מוכר' };
  }
  const amount = parseMoney(input.amountRaw, {
    zeroError: input.type === 'withdrawal'
      ? 'צריך להזין סכום גדול מאפס'
      : 'צריך להזין סכום גדול מאפס',
  });
  const date = validateDate(input.date);
  const note = validateNote(input.note);
  if (!amount.ok) return { ok: false, field: 'amount', error: amount.error };
  if (!date.ok) return { ok: false, field: 'date', error: date.error };
  if (!note.ok) return { ok: false, field: 'note', error: note.error };
  const balance = balanceAgorot(child.transactions);
  if (input.type === 'withdrawal' && amount.agorot > balance) {
    return { ok: false, field: 'amount', error: 'אי אפשר למשוך יותר ממה שיש בקופה' };
  }
  const tx = {
    id: createId(),
    type: input.type,
    amountAgorot: amount.agorot,
    date: date.date,
    note: note.note,
    creditMonth: null,
    createdAt: now.toISOString(),
  };
  return {
    ok: true,
    tx,
    child: { ...child, transactions: [...child.transactions, tx] },
  };
}

function hasCredit(transactions, type, month) {
  return transactions.some((tx) => !tx.deleted && tx.type === type && tx.creditMonth === month);
}

function makeAutoTx(childId, type, amountAgorot, month) {
  const date = creditDate(month);
  return {
    id: autoCreditId(childId, month, type),
    type,
    amountAgorot,
    date,
    note: '',
    creditMonth: month,
    deleted: false,
    createdAt: type === 'interest' ? `${date}T00:00:01.000Z` : `${date}T00:00:02.000Z`,
  };
}

function preferTx(a, b) {
  const aTime = a.createdAt || '';
  const bTime = b.createdAt || '';
  if (aTime !== bTime) return aTime > bTime ? a : b;
  if (a.deleted || b.deleted) return { ...(b.deleted ? b : a), deleted: true };
  return b;
}

function normalizeTransactionList(childId, transactions) {
  const byId = new Map();
  for (const tx of transactions || []) {
    let next = { ...tx, deleted: Boolean(tx.deleted) };
    if ((next.type === 'monthly' || next.type === 'interest') && next.creditMonth) {
      next = { ...next, id: autoCreditId(childId, next.creditMonth, next.type) };
    }
    const prev = byId.get(next.id);
    byId.set(next.id, prev ? preferTx(prev, next) : next);
  }
  return [...byId.values()];
}

function catchUpChild(child, today, options) {
  child = { ...child, transactions: normalizeTransactionList(child.id, child.transactions) };
  if (!child.settledThrough) return { child, added: [] };
  const eligible = eligibleMonth(today);
  if (compareMonths(child.settledThrough, eligible) >= 0) return { child, added: [] };

  const added = [];
  let balance = balanceAgorot(child.transactions);
  let month = nextMonth(child.settledThrough);
  let lastDone = child.settledThrough;
  let guard = 0;
  // The month a promise starts has no prior month in the plan, so it does not
  // earn interest on money that was not sitting there yet. The deposit is recorded alone.
  let skipInterest = Boolean(options && options.skipOpeningInterest);

  while (compareMonths(month, eligible) <= 0 && guard < MAX_CATCH_UP_MONTHS) {
    guard += 1;
    const existing = child.transactions.concat(added);
    if (!skipInterest && !hasCredit(existing, 'interest', month) && child.annualRateHundredths > 0) {
      const interest = interestAgorot(balance, child.annualRateHundredths);
      if (interest > 0) {
        added.push(makeAutoTx(child.id, 'interest', interest, month));
        balance += interest;
      }
    }
    skipInterest = false;
    if (!hasCredit(existing, 'monthly', month) && child.monthlyDepositAgorot > 0) {
      added.push(makeAutoTx(child.id, 'monthly', child.monthlyDepositAgorot, month));
      balance += child.monthlyDepositAgorot;
    }
    lastDone = month;
    month = nextMonth(month);
  }

  if (added.length === 0 && lastDone === child.settledThrough) return { child, added: [] };
  return {
    child: {
      ...child,
      settledThrough: lastDone,
      transactions: added.length ? [...child.transactions, ...added] : child.transactions,
    },
    added,
  };
}

function settleChild(child, today) {
  let next = child;
  let skipOpeningInterest = false;
  if (!next.settledThrough && (next.monthlyDepositAgorot > 0 || next.annualRateHundredths > 0)) {
    next = { ...next, settledThrough: previousMonth(eligibleMonth(today)) };
    skipOpeningInterest = true;
  }
  return catchUpChild(next, today, { skipOpeningInterest });
}

function updateAllowance(child, monthlyDepositAgorot, annualRateHundredths, today) {
  const settled = settleChild(child, today);
  let next = {
    ...settled.child,
    monthlyDepositAgorot,
    annualRateHundredths,
  };
  if (!next.settledThrough && (monthlyDepositAgorot > 0 || annualRateHundredths > 0)) {
    next = settleChild(next, today).child;
  }
  next.updatedAt = new Date().toISOString();
  return next;
}

function settleState(state, today) {
  let changed = false;
  const celebrations = [];
  const children = state.children.map((child) => {
    const before = balanceAgorot(child.transactions);
    const result = settleChild(child, today);
    const after = balanceAgorot(result.child.transactions);
    const cursorMoved = result.child.settledThrough !== child.settledThrough;
    if (result.added.length > 0 || cursorMoved) changed = true;
    if (result.added.length > 0 && before < child.goal.amountAgorot && after >= child.goal.amountAgorot) {
      celebrations.push(child.id);
    }
    if (!cursorMoved) return result.child;
    return { ...result.child, settledUpdatedAt: new Date().toISOString() };
  });
  return {
    state: changed ? { ...state, children } : state,
    changed,
    celebrations,
  };
}

function fail(error) {
  return { ok: false, error };
}

function sanitizeTx(tx) {
  if (!tx || typeof tx !== 'object') return fail('תנועה בגיבוי לא תקינה');
  const id = String(tx.id || '');
  if (!id || id.length > 120) return fail('תנועה בגיבוי לא תקינה');
  if (!TX_TYPES.has(tx.type)) return fail('סוג תנועה בגיבוי לא מוכר');
  if (!Number.isInteger(tx.amountAgorot) || tx.amountAgorot <= 0 || tx.amountAgorot > 100_000_000) {
    return fail('סכום בגיבוי לא תקין');
  }
  const date = validateDate(tx.date);
  if (!date.ok) return fail('תאריך בגיבוי לא תקין');
  const note = validateNote(tx.note || '');
  if (!note.ok) return fail(note.error);
  let creditMonth = tx.creditMonth ?? null;
  if (tx.type === 'monthly' || tx.type === 'interest') {
    if (typeof creditMonth !== 'string' || !MONTH_RE.test(creditMonth)) {
      return fail('חודש זיכוי בגיבוי לא תקין');
    }
  } else if (creditMonth != null) {
    return fail('תנועה רגילה לא צריכה חודש זיכוי');
  }
  const createdAt = typeof tx.createdAt === 'string' && tx.createdAt.length <= 40
    ? tx.createdAt
    : `${date.date}T00:00:00.000Z`;
  return {
    ok: true,
    tx: {
      id,
      type: tx.type,
      amountAgorot: tx.amountAgorot,
      date: date.date,
      note: note.note,
      creditMonth,
      createdAt,
      deleted: Boolean(tx.deleted),
    },
  };
}

function sanitizeChild(raw) {
  if (!raw || typeof raw !== 'object') return fail('פרופיל בגיבוי לא תקין');
  const id = String(raw.id || '');
  if (!CHILD_IDS.includes(id)) return fail('הגיבוי מכיל פרופיל לא מוכר');
  const name = validateName(raw.name);
  if (!name.ok) return fail('שם בגיבוי לא תקין');
  if (!HEX_RE.test(String(raw.color || ''))) return fail('צבע בגיבוי לא תקין');
  const avatar = String(raw.avatar || '').trim();
  if (!avatar || [...avatar].length > 4) return fail('דמות בגיבוי לא תקינה');
  const goal = raw.goal || {};
  const goalName = validateName(goal.name, 'צריך שם ליעד');
  if (!goalName.ok) return fail('שם יעד בגיבוי לא תקין');
  if (!Number.isInteger(goal.amountAgorot) || goal.amountAgorot <= 0 || goal.amountAgorot > 100_000_000) {
    return fail('סכום יעד בגיבוי לא תקין');
  }
  const icon = String(goal.icon || '').trim();
  if (!icon || [...icon].length > 4) return fail('סמל יעד בגיבוי לא תקין');
  if (!Number.isInteger(raw.monthlyDepositAgorot) || raw.monthlyDepositAgorot < 0 || raw.monthlyDepositAgorot > 100_000_000) {
    return fail('הפקדה חודשית בגיבוי לא תקינה');
  }
  if (!Number.isInteger(raw.annualRateHundredths) || raw.annualRateHundredths < 0 || raw.annualRateHundredths > 10000) {
    return fail('תשואה בגיבוי לא תקינה');
  }
  let settledThrough = raw.settledThrough;
  if (settledThrough == null || settledThrough === '') settledThrough = null;
  else if (typeof settledThrough !== 'string' || !MONTH_RE.test(settledThrough)) {
    return fail('חודש זיכוי בגיבוי לא תקין');
  }
  if (!Array.isArray(raw.transactions)) return fail('היסטוריה בגיבוי לא תקינה');
  const sourceTransactions = normalizeTransactionList(id, raw.transactions);
  const transactions = [];
  const ids = new Set();
  const credits = new Set();
  let running = 0;
  for (const tx of sourceTransactions) {
    const clean = sanitizeTx(tx);
    if (!clean.ok) return clean;
    if (ids.has(clean.tx.id)) return fail('יש תנועה כפולה בגיבוי');
    ids.add(clean.tx.id);
    if (clean.tx.creditMonth && !clean.tx.deleted) {
      const key = `${clean.tx.type}:${clean.tx.creditMonth}`;
      if (credits.has(key)) return fail('יש זיכוי חודשי כפול בגיבוי');
      credits.add(key);
    }
    if (!clean.tx.deleted) {
      running += clean.tx.type === 'withdrawal' ? -clean.tx.amountAgorot : clean.tx.amountAgorot;
      if (running < 0) return fail('ההיסטוריה בגיבוי מורידה את הקופה מתחת לאפס');
    }
    transactions.push(clean.tx);
  }
  return {
    ok: true,
    child: {
      id,
      name: name.name,
      color: String(raw.color).toLowerCase(),
      avatar,
      goal: { name: goalName.name, amountAgorot: goal.amountAgorot, icon },
      monthlyDepositAgorot: raw.monthlyDepositAgorot,
      annualRateHundredths: raw.annualRateHundredths,
      settledThrough,
      updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : '',
      settledUpdatedAt: typeof raw.settledUpdatedAt === 'string' ? raw.settledUpdatedAt : '',
      transactions,
    },
  };
}

function migrateLegacyNames(state) {
  return { state, changed: false };
}

function sanitizeState(input) {
  if (!input || typeof input !== 'object') return fail('הקובץ לא נראה כמו גיבוי של החסכון שלי');
  if (input.version !== 1) return fail('הקובץ לא נראה כמו גיבוי של החסכון שלי');
  if (input.app != null && input.app !== 'my-savings') return fail('הקובץ לא נראה כמו גיבוי של החסכון שלי');
  let pin = input.pin;
  if (pin == null || pin === '') pin = null;
  else {
    const text = String(pin).trim();
    if (/^\d{4}$/.test(text)) pin = text;
    else if (/^[0-9a-f]{64}$/i.test(text)) pin = text.toLowerCase();
    else return fail('הקוד בגיבוי לא תקין');
  }
  if (!Array.isArray(input.children) || input.children.length !== 4) {
    return fail('הגיבוי צריך להכיל ארבעה ילדים');
  }
  const children = [];
  const seen = new Set();
  for (const raw of input.children) {
    const child = sanitizeChild(raw);
    if (!child.ok) return child;
    if (seen.has(child.child.id)) return fail('יש פרופיל כפול בגיבוי');
    seen.add(child.child.id);
    children.push(child.child);
  }
  if (seen.size !== 4) return fail('חסר פרופיל בגיבוי');
  return {
    ok: true,
    state: {
      version: 1,
      app: 'my-savings',
      pin,
      pinUpdatedAt: typeof input.pinUpdatedAt === 'string' ? input.pinUpdatedAt : '',
      children,
    },
  };
}

function isNewerStamp(candidate, current) {
  if (!candidate) return false;
  if (!current) return true;
  return candidate > current;
}

function laterMonth(a, b) {
  if (!a) return b || null;
  if (!b) return a;
  return compareMonths(a, b) >= 0 ? a : b;
}

function mergeChildRecord(local, remote) {
  if (!local) return remote;
  if (!remote) {
    return { ...local, transactions: normalizeTransactionList(local.id, local.transactions) };
  }
  const base = isNewerStamp(remote.updatedAt, local.updatedAt) ? remote : local;
  const other = base === remote ? local : remote;
  const settledThrough = laterMonth(local && local.settledThrough, remote && remote.settledThrough);
  const settledUpdatedAt = [local && local.settledUpdatedAt, remote && remote.settledUpdatedAt]
    .filter(Boolean)
    .sort()
    .pop() || '';
  const merged = {
    ...other,
    ...base,
    id: (local || remote).id,
    settledThrough,
    settledUpdatedAt,
    transactions: normalizeTransactionList(
      (local || remote).id,
      [...((local && local.transactions) || []), ...((remote && remote.transactions) || [])],
    ),
  };
  // A factory label must not hide a real name already stored for this child.
  if (
    isDefaultChildName(merged.id, merged.name)
    && remote.name
    && remote.name !== merged.name
  ) {
    merged.name = remote.name;
    if (remote.updatedAt && isNewerStamp(remote.updatedAt, merged.updatedAt)) {
      merged.updatedAt = remote.updatedAt;
    }
  }
  return merged;
}

function mergeCloud(local, remote) {
  const remoteNewerPin = isNewerStamp(remote.pinUpdatedAt, local.pinUpdatedAt);
  return {
    ...local,
    pin: remoteNewerPin && remote.pin ? remote.pin : local.pin,
    pinUpdatedAt: remoteNewerPin ? (remote.pinUpdatedAt || '') : (local.pinUpdatedAt || ''),
    children: CHILD_IDS.map((id) => mergeChildRecord(
      local.children.find((child) => child.id === id),
      (remote.children || []).find((child) => child.id === id),
    )),
  };
}

  return { CREDIT_DAY, MAX_CATCH_UP_MONTHS, CHILD_IDS, defaultChildName, isDefaultChildName, defaultState, formatMonth, eligibleMonth, nextMonth, previousMonth, compareMonths, creditDate, todayISO, formatDate, formatHebrewMonth, formatAgorot, formatAgorotInput, formatRate, parseMoney, parseRate, balanceAgorot, remainingAgorot, progressPercent, interestAgorot, projectBalance, forecastFrom, forecastChild, nextCreditDateISO, validateName, validatePin, validateDate, validateNote, createId, applyManualTransaction, catchUpChild, settleChild, updateAllowance, settleState, migrateLegacyNames, sanitizeState, hashPin, pinMatches, autoCreditId, normalizeTransactionList, mergeCloud };
});

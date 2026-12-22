(function (root, factory) {
  var logic = root.SavingsLogic;
  if (!logic && typeof require === 'function') logic = require('./logic.js');
  var api = factory(logic);
  if (typeof module === 'object' && module.exports) module.exports = api;
  else root.SavingsTests = api;
})(typeof globalThis !== 'undefined' ? globalThis : this, function (logic) {
  var applyManualTransaction = logic.applyManualTransaction;
  var balanceAgorot = logic.balanceAgorot;
  var defaultState = logic.defaultState;
  var interestAgorot = logic.interestAgorot;
  var parseMoney = logic.parseMoney;
  var progressPercent = logic.progressPercent;
  var projectBalance = logic.projectBalance;
  var forecastFrom = logic.forecastFrom;
  var forecastChild = logic.forecastChild;
  var formatAgorot = logic.formatAgorot;
  var formatAgorotInput = logic.formatAgorotInput;
  var remainingAgorot = logic.remainingAgorot;
  var sanitizeState = logic.sanitizeState;
  var migrateLegacyNames = logic.migrateLegacyNames;
  var hashPin = logic.hashPin;
  var pinMatches = logic.pinMatches;
  var autoCreditId = logic.autoCreditId;
  var mergeCloud = logic.mergeCloud;
  var isDefaultChildName = logic.isDefaultChildName;
  var defaultChildName = logic.defaultChildName;
  var settleChild = logic.settleChild;
  var updateAllowance = logic.updateAllowance;
  var validateName = logic.validateName;
  var validatePin = logic.validatePin;
function assert(condition, message) {
  if (!condition) throw new Error(message || 'assertion failed');
}

function eq(actual, expected, message) {
  if (actual !== expected) {
    throw new Error(`${message || 'mismatch'}: expected ${expected}, got ${actual}`);
  }
}

function day(year, month, date) {
  return new Date(year, month - 1, date, 12, 0, 0);
}

function makeChild(overrides = {}) {
  const base = defaultState().children[0];
  return {
    ...base,
    transactions: [],
    monthlyDepositAgorot: 0,
    annualRateHundredths: 0,
    settledThrough: null,
    ...overrides,
  };
}

function seedDeposit(amountAgorot, date = '2025-11-15') {
  return {
    id: `seed-${date}-${amountAgorot}`,
    type: 'deposit',
    amountAgorot,
    date,
    note: '',
    creditMonth: null,
    createdAt: `${date}T00:00:00.000Z`,
  };
}

function runTests() {
  const tests = [];
  const test = (name, fn) => tests.push({ name, fn });

  test('תצוגה בשקלים שלמים, מעוגלת לשקל הקרוב', () => {
    eq(formatAgorot(0), '₪0');
    eq(formatAgorot(10000), '₪100');
    eq(formatAgorot(49), '₪0');
    eq(formatAgorot(50), '₪1');
    eq(formatAgorot(149), '₪1');
    eq(formatAgorot(150), '₪2');
    eq(formatAgorot(150050), '₪1,501');
    eq(formatAgorot(-150), '-₪2');
    eq(formatAgorotInput(150050), '1501');
    eq(formatAgorotInput(10000), '100');
    eq(parseMoney('20').agorot, 2000, 'הקלדה של שקל שלם נשמרת באגורות');
  });

  test('ארבעת הילדים הם ילד 1 עד ילד 4, והמזהים הפנימיים נשארים קבועים', () => {
    const kids = defaultState().children;
    eq(kids.map((child) => child.id).join(','), 'aviv,ziv,naomi,daniela');
    eq(kids.map((child) => child.name).join(','), 'ילד 1,ילד 2,ילד 3,ילד 4');
    eq(defaultChildName('aviv'), 'ילד 1');
    eq(defaultChildName('daniela'), 'ילד 4');
    assert(kids.every((child) => isDefaultChildName(child.id, child.name)));
    assert(!isDefaultChildName('aviv', 'שם מותאם'));
  });

  test('שמות שמורים נשארים כמו שהם, בלי לגעת במזהה או בהיסטוריה', () => {
    const state = defaultState();
    const original = state.children[2];
    original.name = 'שם שמור';
    original.transactions = [seedDeposit(2500, '2026-11-02')];
    const migrated = migrateLegacyNames(state);
    assert(!migrated.changed);
    eq(migrated.state.children[2].name, 'שם שמור');
    eq(migrated.state.children[2].id, original.id);
    eq(migrated.state.children[2].transactions.length, 1);
    eq(migrated.state.children[2].transactions[0].amountAgorot, 2500);
    eq(balanceAgorot(migrated.state.children[2].transactions), 2500);
    const again = migrateLegacyNames(migrated.state);
    assert(!again.changed);
    eq(again.state.children[2].name, 'שם שמור');
    const custom = defaultState();
    custom.children[0].name = 'שם מותאם';
    const kept = migrateLegacyNames(custom);
    assert(!kept.changed);
    eq(kept.state.children[0].name, 'שם מותאם');
  });

  test('הפקדה מגדילה יתרה ומשיכה מקטינה', () => {
    let child = makeChild();
    const deposited = applyManualTransaction(child, {
      type: 'deposit', amountRaw: '40', date: '2026-12-02', note: 'דמי כיס',
    });
    assert(deposited.ok, deposited.error);
    eq(balanceAgorot(deposited.child.transactions), 4000, 'אחרי הפקדה');
    const withdrawn = applyManualTransaction(deposited.child, {
      type: 'withdrawal', amountRaw: '15.50', date: '2026-12-02', note: '',
    });
    assert(withdrawn.ok, withdrawn.error);
    eq(balanceAgorot(withdrawn.child.transactions), 2450, 'אחרי משיכה');
  });

  test('משיכה מעל היתרה נחסמת ולא משנה את הקופה', () => {
    const child = makeChild({ transactions: [seedDeposit(1000, '2026-12-01')] });
    const before = child.transactions.length;
    const result = applyManualTransaction(child, {
      type: 'withdrawal', amountRaw: '10.01', date: '2026-12-02', note: '',
    });
    assert(!result.ok);
    eq(result.error, 'אי אפשר למשוך יותר ממה שיש בקופה');
    eq(child.transactions.length, before, 'המערך המקורי לא משתנה');
    eq(balanceAgorot(child.transactions), 1000);
  });

  test('אפשר למשוך בדיוק את כל היתרה', () => {
    const child = makeChild({ transactions: [seedDeposit(1000, '2026-12-01')] });
    const result = applyManualTransaction(child, {
      type: 'withdrawal', amountRaw: '10', date: '2026-12-02', note: '',
    });
    assert(result.ok);
    eq(balanceAgorot(result.child.transactions), 0);
  });

  test('סכום אפס, שלילי או ריק נדחה, ופסיק מתקבל כעשרוני', () => {
    assert(!parseMoney('0').ok);
    assert(!parseMoney('-5').ok);
    assert(!parseMoney('').ok);
    assert(!parseMoney('1.234').ok);
    assert(!parseMoney('אב').ok);
    eq(parseMoney('10,5').agorot, 1050);
    eq(parseMoney('10.50').agorot, 1050);
    eq(parseMoney('0', { allowZero: true }).agorot, 0);
  });

  test('שם ריק נדחה וקוד חייב 4 ספרות', () => {
    assert(!validateName('   ').ok);
    eq(validateName('  ילד 1 ').name, 'ילד 1');
    assert(!validatePin('123').ok);
    assert(!validatePin('12ab').ok);
    assert(!validatePin('12345').ok);
    eq(validatePin('1234').pin, '1234');
  });

  test('עיגול לאגורה הקרובה, וחצי עולה', () => {
    eq(interestAgorot(10000, 400), 33, '4% מ-₪100 לחודש');
    eq(interestAgorot(50, 1200), 1, 'חצי אגורה עולה ל-1');
    eq(interestAgorot(49, 1200), 0, 'פחות מחצי יורד ל-0');
    eq(interestAgorot(1, 1200), 0);
    eq(interestAgorot(0, 1200), 0);
    eq(interestAgorot(10000, 0), 0);
    eq(interestAgorot(-100, 1200), 0);
  });

  test('השלמת כמה חודשים שפספסו: ריבית ואז הפקדה, בלי כפילות, גם במעבר שנה', () => {
    const child = makeChild({
      monthlyDepositAgorot: 5000,
      annualRateHundredths: 1200,
      settledThrough: '2025-11',
      transactions: [seedDeposit(10000)],
    });
    const today = day(2026, 2, 10);
    const first = settleChild(child, today);
    const txs = first.added;
    eq(txs.length, 6, '3 ריבית + 3 הפקדות');
    eq(txs[0].type, 'interest');
    eq(txs[0].amountAgorot, 100);
    eq(txs[0].date, '2025-12-01');
    eq(txs[0].creditMonth, '2025-12');
    eq(txs[1].type, 'monthly');
    eq(txs[1].amountAgorot, 5000);
    eq(txs[1].date, '2025-12-01');
    eq(txs[2].type, 'interest');
    eq(txs[2].amountAgorot, 151);
    eq(txs[2].creditMonth, '2026-01');
    eq(txs[3].type, 'monthly');
    eq(txs[4].type, 'interest');
    eq(txs[4].amountAgorot, 203);
    eq(txs[4].date, '2026-02-01');
    eq(txs[5].type, 'monthly');
    eq(txs[5].creditMonth, '2026-02');
    eq(balanceAgorot(first.child.transactions), 25454);
    eq(first.child.settledThrough, '2026-02');

    const second = settleChild(first.child, today);
    eq(second.added.length, 0, 'פתיחה שנייה לא מזכה שוב');
    eq(second.child.transactions.length, first.child.transactions.length);
    eq(balanceAgorot(second.child.transactions), 25454);
  });

  test('ריבית אפס לא יוצרת תנועת ריבית', () => {
    const child = makeChild({
      monthlyDepositAgorot: 5000,
      annualRateHundredths: 0,
      settledThrough: '2025-11',
      transactions: [seedDeposit(10000)],
    });
    const result = settleChild(child, day(2026, 2, 10));
    eq(result.added.length, 3);
    assert(result.added.every((tx) => tx.type === 'monthly'));
    eq(balanceAgorot(result.child.transactions), 25000);
  });

  test('הפקדה חודשית אפס לא יוצרת הפקדה חודשית', () => {
    const child = makeChild({
      monthlyDepositAgorot: 0,
      annualRateHundredths: 1200,
      settledThrough: '2025-11',
      transactions: [seedDeposit(10000)],
    });
    const result = settleChild(child, day(2026, 2, 10));
    eq(result.added.length, 3);
    assert(result.added.every((tx) => tx.type === 'interest'));
    eq(result.added[0].amountAgorot, 100);
    eq(result.added[1].amountAgorot, 101);
    eq(result.added[2].amountAgorot, 102);
    eq(balanceAgorot(result.child.transactions), 10303);
  });

  test('ריבית שמתעגלת לאפס לא נשמרת כתנועה, והחודש נסגר', () => {
    const child = makeChild({
      monthlyDepositAgorot: 0,
      annualRateHundredths: 1200,
      settledThrough: '2026-11',
      transactions: [seedDeposit(1, '2026-11-02')],
    });
    const result = settleChild(child, day(2026, 12, 2));
    eq(result.added.length, 0);
    eq(result.child.settledThrough, '2026-12');
    eq(balanceAgorot(result.child.transactions), 1);
  });

  test('הפעלה ראשונה מזכה רק את החודש הנוכחי', () => {
    const child = makeChild({
      monthlyDepositAgorot: 5000,
      annualRateHundredths: 1200,
      transactions: [seedDeposit(10000, '2026-11-20')],
    });
    const today = day(2026, 12, 2);
    const first = settleChild(child, today);
    eq(first.added.length, 1);
    eq(first.added[0].type, 'monthly');
    eq(first.added[0].amountAgorot, 5000);
    eq(first.added[0].date, '2026-12-01');
    eq(first.child.settledThrough, '2026-12');
    assert(!first.added.some((tx) => tx.type === 'interest'));
    const second = settleChild(first.child, today);
    eq(second.added.length, 0);
  });

  test('הפקדה חודשית היא בדיוק הסכום, והריבית בשורה נפרדת על היתרה שלפניה', () => {
    const empty = makeChild({ monthlyDepositAgorot: 8000, annualRateHundredths: 1200 });
    const opened = settleChild(empty, day(2026, 6, 10));
    eq(opened.added.length, 1, 'ילד חדש בלי יתרה לא מקבל ריבית');
    eq(opened.added[0].type, 'monthly');
    eq(opened.added[0].amountAgorot, 8000);

    const seeded = makeChild({
      monthlyDepositAgorot: 8000,
      annualRateHundredths: 1200,
      transactions: [seedDeposit(10000, '2026-06-02')],
    });
    const first = settleChild(seeded, day(2026, 6, 10));
    eq(first.added.filter((tx) => tx.type === 'interest').length, 0, 'פתיחה ראשונה לא מריצה ריבית על כסף שלא היה בחודש');
    eq(first.added.filter((tx) => tx.type === 'monthly').length, 1);
    eq(first.added.find((tx) => tx.type === 'monthly').amountAgorot, 8000);

    const next = settleChild(first.child, day(2026, 7, 10));
    eq(next.added.length, 2);
    eq(next.added[0].type, 'interest');
    eq(next.added[1].type, 'monthly');
    eq(next.added[0].amountAgorot, interestAgorot(18000, 1200), 'ריבית על היתרה לפני ההפקדה');
    assert(next.added[0].amountAgorot !== interestAgorot(26000, 1200), 'לא על ההפקדה של אותו חודש');
    eq(next.added[1].amountAgorot, 8000, 'ההפקדה לא כוללת את הריבית');
    eq(next.added[0].creditMonth, '2026-07');
    eq(next.added[1].creditMonth, '2026-07');
  });

  test('תחזית תואמת לזיכוי חודש אחרי חודש', () => {
    const child = makeChild({
      monthlyDepositAgorot: 5000,
      annualRateHundredths: 1200,
      settledThrough: '2026-06',
      transactions: [seedDeposit(10000, '2026-06-15')],
    });
    const today = day(2026, 6, 20);
    const forecast = forecastChild(child, today);
    eq(forecast.nowAgorot, 10000);
    eq(forecast.yearEnd.rows.length, 6, 'יולי עד דצמבר');
    eq(forecast.inTwelveMonths.rows.length, 12);

    const throughDecember = settleChild(child, day(2026, 12, 20));
    eq(balanceAgorot(throughDecember.child.transactions), forecast.yearEnd.balanceAgorot);
    const yearDeposits = throughDecember.added.filter((tx) => tx.type === 'monthly').reduce((sum, tx) => sum + tx.amountAgorot, 0);
    const yearInterest = throughDecember.added.filter((tx) => tx.type === 'interest').reduce((sum, tx) => sum + tx.amountAgorot, 0);
    eq(yearDeposits, forecast.yearEnd.depositsAgorot);
    eq(yearInterest, forecast.yearEnd.interestAgorot);
    assert(throughDecember.added.filter((tx) => tx.type === 'monthly').every((tx) => tx.amountAgorot === 5000));

    const throughNextJune = settleChild(child, day(2027, 6, 20));
    eq(balanceAgorot(throughNextJune.child.transactions), forecast.inTwelveMonths.balanceAgorot);
    eq(forecast.inTwelveMonths.balanceAgorot, forecastFrom(10000, 5000, 1200, 12).balanceAgorot);
    const deposits = throughNextJune.added.filter((tx) => tx.type === 'monthly').reduce((sum, tx) => sum + tx.amountAgorot, 0);
    const interest = throughNextJune.added.filter((tx) => tx.type === 'interest').reduce((sum, tx) => sum + tx.amountAgorot, 0);
    eq(deposits, forecast.inTwelveMonths.depositsAgorot);
    eq(interest, forecast.inTwelveMonths.interestAgorot);
    eq(forecast.inTwelveMonths.rows[0].month, '2026-07');
    eq(forecast.inTwelveMonths.rows[0].interestAgorot, interestAgorot(10000, 1200));
    eq(forecast.inTwelveMonths.rows[0].depositAgorot, 5000);
  });

  test('מזהה זיכוי אוטומטי קבוע, ומיזוג לא מכפיל חודש', () => {
    const child = makeChild({
      monthlyDepositAgorot: 5000,
      annualRateHundredths: 0,
      transactions: [seedDeposit(1000, '2026-05-02')],
    });
    const opened = settleChild(child, day(2026, 5, 4));
    eq(opened.added[0].id, autoCreditId('aviv', '2026-05', 'monthly'));
    const otherDevice = {
      ...opened.child,
      transactions: [
        ...opened.child.transactions,
        {
          id: 'random-old',
          type: 'monthly',
          amountAgorot: 5000,
          date: '2026-05-01',
          note: '',
          creditMonth: '2026-05',
          deleted: false,
          createdAt: '2026-05-01T00:00:02.000Z',
        },
      ],
    };
    const localState = defaultState();
    localState.children[0] = opened.child;
    const merged = mergeCloud(localState, { children: [otherDevice], pin: null, pinUpdatedAt: '' });
    const monthly = merged.children[0].transactions.filter((tx) => tx.type === 'monthly' && !tx.deleted);
    eq(monthly.length, 1);
    eq(monthly[0].id, autoCreditId('aviv', '2026-05', 'monthly'));
    eq(monthly[0].amountAgorot, 5000);
    eq(balanceAgorot(merged.children[0].transactions), 1000 + 5000);
  });

  test('מיזוג ילדים לפי זמן עדכון, ומחיקה לא נספרת ביתרה', () => {
    const local = defaultState();
    local.pin = '1234';
    local.pinUpdatedAt = '2026-05-01T00:00:00.000Z';
    local.children[0].name = 'שם מקומי';
    local.children[0].updatedAt = '2026-06-01T00:00:00.000Z';
    local.children[0].transactions = [seedDeposit(4000, '2026-05-02')];
    const remoteChild = {
      ...local.children[0],
      name: 'שם מרוחק',
      updatedAt: '2026-07-01T00:00:00.000Z',
      transactions: [
        {
          id: 'gone',
          type: 'deposit',
          amountAgorot: 100,
          date: '2026-04-01',
          note: '',
          creditMonth: null,
          deleted: true,
          createdAt: '2026-04-01T00:00:00.000Z',
        },
      ],
    };
    const remote = {
      pin: hashPin('5678'),
      pinUpdatedAt: '2026-08-01T00:00:00.000Z',
      children: [remoteChild],
    };
    const merged = mergeCloud(local, remote);
    eq(merged.children[0].name, 'שם מרוחק');
    eq(merged.pin, hashPin('5678'));
    assert(pinMatches('5678', merged.pin));
    assert(!pinMatches('1234', merged.pin));
    eq(balanceAgorot(merged.children[0].transactions), 4000);
    eq(hashPin('1234'), hashPin('1234'));
    assert(hashPin('1234') !== hashPin('1235'));
  });

  test('שם ברירת מחדל מקומי לא מסתיר שם אמיתי שכבר שמור בענן', () => {
    const local = defaultState();
    local.children[0].updatedAt = '2026-08-01T00:00:00.000Z';
    local.children[0].goal = { ...local.children[0].goal, name: 'יעד חדש' };
    const remote = {
      pin: null,
      pinUpdatedAt: '',
      children: [{
        ...local.children[0],
        name: 'שם מהגיליון',
        updatedAt: '2026-07-01T00:00:00.000Z',
        goal: { ...local.children[0].goal, name: 'יעד ישן' },
      }],
    };
    const merged = mergeCloud(local, remote);
    eq(merged.children[0].name, 'שם מהגיליון');
    eq(merged.children[0].goal.name, 'יעד חדש');
    eq(merged.children[0].id, 'aviv');
  });

  test('חודשים שבהם הסכום היה אפס לא משולמים אחר כך', () => {
    const dormant = makeChild({ settledThrough: '2026-09' });
    const closed = settleChild(dormant, day(2026, 12, 2));
    eq(closed.added.length, 0);
    eq(closed.child.settledThrough, '2026-12');
    const turnedOn = updateAllowance(closed.child, 4000, 0, day(2026, 12, 2));
    eq(turnedOn.transactions.length, 0, 'אין תשלום רטרואקטיבי');
    eq(turnedOn.monthlyDepositAgorot, 4000);
    eq(turnedOn.settledThrough, '2026-12');
  });

  test('שינוי סכום סוגר קודם חודשים שכבר הגיעו לפי ההבטחה הישנה', () => {
    const child = makeChild({
      monthlyDepositAgorot: 1000,
      annualRateHundredths: 0,
      settledThrough: '2025-11',
    });
    const updated = updateAllowance(child, 9999, 0, day(2026, 2, 10));
    eq(updated.transactions.length, 3);
    assert(updated.transactions.every((tx) => tx.amountAgorot === 1000));
    eq(updated.monthlyDepositAgorot, 9999);
    eq(balanceAgorot(updated.transactions), 3000);
    const again = settleChild(updated, day(2026, 2, 10));
    eq(again.added.length, 0);
  });

  test('זיכוי שכבר קיים לא משוכפל אם הסמן מאחור', () => {
    const child = makeChild({
      monthlyDepositAgorot: 5000,
      annualRateHundredths: 0,
      settledThrough: '2026-10',
      transactions: [
        seedDeposit(2000, '2026-10-02'),
        {
          id: 'already',
          type: 'monthly',
          amountAgorot: 5000,
          date: '2026-11-01',
          note: '',
          creditMonth: '2026-11',
          createdAt: '2026-11-01T00:00:02.000Z',
        },
      ],
    });
    const result = settleChild(child, day(2026, 12, 2));
    const months = result.child.transactions.filter((tx) => tx.type === 'monthly').map((tx) => tx.creditMonth);
    eq(months.filter((month) => month === '2026-11').length, 1);
    assert(months.includes('2026-12'));
    eq(balanceAgorot(result.child.transactions), 2000 + 5000 + 5000);
  });

  test('התקדמות ליעד ואומדן ל-12 חודשים', () => {
    eq(progressPercent(2500, 10000), 25);
    eq(progressPercent(15000, 10000), 100);
    eq(progressPercent(0, 10000), 0);
    eq(remainingAgorot(2500, 10000), 7500);
    eq(remainingAgorot(15000, 10000), 0);
    eq(projectBalance(10000, 0, 1200, 12), 11267, '12% דריבית חודשית על ₪100');
  });

  test('גיבוי שומר הגדרות ודוחה היסטוריה מתחת לאפס', () => {
    const state = defaultState();
    state.pin = '2468';
    state.children[0].monthlyDepositAgorot = 2500;
    state.children[0].annualRateHundredths = 450;
    state.children[0].settledThrough = '2026-12';
    const clean = sanitizeState(JSON.parse(JSON.stringify(state)));
    assert(clean.ok, clean.error);
    eq(clean.state.pin, '2468');
    eq(clean.state.children[0].monthlyDepositAgorot, 2500);
    eq(clean.state.children[0].annualRateHundredths, 450);
    eq(clean.state.children[0].settledThrough, '2026-12');

    const broken = defaultState();
    broken.children[1].transactions = [{
      id: 'bad',
      type: 'withdrawal',
      amountAgorot: 100,
      date: '2026-12-02',
      note: '',
      creditMonth: null,
      createdAt: '2026-12-02T00:00:00.000Z',
    }];
    const rejected = sanitizeState(broken);
    assert(!rejected.ok);
    eq(rejected.error, 'ההיסטוריה בגיבוי מורידה את הקופה מתחת לאפס');
  });

  const results = [];
  for (const item of tests) {
    try {
      item.fn();
      results.push({ name: item.name, ok: true });
    } catch (error) {
      results.push({ name: item.name, ok: false, error: error.message });
    }
  }
  return results;
}

  return { runTests: runTests };
});

(function (root) {
  var applyManualTransaction = root.SavingsLogic.applyManualTransaction;
  var balanceAgorot = root.SavingsLogic.balanceAgorot;
  var formatAgorot = root.SavingsLogic.formatAgorot;
  var formatAgorotInput = root.SavingsLogic.formatAgorotInput;
  var formatDate = root.SavingsLogic.formatDate;
  var formatRate = root.SavingsLogic.formatRate;
  var nextCreditDateISO = root.SavingsLogic.nextCreditDateISO;
  var parseMoney = root.SavingsLogic.parseMoney;
  var parseRate = root.SavingsLogic.parseRate;
  var progressPercent = root.SavingsLogic.progressPercent;
  var forecastChild = root.SavingsLogic.forecastChild;
  var formatHebrewMonth = root.SavingsLogic.formatHebrewMonth;
  var remainingAgorot = root.SavingsLogic.remainingAgorot;
  var sanitizeState = root.SavingsLogic.sanitizeState;
  var settleState = root.SavingsLogic.settleState;
  var todayISO = root.SavingsLogic.todayISO;
  var updateAllowance = root.SavingsLogic.updateAllowance;
  var validateName = root.SavingsLogic.validateName;
  var validatePin = root.SavingsLogic.validatePin;
  var pinMatches = root.SavingsLogic.pinMatches;
  var loadState = root.SavingsStorage.loadState;
  var saveState = root.SavingsStorage.saveState;
const AVATARS = ['🦊', '🐻', '🦁', '🦄', '🐼', '🐸', '🐧', '🐱', '🐶', '🐨', '🐯', '🐰'];
const GOAL_ICONS = ['🚲', '🧱', '⚽', '📚', '🎮', '🎨', '🎸', '🎧', '🧸', '🎁', '⭐', '🚀'];
const COLORS = [
  { hex: '#c65312', label: 'כתום' },
  { hex: '#0c7f6b', label: 'ירוק' },
  { hex: '#2f6fbe', label: 'כחול' },
  { hex: '#d23b6e', label: 'ורוד' },
  { hex: '#c44b3a', label: 'אלמוג' },
  { hex: '#5c7a32', label: 'עלים' },
  { hex: '#6b4fb5', label: 'סגול' },
  { hex: '#0e7490', label: 'ים' },
];

const TYPE_LABEL = {
  deposit: 'הפקדה',
  withdrawal: 'משיכה',
  monthly: 'הפקדה חודשית',
  interest: 'ריבית חודשית',
};

let state;
let recovered = false;
let route = { name: 'home' };
let sheet = null;
let parentUnlocked = false;
let errors = {};
let promiseDraft = null;
let pinDraft = { current: '', next: '', confirm: '' };
let gateDraft = '';
let pendingCelebration = new Set();
let playedCelebration = new Set();
let pulseId = null;
let pulseTimer = 0;
const armedCelebrations = new Set();
let focusKey = '';

function start() {
  const loaded = loadState();
  state = loaded.state;
  recovered = loaded.recovered;
  for (const id of loaded.celebrations) pendingCelebration.add(id);
  if (loaded.changed) saveState(state);
  route = readRoute();
  history.replaceState({ route }, '', hrefFor(route));
  window.addEventListener('popstate', onPop);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') refreshSettle();
  });
  document.addEventListener('keydown', (event) => {
    if (event.key === 'Escape' && sheet) closeSheet();
  });
  render();
}

function readRoute() {
  const params = new URLSearchParams(location.search);
  if (params.get('view') === 'parent') return { name: 'parent' };
  const childId = params.get('child');
  if (childId && state.children.some((child) => child.id === childId)) {
    return { name: 'child', childId };
  }
  return { name: 'home' };
}

function hrefFor(next) {
  const url = new URL(location.href);
  url.search = '';
  url.hash = '';
  if (next.name === 'child') url.searchParams.set('child', next.childId);
  if (next.name === 'parent') url.searchParams.set('view', 'parent');
  return `${url.pathname}${url.search}`;
}

function navigate(next, { replace = false } = {}) {
  sheet = null;
  errors = {};
  if (next.name !== 'parent') {
    parentUnlocked = false;
    promiseDraft = null;
  }
  route = next;
  const href = hrefFor(next);
  if (replace) history.replaceState({ route: next }, '', href);
  else history.pushState({ route: next }, '', href);
  render();
}

function onPop(event) {
  if (sheet) {
    sheet = null;
    errors = {};
    history.pushState({ route }, '', hrefFor(route));
    render();
    return;
  }
  route = event.state?.route || readRoute();
  if (route.name !== 'parent') {
    parentUnlocked = false;
    promiseDraft = null;
  }
  render();
}

function backHome() {
  const before = location.href;
  history.back();
  window.setTimeout(() => {
    if (location.href === before && route.name !== 'home') navigate({ name: 'home' }, { replace: true });
  }, 0);
}

function refreshSettle() {
  const result = settleState(state, new Date());
  if (!result.changed) return;
  state = result.state;
  saveState(state);
  for (const id of result.celebrations) pendingCelebration.add(id);
  render();
}

function closeSheet() {
  sheet = null;
  errors = {};
  render();
}

function announce(text) {
  const status = document.getElementById('status');
  if (status) status.textContent = text;
}

function pulse(id) {
  pulseId = id;
  window.clearTimeout(pulseTimer);
  pulseTimer = window.setTimeout(() => {
    pulseId = null;
    render();
  }, 900);
}

function armCelebration(id) {
  if (!pendingCelebration.has(id) || playedCelebration.has(id) || armedCelebrations.has(id)) return;
  if (window.matchMedia('(prefers-reduced-motion: reduce)').matches) {
    pendingCelebration.delete(id);
    playedCelebration.add(id);
    return;
  }
  armedCelebrations.add(id);
  window.setTimeout(() => {
    pendingCelebration.delete(id);
    playedCelebration.add(id);
    armedCelebrations.delete(id);
    render();
  }, 2400);
}

function render() {
  if (route.name === 'child' && !state.children.some((child) => child.id === route.childId)) {
    route = { name: 'home' };
    history.replaceState({ route }, '', hrefFor(route));
  }
  const app = document.getElementById('app');
  document.body.classList.toggle('mode-parent', route.name === 'parent');
  document.body.classList.toggle('sheet-open', Boolean(sheet));
  let view;
  if (route.name === 'parent' && state.pin && !parentUnlocked) {
    view = renderGate();
    document.title = 'הורים · החסכון שלי';
  } else if (route.name === 'parent') {
    view = renderParent();
    document.title = 'הורים · החסכון שלי';
  } else if (route.name === 'child') {
    const child = state.children.find((item) => item.id === route.childId);
    view = renderChild(child);
    document.title = `${child.name} · החסכון שלי`;
  } else {
    view = renderHome();
    document.title = 'החסכון שלי';
  }
  app.replaceChildren(view);
  if (sheet) app.append(renderSheet());
  const key = `${route.name}:${route.childId || ''}:${sheet?.name || ''}:${sheet?.type || ''}:${Object.keys(errors).join(',')}`;
  if (key !== focusKey) {
    focusKey = key;
    window.scrollTo(0, 0);
    const target = document.querySelector('[data-autofocus]');
    if (target) target.focus();
  }
}

function renderHome() {
  return el('main', { class: 'wrap' },
    el('header', { class: 'top' },
      el('div', { class: 'brand' },
        piggy(),
        el('div', {},
          el('h1', { class: 'title', text: 'החסכון שלי' }),
          el('p', { class: 'sub', text: 'בחרו את השם שלכם' }),
          syncPill(),
        ),
      ),
      el('button', {
        type: 'button',
        class: 'quiet',
        on: { click: () => navigate({ name: 'parent' }) },
      }, lockIcon(), 'להורים'),
    ),
    recovered
      ? el('p', { class: 'banner', text: 'הנתונים במכשיר היו פגומים, אז התחלנו מחדש. אם יש קובץ גיבוי, ההורים יכולים לייבא אותו.' })
      : null,
    el('div', { class: 'kids' }, state.children.map(kidCard)),
    el('p', { class: 'footnote', text: 'הכל נשמר בטלפון הזה, גם בלי אינטרנט.' }),
  );
}

function kidCard(child) {
  const balance = balanceAgorot(child.transactions);
  const percent = progressPercent(balance, child.goal.amountAgorot);
  const button = el('button', {
    type: 'button',
    class: 'kid',
    on: { click: () => navigate({ name: 'child', childId: child.id }) },
  },
    el('span', { class: 'avatar', attrs: { 'aria-hidden': 'true' }, text: child.avatar }),
    el('span', { class: 'kid-name', text: child.name }),
    el('span', { class: 'kid-balance' }, money(formatAgorot(balance))),
    bar(child, percent, false),
    el('span', { class: 'kid-goal' },
      el('span', { attrs: { 'aria-hidden': 'true' }, text: `${child.goal.icon} ` }),
      child.goal.name,
    ),
  );
  paint(button, child.color);
  return button;
}

function renderChild(child) {
  const balance = balanceAgorot(child.transactions);
  const percent = progressPercent(balance, child.goal.amountAgorot);
  const reached = balance >= child.goal.amountAgorot && balance > 0;
  const burst = pendingCelebration.has(child.id);
  armCelebration(child.id);
  const screen = el('main', { class: `wrap screen${pulseId === child.id ? ' pop' : ''}` },
    el('header', { class: 'top' },
      el('button', { type: 'button', class: 'back', text: 'חזרה', on: { click: backHome } }),
      el('button', { type: 'button', class: 'back', text: 'עריכה', on: { click: () => openEdit(child) } }),
    ),
    el('div', { class: 'hero' },
      el('div', { class: 'avatar xl', attrs: { 'aria-hidden': 'true' }, text: child.avatar }),
      el('h1', { class: 'who', text: child.name }),
      el('p', { class: 'eyebrow', text: 'יש בקופה' }),
      syncPill(),
      el('p', { class: `balance${pulseId === child.id ? ' pop' : ''}` }, money(formatAgorot(balance))),
    ),
    reached ? el('div', { class: burst ? 'cheer burst' : 'cheer' },
      el('div', { class: 'stars', attrs: { 'aria-hidden': 'true' } },
        el('span', { text: '⭐' }), el('span', { text: '⭐' }), el('span', { text: '⭐' }),
      ),
      el('p', { text: balance > child.goal.amountAgorot ? 'עברתם את היעד. כל הכבוד!' : 'היעד הושג. כל הכבוד!' }),
    ) : null,
    el('section', { class: 'goal' },
      el('h2', { class: 'goal-title' },
        el('span', { attrs: { 'aria-hidden': 'true' }, text: child.goal.icon }),
        ' ',
        child.goal.name,
      ),
      bar(child, percent, true),
      dots(percent),
      el('p', { class: 'goal-copy' }, ...goalCopy(child, balance)),
    ),
    forecastCard(child),
    el('div', { class: 'actions' },
      el('button', {
        type: 'button',
        class: 'btn btn-child',
        text: 'הפקדה',
        on: { click: () => openTx(child, 'deposit') },
      }),
      el('button', {
        type: 'button',
        class: 'btn btn-ghost',
        text: 'משיכה',
        on: { click: () => openTx(child, 'withdrawal') },
      }),
    ),
    el('section', { class: 'stack' },
      el('h2', { class: 'section-title', text: 'התנועות' }),
      historyList(child),
    ),
  );
  paint(screen, child.color);
  return screen;
}

function goalCopy(child, balance) {
  if (balance > child.goal.amountAgorot) return ['עברתם את היעד. אפשר להמשיך לחסוך.'];
  if (balance === child.goal.amountAgorot) return ['בדיוק על היעד.'];
  if (balance <= 0) {
    return ['היעד ', money(formatAgorot(child.goal.amountAgorot)), '. מתחילים מהפקדה.'];
  }
  return ['חסרים עוד ', money(formatAgorot(remainingAgorot(balance, child.goal.amountAgorot)))];
}

function forecastCard(child) {
  const forecast = forecastChild(child, new Date());
  const idle = child.monthlyDepositAgorot <= 0 && child.annualRateHundredths <= 0;
  return el('section', { class: 'promise forecast' },
    el('h2', { class: 'section-title', text: 'תחזית' }),
    el('p', { class: 'promise-line' }, 'יש עכשיו ', money(formatAgorot(forecast.nowAgorot))),
    idle
      ? el('p', { class: 'fine', text: 'בלי הפקדה חודשית ובלי תשואה, הסכום נשאר כמו שהוא.' })
      : el('p', { class: 'fine', text: 'קודם ריבית חודשית על מה שכבר בקופה, ואז ההפקדה החודשית. זה עדיין לא בקופה.' }),
    forecastBlock('עד סוף השנה', forecast.yearEnd),
    forecastBlock('בעוד 12 חודשים', forecast.inTwelveMonths),
    forecast.inTwelveMonths.rows.length
      ? el('ol', { class: 'forecast-list' }, forecast.inTwelveMonths.rows.map((row) => forecastRow(row, forecast.inTwelveMonths.balanceAgorot)))
      : null,
  );
}

function forecastBlock(title, part) {
  return el('div', { class: 'forecast-block' },
    el('h3', { class: 'forecast-title', text: title }),
    el('p', { class: 'promise-future' }, 'יהיו ', money(formatAgorot(part.balanceAgorot))),
    el('p', { class: 'fine' }, 'מהפקדות ', money(formatAgorot(part.depositsAgorot)), ' · מריבית ', money(formatAgorot(part.interestAgorot))),
  );
}

function forecastRow(row, maxBalance) {
  const width = maxBalance > 0 ? Math.max(4, Math.round((row.balanceAgorot * 100) / maxBalance)) : 0;
  const bar = el('span', { class: 'mini-bar', attrs: { 'aria-hidden': 'true' } });
  const fill = el('span');
  fill.style.width = `${width}%`;
  bar.append(fill);
  return el('li', { class: 'mini' },
    el('span', { class: 'mini-month', text: formatHebrewMonth(row.month).split(' ')[0] }),
    bar,
    money(formatAgorot(row.balanceAgorot)),
  );
}

function historyList(child) {
  const items = child.transactions.filter((tx) => !tx.deleted).sort((a, b) => {
    if (a.date !== b.date) return a.date < b.date ? 1 : -1;
    const autoA = a.type === 'interest' || a.type === 'monthly';
    const autoB = b.type === 'interest' || b.type === 'monthly';
    if (autoA && autoB && a.type !== b.type) return a.type === 'interest' ? -1 : 1;
    if (a.createdAt !== b.createdAt) return a.createdAt < b.createdAt ? 1 : -1;
    return 0;
  });
  if (!items.length) {
    return el('div', { class: 'empty' },
      piggy(),
      el('p', { text: 'עוד אין תנועות. ההפקדה הראשונה מתחילה את החסכון.' }),
    );
  }
  return el('ol', { class: 'history' }, items.map((tx) => el('li', { class: 'tx' },
    el('span', { class: 'tx-label', text: TYPE_LABEL[tx.type] || tx.type }),
    el('span', { class: 'tx-date', attrs: { dir: 'ltr' }, text: formatDate(tx.date) }),
    tx.note ? el('span', { class: 'tx-note', text: tx.note }) : null,
    money(tx.type === 'withdrawal' ? `-${formatAgorot(tx.amountAgorot)}` : `+${formatAgorot(tx.amountAgorot)}`, amountClass(tx.type)),
  )));
}

function amountClass(type) {
  if (type === 'withdrawal') return 'minus';
  if (type === 'interest') return 'interest';
  return 'plus';
}

function renderGate() {
  return el('main', { class: 'wrap parent' },
    el('header', { class: 'top' },
      el('button', { type: 'button', class: 'back', text: 'חזרה', on: { click: backHome } }),
    ),
    el('div', { class: 'lock-hero' }, lockIcon()),
    el('h1', { class: 'title', text: 'אזור ההורים' }),
    el('p', { class: 'sub', text: 'צריך את הקוד בן 4 הספרות.' }),
    el('form', { class: 'stack', on: { submit: submitGate } },
      labeledInput({
        id: 'gate-pin',
        label: 'קוד',
        value: gateDraft,
        error: errors.gate,
        autofocus: true,
        extra: { class: 'pin-input', inputmode: 'numeric', maxlength: '4', dir: 'ltr' },
        onInput: (value) => { gateDraft = value; },
      }),
      el('button', { type: 'submit', class: 'btn btn-parent', text: 'כניסה' }),
    ),
  );
}

function submitGate(event) {
  event.preventDefault();
  const pin = validatePin(gateDraft);
  if (!pin.ok || !pinMatches(pin.pin, state.pin)) {
    errors = { gate: pin.ok ? 'הקוד לא נכון' : pin.error };
    render();
    return;
  }
  parentUnlocked = true;
  gateDraft = '';
  errors = {};
  render();
}

function renderParent() {
  ensureDrafts();
  return el('main', { class: 'wrap parent' },
    el('header', { class: 'top' },
      el('button', { type: 'button', class: 'back', text: 'חזרה', on: { click: backHome } }),
      el('h1', { class: 'title', text: 'אזור ההורים' }),
    ),
    el('p', { class: 'sub', text: 'כאן קובעים קוד, הפקדה חודשית ותשואה. הילדים לא משנים את זה.' }),
    syncPill(),
    pinSection(),
    promiseSection(),
    syncSection(),
    backupSection(),
    el('section', { class: 'block' },
      el('h2', { class: 'section-title', text: 'התקנה' }),
      el('p', { class: 'fine', text: 'בתפריט הדפדפן: הוספה למסך הבית, או התקנת אפליקציה. אחר כך זה נפתח גם בלי אינטרנט.' }),
    ),
  );
}

function pinSection() {
  return el('section', { class: 'block' },
    el('h2', { class: 'section-title', text: 'קוד' }),
    el('p', {
      class: 'fine',
      text: state.pin
        ? 'הקוד נעול על משיכות ועל המסך הזה. אפשר להחליף אותו.'
        : 'עדיין אין קוד. בלי קוד אי אפשר לנעול משיכות. כדאי לקבוע קוד לפני שהטלפון אצל הילדים.',
    }),
    el('form', { class: 'stack', on: { submit: submitPin } },
      state.pin ? labeledInput({
        id: 'pin-current',
        label: 'קוד נוכחי',
        value: pinDraft.current,
        error: errors.current,
        autofocus: Boolean(errors.current),
        extra: { class: 'pin-input', inputmode: 'numeric', maxlength: '4', dir: 'ltr' },
        onInput: (value) => { pinDraft.current = value; },
      }) : null,
      labeledInput({
        id: 'pin-next',
        label: 'קוד חדש',
        value: pinDraft.next,
        error: errors.next,
        autofocus: !state.pin || Boolean(errors.next),
        extra: { class: 'pin-input', inputmode: 'numeric', maxlength: '4', dir: 'ltr' },
        onInput: (value) => { pinDraft.next = value; },
      }),
      labeledInput({
        id: 'pin-confirm',
        label: 'שוב אותו קוד',
        value: pinDraft.confirm,
        error: errors.confirm,
        extra: { class: 'pin-input', inputmode: 'numeric', maxlength: '4', dir: 'ltr' },
        onInput: (value) => { pinDraft.confirm = value; },
      }),
      el('button', { type: 'submit', class: 'btn btn-parent', text: state.pin ? 'להחליף קוד' : 'לקבוע קוד' }),
    ),
  );
}

function submitPin(event) {
  event.preventDefault();
  const nextErrors = {};
  if (state.pin && !pinMatches(pinDraft.current, state.pin)) nextErrors.current = 'הקוד הנוכחי לא נכון';
  const nextPin = validatePin(pinDraft.next);
  const confirm = validatePin(pinDraft.confirm);
  if (!nextPin.ok) nextErrors.next = nextPin.error;
  if (!confirm.ok) nextErrors.confirm = confirm.error;
  else if (nextPin.ok && nextPin.pin !== confirm.pin) nextErrors.confirm = 'הקודים לא זהים';
  if (Object.keys(nextErrors).length) {
    errors = nextErrors;
    render();
    return;
  }
  state = { ...state, pin: nextPin.pin, pinUpdatedAt: new Date().toISOString() };
  saveState(state);
  pinDraft = { current: '', next: '', confirm: '' };
  parentUnlocked = true;
  errors = {};
  announce('הקוד נשמר');
  render();
}

function promiseSection() {
  const today = new Date();
  return el('section', { class: 'block' },
    el('h2', { class: 'section-title', text: 'ההבטחה לכל ילד' }),
    el('div', { class: 'explain' },
      el('p', { text: 'בחודש הראשון נכנסת רק ההפקדה החודשית, בדיוק הסכום שקבעתם, בלי ריבית. מהחודש שאחריו נכנסת קודם ריבית חודשית: התשואה השנתית חלקי 12, על מה שכבר בקופה לפני ההפקדה, מעוגל לאגורה. אחר כך נכנסת שוב ההפקדה, בנפרד.' }),
      el('p', { text: 'אם לא פותחים את האפליקציה, החודשים שפספסו נכנסים בפתיחה הבאה, פעם אחת. בפעם הראשונה נכנס רק החודש הנוכחי. שינוי סכום או אחוז חל מהחודש הבא; חודש שכבר הגיע הזמן שלו נסגר לפי ההבטחה הקודמת.' }),
      el('p', { text: 'המספר "בעוד שנה" אצל הילד הוא חישוב של 12 חודשים קדימה מהיתרה של עכשיו. זה אומדן, לא כסף שכבר נכנס.' }),
    ),
    el('form', { class: 'stack', on: { submit: submitPromises } },
      state.children.map((child) => parentChild(child, today)),
      el('button', { type: 'submit', class: 'btn btn-parent', text: 'לשמור את ההבטחה' }),
    ),
  );
}

function parentChild(child, today) {
  const draft = promiseDraft[child.id];
  const nextDate = nextCreditDateISO(child, today);
  const card = el('fieldset', { class: 'parent-child' },
    el('legend', { class: 'parent-name' },
      el('span', { class: 'dot', attrs: { 'aria-hidden': 'true' } }),
      child.name,
    ),
    labeledInput({
      id: `monthly-${child.id}`,
      label: 'הפקדה חודשית (₪)',
      value: draft.monthly,
      error: errors[`monthly-${child.id}`],
      extra: { type: 'number', inputmode: 'numeric', step: '1', min: '0', dir: 'ltr' },
      onInput: (value) => { draft.monthly = value; },
    }),
    labeledInput({
      id: `rate-${child.id}`,
      label: 'תשואה שנתית (%)',
      value: draft.rate,
      error: errors[`rate-${child.id}`],
      extra: { inputmode: 'decimal', dir: 'ltr' },
      onInput: (value) => { draft.rate = value; },
    }),
    nextDate
      ? el('p', { class: 'fine' }, 'הזיכוי הבא: ', el('span', { class: 'money', attrs: { dir: 'ltr' }, text: formatDate(nextDate) }))
      : el('p', { class: 'fine', text: 'אין זיכוי אוטומטי עד ששומרים סכום או תשואה.' }),
  );
  const dot = card.querySelector('.dot');
  if (dot && /^#[0-9a-f]{6}$/i.test(child.color)) dot.style.background = child.color;
  return card;
}

function submitPromises(event) {
  event.preventDefault();
  const parsed = {};
  const nextErrors = {};
  for (const child of state.children) {
    const draft = promiseDraft[child.id];
    const monthly = parseMoney(draft.monthly, { allowZero: true });
    const rate = parseRate(draft.rate);
    if (!monthly.ok) nextErrors[`monthly-${child.id}`] = monthly.error;
    if (!rate.ok) nextErrors[`rate-${child.id}`] = rate.error;
    if (monthly.ok && rate.ok) parsed[child.id] = { monthly: monthly.agorot, rate: rate.hundredths };
  }
  if (Object.keys(nextErrors).length) {
    errors = nextErrors;
    render();
    return;
  }
  const today = new Date();
  const children = state.children.map((child) => {
    const before = balanceAgorot(child.transactions);
    const next = updateAllowance(child, parsed[child.id].monthly, parsed[child.id].rate, today);
    const after = balanceAgorot(next.transactions);
    if (before < child.goal.amountAgorot && after >= child.goal.amountAgorot) pendingCelebration.add(child.id);
    return next;
  });
  state = { ...state, children };
  saveState(state);
  promiseDraft = null;
  errors = {};
  announce('ההבטחה נשמרה');
  render();
}

function syncPill() {
  if (!root.SavingsSync || !root.SavingsSync.getConfig().url) return null;
  const status = root.SavingsSync.getStatus();
  const label = status === 'error' ? 'שגיאה' : status === 'pending' ? 'ממתין' : 'מסונכרן';
  return el('p', { class: `sync-pill ${status}`, text: label });
}

let syncDraft = null;
let syncMessage = '';

function ensureSyncDraft() {
  if (syncDraft) return;
  const config = root.SavingsSync ? root.SavingsSync.getConfig() : { url: '', key: '' };
  syncDraft = { url: config.url || '', key: config.key || '' };
}

function syncSection() {
  ensureSyncDraft();
  return el('section', { class: 'block' },
    el('h2', { class: 'section-title', text: 'סנכרון לענן' }),
    el('p', { class: 'fine', text: 'שומר את הקופה בגיליון גוגל, כדי שכל המכשירים במשפחה יראו אותו דבר. בלי זה הכל נשאר רק בטלפון, גם בלי אינטרנט.' }),
    el('form', { class: 'stack', on: { submit: saveSyncConfig } },
      labeledInput({
        id: 'sync-url',
        label: 'כתובת הגיליון',
        value: syncDraft.url,
        error: errors.syncUrl,
        extra: { dir: 'ltr' },
        onInput: (value) => { syncDraft.url = value; },
      }),
      labeledInput({
        id: 'sync-key',
        label: 'מפתח משפחתי',
        value: syncDraft.key,
        error: errors.syncKey,
        extra: { dir: 'ltr' },
        onInput: (value) => { syncDraft.key = value; },
      }),
      el('button', { type: 'submit', class: 'btn btn-parent', text: 'לשמור' }),
    ),
    el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'btn btn-ghost', text: 'בדיקת חיבור', on: { click: testSync } }),
      el('button', { type: 'button', class: 'btn btn-parent', text: 'סנכרון עכשיו', on: { click: () => root.SavingsSync.syncNow() } }),
    ),
    syncMessage ? el('p', { class: 'fine', text: syncMessage }) : null,
  );
}

function saveSyncConfig(event) {
  event.preventDefault();
  const url = syncDraft.url.trim();
  const key = syncDraft.key.trim();
  const nextErrors = {};
  if (!url.startsWith('https://')) nextErrors.syncUrl = 'צריך כתובת שמתחילה ב-https://';
  if (!key) nextErrors.syncKey = 'צריך את המפתח המשפחתי';
  if (Object.keys(nextErrors).length) {
    errors = nextErrors;
    render();
    return;
  }
  errors = {};
  root.SavingsSync.saveConfig({ url, key });
  syncMessage = 'נשמר במכשיר הזה.';
  announce('הגדרות הסנכרון נשמרו');
  render();
}

function testSync() {
  syncMessage = 'בודקים חיבור…';
  render();
  root.SavingsSync.testConnection().then(() => {
    syncMessage = 'החיבור עובד.';
    render();
  }).catch(() => {
    syncMessage = 'לא הצלחנו להתחבר. בדקו את הכתובת ואת המפתח.';
    render();
  });
}

function backupSection() {
  const input = el('input', {
    type: 'file',
    class: 'file',
    attrs: { accept: 'application/json,.json' },
    on: { change: onImportFile },
  });
  return el('section', { class: 'block' },
    el('h2', { class: 'section-title', text: 'גיבוי' }),
    el('p', { class: 'fine', text: 'הקובץ כולל ילדים, קופות, יעדים, הפקדה חודשית, תשואה וקוד. כדאי לשמור אותו במקום פרטי. ייבוא מחליף את כל מה שבטלפון.' }),
    errors.import ? el('p', { class: 'field-error', text: errors.import }) : null,
    el('div', { class: 'actions' },
      el('button', { type: 'button', class: 'btn btn-parent', text: 'ייצוא לקובץ', on: { click: exportBackup } }),
      el('button', { type: 'button', class: 'btn btn-ghost', text: 'ייבוא מקובץ', on: { click: () => input.click() } }),
    ),
    input,
  );
}

function exportBackup() {
  const blob = new Blob([JSON.stringify(state, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = el('a', { href: url, download: `savings-backup-${todayISO(new Date())}.json` });
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
  announce('קובץ הגיבוי ירד');
}

async function onImportFile(event) {
  const file = event.target.files?.[0];
  event.target.value = '';
  if (!file) return;
  let text;
  try {
    text = await file.text();
  } catch {
    errors = { import: 'לא הצלחנו לקרוא את הקובץ' };
    render();
    return;
  }
  let json;
  try {
    json = JSON.parse(text);
  } catch {
    errors = { import: 'הקובץ אינו JSON תקין' };
    render();
    return;
  }
  const clean = sanitizeState(json);
  if (!clean.ok) {
    errors = { import: clean.error };
    render();
    return;
  }
  errors = {};
  sheet = { name: 'import', nextState: clean.state, pin: '' };
  render();
}

function confirmImport(event) {
  event.preventDefault();
  if (state.pin) {
    const pin = validatePin(sheet.pin);
    if (!pin.ok || !pinMatches(pin.pin, state.pin)) {
      errors = { importPin: pin.ok ? 'הקוד לא נכון' : pin.error };
      render();
      return;
    }
  }
  applyImported(sheet.nextState);
}

function applyImported(nextState) {
  const settled = settleState(nextState, new Date());
  state = settled.state;
  saveState(state);
  pendingCelebration = new Set(settled.celebrations);
  playedCelebration = new Set();
  sheet = null;
  parentUnlocked = false;
  promiseDraft = null;
  errors = {};
  announce('הגיבוי שוחזר');
  navigate({ name: 'home' });
}

function openTx(child, type) {
  errors = {};
  sheet = {
    name: 'tx',
    childId: child.id,
    type,
    draft: { amount: '', date: todayISO(new Date()), note: '', pin: '' },
  };
  render();
}

function openEdit(child) {
  errors = {};
  sheet = {
    name: 'edit',
    childId: child.id,
    draft: {
      name: child.name,
      avatar: child.avatar,
      color: child.color,
      goalName: child.goal.name,
      icon: child.goal.icon,
      goalAmount: formatAgorotInput(child.goal.amountAgorot),
    },
  };
  render();
}

function renderSheet() {
  const dialog = el('div', {
    class: 'sheet',
    attrs: { role: 'dialog', 'aria-modal': 'true', 'aria-labelledby': 'sheet-title' },
  }, sheetBody());
  if (sheet.childId) {
    const child = state.children.find((item) => item.id === sheet.childId);
    if (child) paint(dialog, child.color);
  }
  const backdrop = el('div', {
    class: 'backdrop',
    on: { click: (event) => { if (event.target === event.currentTarget) closeSheet(); } },
  }, dialog);
  return backdrop;
}

function sheetBody() {
  if (sheet.name === 'import') return importSheet();
  if (sheet.name === 'edit') return editSheet();
  return txSheet();
}

function txSheet() {
  const child = state.children.find((item) => item.id === sheet.childId);
  const draft = sheet.draft;
  const title = sheet.type === 'deposit' ? 'הפקדה' : 'משיכה';
  if (sheet.type === 'withdrawal' && !state.pin) {
    return el('div', { class: 'stack' },
      el('h2', { id: 'sheet-title', text: 'משיכה' }),
      el('p', { text: 'משיכה נעולה. ההורים צריכים לקבוע קוד באזור ההורים.' }),
      el('button', {
        type: 'button',
        class: 'btn btn-parent',
        text: 'לאזור ההורים',
        on: { click: () => navigate({ name: 'parent' }) },
      }),
      el('button', { type: 'button', class: 'btn btn-ghost', text: 'ביטול', on: { click: closeSheet } }),
    );
  }
  return el('form', { class: 'stack', on: { submit: submitTx } },
    el('h2', { id: 'sheet-title', text: title }),
    el('p', { class: 'sub', text: sheet.type === 'deposit' ? 'כמה להוסיף לקופה?' : 'כמה להוציא? צריך קוד של ההורים.' }),
    labeledInput({
      id: 'tx-amount',
      label: 'סכום (₪)',
      value: draft.amount,
      error: errors.amount,
      autofocus: !errors.pin,
      extra: { type: 'number', inputmode: 'numeric', step: '1', min: '0', dir: 'ltr' },
      onInput: (value) => { draft.amount = value; },
    }),
    labeledInput({
      id: 'tx-date',
      label: 'תאריך',
      type: 'date',
      value: draft.date,
      error: errors.date,
      extra: { dir: 'ltr' },
      onInput: (value) => { draft.date = value; },
    }),
    labeledInput({
      id: 'tx-note',
      label: 'הערה (לא חובה)',
      value: draft.note,
      error: errors.note,
      extra: { maxlength: '80' },
      onInput: (value) => { draft.note = value; },
    }),
    sheet.type === 'withdrawal' ? labeledInput({
      id: 'tx-pin',
      label: 'קוד הורים',
      value: draft.pin,
      error: errors.pin,
      autofocus: Boolean(errors.pin),
      extra: { class: 'pin-input', inputmode: 'numeric', maxlength: '4', dir: 'ltr' },
      onInput: (value) => { draft.pin = value; },
    }) : null,
    el('button', {
      type: 'submit',
      class: sheet.type === 'deposit' ? 'btn btn-child' : 'btn btn-parent',
      text: sheet.type === 'deposit' ? 'להכניס לקופה' : 'למשוך',
    }),
    el('button', { type: 'button', class: 'btn btn-ghost', text: 'ביטול', on: { click: closeSheet } }),
  );
}

function submitTx(event) {
  event.preventDefault();
  const child = state.children.find((item) => item.id === sheet.childId);
  if (!child) return;
  if (sheet.type === 'withdrawal') {
    const pin = validatePin(sheet.draft.pin);
    if (!pin.ok || !pinMatches(pin.pin, state.pin)) {
      errors = { pin: pin.ok ? 'הקוד לא נכון' : pin.error };
      render();
      return;
    }
  }
  const before = balanceAgorot(child.transactions);
  const result = applyManualTransaction(child, {
    type: sheet.type,
    amountRaw: sheet.draft.amount,
    date: sheet.draft.date,
    note: sheet.draft.note,
  });
  if (!result.ok) {
    errors = { [result.field || 'amount']: result.error };
    render();
    return;
  }
  const after = balanceAgorot(result.child.transactions);
  if (before < child.goal.amountAgorot && after >= child.goal.amountAgorot) pendingCelebration.add(child.id);
  state = withChild(result.child);
  saveState(state);
  const deposited = sheet.type === 'deposit';
  sheet = null;
  errors = {};
  pulse(child.id);
  announce(deposited ? 'ההפקדה נשמרה בקופה' : 'המשיכה נשמרה');
  render();
}

function editSheet() {
  const draft = sheet.draft;
  const colors = colorChoices(draft.color);
  return el('form', { class: 'stack', on: { submit: submitEdit } },
    el('h2', { id: 'sheet-title', text: 'עריכה' }),
    el('p', { class: 'sub', text: 'שם, דמות ויעד. ההפקדה החודשית נשארת אצל ההורים.' }),
    labeledInput({
      id: 'edit-name',
      label: 'שם',
      value: draft.name,
      error: errors.name,
      autofocus: true,
      extra: { maxlength: '24' },
      onInput: (value) => { draft.name = value; },
    }),
    el('fieldset', { class: 'picks-wrap' },
      el('legend', { text: 'דמות' }),
      el('div', { class: 'picks' }, AVATARS.map((avatar) => el('button', {
        type: 'button',
        class: 'pick',
        text: avatar,
        attrs: { 'aria-label': 'דמות', 'aria-pressed': String(draft.avatar === avatar) },
        on: { click: () => { draft.avatar = avatar; render(); } },
      }))),
      errors.avatar ? el('p', { class: 'field-error', text: errors.avatar }) : null,
    ),
    el('fieldset', { class: 'picks-wrap' },
      el('legend', { text: 'צבע' }),
      el('div', { class: 'picks' }, colors.map((color) => {
        const button = el('button', {
          type: 'button',
          class: 'swatch',
          attrs: { 'aria-label': color.label, 'aria-pressed': String(draft.color.toLowerCase() === color.hex.toLowerCase()) },
          on: { click: () => { draft.color = color.hex; render(); } },
        });
        button.style.background = color.hex;
        return button;
      })),
      errors.color ? el('p', { class: 'field-error', text: errors.color }) : null,
    ),
    labeledInput({
      id: 'edit-goal',
      label: 'שם היעד',
      value: draft.goalName,
      error: errors.goalName,
      extra: { maxlength: '24' },
      onInput: (value) => { draft.goalName = value; },
    }),
    el('fieldset', { class: 'picks-wrap' },
      el('legend', { text: 'סמל ליעד' }),
      el('div', { class: 'picks' }, GOAL_ICONS.map((icon) => el('button', {
        type: 'button',
        class: 'pick',
        text: icon,
        attrs: { 'aria-label': 'סמל יעד', 'aria-pressed': String(draft.icon === icon) },
        on: { click: () => { draft.icon = icon; render(); } },
      }))),
    ),
    labeledInput({
      id: 'edit-amount',
      label: 'סכום היעד (₪)',
      value: draft.goalAmount,
      error: errors.goalAmount,
      extra: { type: 'number', inputmode: 'numeric', step: '1', min: '0', dir: 'ltr' },
      onInput: (value) => { draft.goalAmount = value; },
    }),
    el('button', { type: 'submit', class: 'btn btn-child', text: 'לשמור' }),
    el('button', { type: 'button', class: 'btn btn-ghost', text: 'ביטול', on: { click: closeSheet } }),
  );
}

function submitEdit(event) {
  event.preventDefault();
  const child = state.children.find((item) => item.id === sheet.childId);
  const name = validateName(sheet.draft.name);
  const goalName = validateName(sheet.draft.goalName, 'צריך שם ליעד');
  const goalAmount = parseMoney(sheet.draft.goalAmount, { zeroError: 'סכום היעד צריך להיות גדול מאפס' });
  const nextErrors = {};
  if (!name.ok) nextErrors.name = name.error;
  if (!goalName.ok) nextErrors.goalName = goalName.error;
  if (!goalAmount.ok) nextErrors.goalAmount = goalAmount.error;
  if (!AVATARS.includes(sheet.draft.avatar) && sheet.draft.avatar !== child.avatar) nextErrors.avatar = 'צריך לבחור דמות';
  const allowed = colorChoices(child.color).some((color) => color.hex.toLowerCase() === sheet.draft.color.toLowerCase());
  if (!allowed) nextErrors.color = 'צריך לבחור צבע';
  if (Object.keys(nextErrors).length) {
    errors = nextErrors;
    render();
    return;
  }
  const updated = {
    ...child,
    name: name.name,
    avatar: sheet.draft.avatar,
    color: sheet.draft.color.toLowerCase(),
    goal: { name: goalName.name, amountAgorot: goalAmount.agorot, icon: sheet.draft.icon },
    updatedAt: new Date().toISOString(),
  };
  state = withChild(updated);
  saveState(state);
  sheet = null;
  errors = {};
  announce('הפרופיל נשמר');
  render();
}

function importSheet() {
  return el('form', { class: 'stack', on: { submit: confirmImport } },
    el('h2', { id: 'sheet-title', text: 'לשחזר גיבוי?' }),
    el('p', { text: 'כל מה שבטלפון עכשיו יוחלף: יתרות, תנועות, יעדים, הבטחה חודשית וקוד.' }),
    state.pin ? labeledInput({
      id: 'import-pin',
      label: 'קוד הורים',
      value: sheet.pin,
      error: errors.importPin,
      autofocus: true,
      extra: { class: 'pin-input', inputmode: 'numeric', maxlength: '4', dir: 'ltr' },
      onInput: (value) => { sheet.pin = value; },
    }) : null,
    el('button', { type: 'submit', class: 'btn btn-parent', text: 'להחליף הכל' }),
    el('button', { type: 'button', class: 'btn btn-ghost', text: 'ביטול', on: { click: closeSheet } }),
  );
}

function ensureDrafts() {
  if (promiseDraft) return;
  promiseDraft = {};
  for (const child of state.children) {
    promiseDraft[child.id] = {
      monthly: formatAgorotInput(child.monthlyDepositAgorot),
      rate: formatRate(child.annualRateHundredths),
    };
  }
}

function colorChoices(current) {
  const hex = String(current || '').toLowerCase();
  if (COLORS.some((color) => color.hex === hex) || !/^#[0-9a-f]{6}$/.test(hex)) return COLORS;
  return [{ hex, label: 'הצבע הנוכחי' }, ...COLORS];
}

function withChild(nextChild) {
  return {
    ...state,
    children: state.children.map((child) => (child.id === nextChild.id ? nextChild : child)),
  };
}

function bar(child, percent, large) {
  const node = el('div', {
    class: large ? 'bar lg' : 'bar',
    attrs: {
      role: 'progressbar',
      'aria-valuemin': '0',
      'aria-valuemax': '100',
      'aria-valuenow': String(percent),
      'aria-label': `התקדמות ליעד ${child.goal.name}`,
    },
  });
  const fill = el('span', { class: 'fill' });
  fill.style.width = `${percent}%`;
  node.append(fill);
  return node;
}

function dots(percent) {
  const row = el('div', { class: 'dots', attrs: { 'aria-hidden': 'true' } });
  for (let i = 1; i <= 8; i += 1) {
    const on = percent >= Math.round((i / 8) * 100);
    row.append(el('span', { class: on ? 'dot on' : 'dot' }));
  }
  return row;
}

function labeledInput({ id, label, type = 'text', value, error, onInput, extra = {}, autofocus = false }) {
  const input = el('input', {
    id,
    type: extra.type || type,
    value,
    class: extra.class || '',
    on: { input: (event) => onInput(event.target.value) },
    attrs: {
      inputmode: extra.inputmode || null,
      step: extra.step || null,
      min: extra.min || null,
      maxlength: extra.maxlength || null,
      autocomplete: 'off',
      dir: extra.dir || null,
      'aria-invalid': error ? 'true' : null,
      'aria-describedby': error ? `${id}-error` : null,
      'data-autofocus': autofocus ? 'true' : null,
    },
  });
  return el('div', { class: 'field' },
    el('label', { attrs: { for: id }, text: label }),
    input,
    error ? el('p', { class: 'field-error', id: `${id}-error`, text: error }) : null,
  );
}

function money(text, extra = '') {
  return el('span', { class: extra ? `money ${extra}` : 'money', attrs: { dir: 'ltr' }, text });
}

function paint(node, color) {
  if (!/^#[0-9a-f]{6}$/i.test(color || '')) return;
  node.style.setProperty('--child', color);
  node.style.setProperty('--on-child', '#ffffff');
}

function el(tag, props, ...children) {
  const node = document.createElement(tag);
  const options = props || {};
  if (options.class) node.className = options.class;
  if (options.text != null) node.textContent = options.text;
  if (options.attrs) {
    for (const [key, value] of Object.entries(options.attrs)) {
      if (value != null && value !== false) node.setAttribute(key, String(value));
    }
  }
  if (options.on) {
    for (const [event, fn] of Object.entries(options.on)) node.addEventListener(event, fn);
  }
  for (const [key, value] of Object.entries(options)) {
    if (key === 'class' || key === 'text' || key === 'attrs' || key === 'on') continue;
    if (value == null || value === false) continue;
    node[key] = value;
  }
  for (const child of children.flat()) {
    if (child == null || child === false) continue;
    node.append(child instanceof Node ? child : document.createTextNode(String(child)));
  }
  return node;
}

function svg(markup) {
  const holder = document.createElement('div');
  holder.innerHTML = markup.trim();
  return holder.firstElementChild;
}

function piggy() {
  return svg(`<svg class="piggy" viewBox="0 0 72 56" aria-hidden="true">
    <ellipse cx="36" cy="34" rx="22" ry="16" fill="#f2b38a"/>
    <ellipse cx="18" cy="26" rx="7" ry="8" fill="#f2b38a"/>
    <ellipse cx="52" cy="34" rx="8" ry="6.5" fill="#f8d3b4"/>
    <circle cx="49.5" cy="33" r="1.3" fill="#6b3a2a"/>
    <circle cx="54.5" cy="33" r="1.3" fill="#6b3a2a"/>
    <circle cx="28" cy="30" r="2" fill="#6b3a2a"/>
    <path d="M30 38c2 2 6 2 8 0" fill="none" stroke="#6b3a2a" stroke-width="1.6" stroke-linecap="round"/>
    <rect x="32" y="16" width="12" height="4" rx="2" fill="#e39a6a"/>
  </svg>`);
}

function lockIcon() {
  return svg(`<svg class="lock" viewBox="0 0 24 24" width="28" height="28" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="5" y="11" width="14" height="10" rx="2"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>`);
}

  function getState() { return state; }
  function replaceState(next) {
    state = next;
    if (root.SavingsSync) root.SavingsSync.beginApply();
    saveState(state);
    if (root.SavingsSync) root.SavingsSync.endApply(state);
    render();
  }
  function onSyncChange() { render(); }
  root.SavingsApp = { start: start, getState: getState, replaceState: replaceState, onSyncChange: onSyncChange };
})(typeof globalThis !== 'undefined' ? globalThis : this);

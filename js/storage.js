(function (root) {
  var defaultState = root.SavingsLogic.defaultState;
  var sanitizeState = root.SavingsLogic.sanitizeState;
  var settleState = root.SavingsLogic.settleState;
  var migrateLegacyNames = root.SavingsLogic.migrateLegacyNames;
const KEY = 'my-savings-v1';

function loadState(today = new Date(), storage = globalThis.localStorage) {
  try {
    const raw = storage.getItem(KEY);
    if (raw == null) {
      const settled = settleState(defaultState(), today);
      return {
        state: settled.state,
        recovered: false,
        changed: settled.changed,
        celebrations: settled.celebrations,
      };
    }
    let parsed;
    try {
      parsed = JSON.parse(raw);
    } catch {
      return { state: defaultState(), recovered: true, changed: true, celebrations: [] };
    }
    const clean = sanitizeState(parsed);
    if (!clean.ok) {
      return { state: defaultState(), recovered: true, changed: true, celebrations: [] };
    }
    const migrated = migrateLegacyNames(clean.state);
    const settled = settleState(migrated.state, today);
    const changed = migrated.changed || settled.changed || JSON.stringify(settled.state) !== raw;
    return {
      state: settled.state,
      recovered: false,
      changed,
      celebrations: settled.celebrations,
    };
  } catch {
    return { state: defaultState(), recovered: true, changed: true, celebrations: [] };
  }
}

function saveState(state, storage = globalThis.localStorage) {
  storage.setItem(KEY, JSON.stringify(state));
  if (root.SavingsSync && root.SavingsSync.afterSave && !root.SavingsSync.isApplying()) {
    root.SavingsSync.afterSave(state);
  }
}

  root.SavingsStorage = { loadState: loadState, saveState: saveState };
})(typeof globalThis !== 'undefined' ? globalThis : this);

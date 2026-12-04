(function (root) {
  var KEY = 'my-savings-sync';
  var logic = root.SavingsLogic;
  var applying = false;
  var lastState = null;
  var app = null;
  var syncing = false;
  var again = false;
  var config = loadConfig();

  function emptyConfig() {
    return { url: '', key: '', queue: [], status: 'synced', lastError: '', lastSyncedAt: '' };
  }

  function loadConfig() {
    try {
      var parsed = JSON.parse(localStorage.getItem(KEY) || '');
      return parsed && typeof parsed === 'object' ? Object.assign(emptyConfig(), parsed) : emptyConfig();
    } catch (error) {
      return emptyConfig();
    }
  }

  function persist() {
    localStorage.setItem(KEY, JSON.stringify(config));
  }

  function notify() {
    if (app && app.onSyncChange) app.onSyncChange();
  }

  function childPayload(child) {
    return {
      id: child.id,
      name: child.name,
      animal: child.avatar,
      color: child.color,
      goal: JSON.stringify(child.goal),
      monthly: String(child.monthlyDepositAgorot),
      yield: String(child.annualRateHundredths),
      updatedAt: child.updatedAt || '',
    };
  }

  function txPayload(childId, tx) {
    return {
      id: tx.id,
      childId: childId,
      type: tx.type,
      amount: String(tx.amountAgorot),
      note: tx.note || '',
      date: tx.date,
      createdAt: tx.createdAt || '',
      deleted: tx.deleted ? 'true' : 'false',
    };
  }

  function pinHashOf(stored) {
    if (!stored) return '';
    return /^\d{4}$/.test(stored) ? logic.hashPin(stored) : stored;
  }

  function diffOps(prev, next) {
    var ops = [];
    var at = new Date().toISOString();
    (next.children || []).forEach(function (child) {
      var before = (prev.children || []).find(function (item) { return item.id === child.id; });
      var profileChanged = !before
        || before.name !== child.name
        || before.avatar !== child.avatar
        || before.color !== child.color
        || before.monthlyDepositAgorot !== child.monthlyDepositAgorot
        || before.annualRateHundredths !== child.annualRateHundredths
        || JSON.stringify(before.goal) !== JSON.stringify(child.goal);
      if (profileChanged) {
        ops.push({ kind: 'upsertChild', entityId: child.id, at: child.updatedAt || at, child: childPayload(child) });
      }
      var previousTx = {};
      ((before && before.transactions) || []).forEach(function (tx) { previousTx[tx.id] = JSON.stringify(tx); });
      (child.transactions || []).forEach(function (tx) {
        if (previousTx[tx.id] !== JSON.stringify(tx)) {
          ops.push({ kind: 'upsertTx', entityId: tx.id, at: tx.createdAt || at, tx: txPayload(child.id, tx) });
        }
      });
      if (!before || before.settledThrough !== child.settledThrough) {
        ops.push({
          kind: 'upsertMeta',
          entityId: 'settled:' + child.id,
          at: child.settledUpdatedAt || at,
          meta: { key: 'settled:' + child.id, value: child.settledThrough || '', updatedAt: child.settledUpdatedAt || at },
        });
      }
    });
    if ((prev.pin || '') !== (next.pin || '')) {
      ops.push({
        kind: 'upsertMeta',
        entityId: 'pinHash',
        at: next.pinUpdatedAt || at,
        meta: { key: 'pinHash', value: pinHashOf(next.pin), updatedAt: next.pinUpdatedAt || at },
      });
    }
    return ops;
  }

  function addOps(ops) {
    ops.forEach(function (op) {
      var entity = op.kind + ':' + op.entityId;
      config.queue = config.queue.filter(function (item) { return item.kind + ':' + item.entityId !== entity; });
      config.queue.push(op);
    });
    persist();
  }

  function snapshotOps(state) {
    return diffOps({ children: [], pin: '' }, state);
  }

  function post(payload) {
    return fetch(config.url, {
      method: 'POST',
      headers: { 'Content-Type': 'text/plain;charset=utf-8' },
      body: JSON.stringify(Object.assign({ key: config.key }, payload)),
      redirect: 'follow',
    }).then(function (response) {
      return response.text();
    }).then(function (text) {
      var data;
      try {
        data = JSON.parse(text);
      } catch (error) {
        throw new Error('bad-response');
      }
      if (!data || data.ok === false) throw new Error((data && data.error) || 'sync');
      return data;
    });
  }

  function remoteToState(data) {
    var settled = {};
    var pinHash = '';
    var pinUpdatedAt = '';
    (data.meta || []).forEach(function (row) {
      var key = String(row.key || '');
      if (key === 'pinHash') {
        pinHash = String(row.value || '');
        pinUpdatedAt = String(row.updatedAt || '');
      } else if (key.indexOf('settled:') === 0) {
        settled[key.slice('settled:'.length)] = {
          month: String(row.value || ''),
          updatedAt: String(row.updatedAt || ''),
        };
      }
    });
    var byChild = {};
    (data.transactions || []).forEach(function (row) {
      var childId = String(row.childId || '');
      var id = String(row.id || '');
      var type = String(row.type || '');
      if (id.slice(-9) === '-interest') type = 'interest';
      else if (id.slice(-8) === '-deposit') type = 'monthly';
      var month = (id.match(/(\d{4}-\d{2})/) || [])[1] || null;
      var tx = {
        id: id,
        type: type,
        amountAgorot: Math.round(Number(row.amount)),
        note: String(row.note || ''),
        date: String(row.date || '').slice(0, 10),
        createdAt: String(row.createdAt || ''),
        deleted: row.deleted === true || String(row.deleted) === 'true',
        creditMonth: (type === 'monthly' || type === 'interest') ? month : null,
      };
      if (!byChild[childId]) byChild[childId] = [];
      byChild[childId].push(tx);
    });
    var children = [];
    (data.children || []).forEach(function (row) {
      var goal;
      try {
        goal = JSON.parse(row.goal);
      } catch (error) {
        return;
      }
      var id = String(row.id || '');
      children.push({
        id: id,
        name: String(row.name || ''),
        avatar: String(row.animal || '⭐'),
        color: String(row.color || '#1f7a4a'),
        goal: goal,
        monthlyDepositAgorot: Math.round(Number(row.monthly || 0)),
        annualRateHundredths: Math.round(Number(row['yield'] || 0)),
        updatedAt: String(row.updatedAt || ''),
        settledThrough: settled[id] && settled[id].month ? settled[id].month : null,
        settledUpdatedAt: settled[id] ? settled[id].updatedAt : '',
        transactions: byChild[id] || [],
      });
    });
    return { pin: pinHash, pinUpdatedAt: pinUpdatedAt, children: children };
  }

  function syncNow() {
    if (!config.url || !config.key || !app) return Promise.resolve();
    if (syncing) {
      again = true;
      return Promise.resolve();
    }
    syncing = true;
    config.status = 'pending';
    notify();
    var ops = config.queue.slice();
    if (!ops.length) ops = snapshotOps(app.getState());
    return post({ action: 'push', ops: ops }).then(function () {
      config.queue = [];
      persist();
      return post({ action: 'pull' });
    }).then(function (remote) {
      var merged = logic.mergeCloud(app.getState(), remoteToState(remote));
      app.replaceState(merged);
      lastState = app.getState();
      config.status = 'synced';
      config.lastError = '';
      config.lastSyncedAt = new Date().toISOString();
      persist();
    }).catch(function (error) {
      config.status = 'error';
      config.lastError = error && error.message ? error.message : 'error';
      persist();
    }).then(function () {
      syncing = false;
      notify();
      if (again) {
        again = false;
        return syncNow();
      }
      return null;
    });
  }

  root.SavingsSync = {
    beginApply: function () { applying = true; },
    endApply: function (state) { applying = false; lastState = state; },
    isApplying: function () { return applying; },
    afterSave: function (state) {
      if (applying) return;
      if (!lastState) {
        lastState = state;
        return;
      }
      var ops = diffOps(lastState, state);
      lastState = state;
      if (!ops.length || !config.url || !config.key) return;
      addOps(ops);
      config.status = 'pending';
      persist();
      notify();
      syncNow();
    },
    getConfig: function () { return { url: config.url || '', key: config.key || '' }; },
    getStatus: function () {
      if (!config.url) return 'off';
      if (config.queue.length && config.status === 'error') return 'error';
      if (config.queue.length || syncing || config.status === 'pending') return 'pending';
      if (config.status === 'error') return 'error';
      return 'synced';
    },
    saveConfig: function (next) {
      config.url = String(next.url || '').trim();
      config.key = String(next.key || '').trim();
      persist();
      notify();
    },
    testConnection: function () {
      return post({ action: 'ping' });
    },
    syncNow: syncNow,
    start: function (appRef) {
      app = appRef;
      lastState = app.getState();
      if (config.url && config.key) syncNow();
    },
  };
})(typeof globalThis !== 'undefined' ? globalThis : this);

/**
 * Web app for החסכון שלי.
 * Deploy: Execute as me, Who has access: Anyone.
 * Script property FAMILY_KEY must be set. Every request sends that key.
 */
var CHILD_HEADERS = ['id', 'name', 'animal', 'color', 'goal', 'monthly', 'yield', 'updatedAt'];
var TX_HEADERS = ['id', 'childId', 'type', 'amount', 'note', 'date', 'createdAt', 'deleted'];
var META_HEADERS = ['key', 'value', 'updatedAt'];

function setup() {
  ensureSheets_();
}

function doGet(e) {
  return handle_(e && e.parameter ? e.parameter : {});
}

function doPost(e) {
  var payload = {};
  try {
    payload = JSON.parse(e.postData && e.postData.contents ? e.postData.contents : '{}');
  } catch (error) {
    return json_({ ok: false, error: 'bad-json', status: 400 });
  }
  return handle_(payload);
}

function handle_(payload) {
  if (!authorized_(payload.key)) return json_({ ok: false, error: 'forbidden', status: 403 });
  var action = String(payload.action || 'ping');
  if (action === 'ping') return json_({ ok: true, app: 'my-savings' });
  var lock = LockService.getScriptLock();
  try {
    lock.waitLock(20000);
    if (action === 'push') {
      applyOps_(payload.ops || []);
      return json_({ ok: true });
    }
    if (action === 'pull') return json_({ ok: true, children: readTable_('children'), transactions: readTable_('transactions'), meta: readTable_('meta') });
    return json_({ ok: false, error: 'unknown-action', status: 400 });
  } catch (error) {
    return json_({ ok: false, error: 'busy', status: 503 });
  } finally {
    lock.releaseLock();
  }
}

function authorized_(key) {
  var expected = PropertiesService.getScriptProperties().getProperty('FAMILY_KEY');
  if (!expected || key == null) return false;
  return String(key) === String(expected);
}

function applyOps_(ops) {
  ensureSheets_();
  ops.forEach(function (op) {
    if (!op || !op.kind) return;
    if (op.kind === 'upsertChild' && op.child) upsertChild_(op.child);
    if (op.kind === 'upsertTx' && op.tx) upsertTx_(op.tx);
    if (op.kind === 'upsertMeta' && op.meta) upsertMeta_(op.meta);
  });
}

function upsertChild_(child) {
  var sheet = sheet_('children');
  var row = CHILD_HEADERS.map(function (header) { return text_(child[header]); });
  writeRow_(sheet, String(child.id || ''), 0, row);
}

function upsertTx_(tx) {
  var sheet = sheet_('transactions');
  var values = sheet.getDataRange().getValues();
  var rowIndex = findTxRow_(values, tx);
  var row = TX_HEADERS.map(function (header) {
    if (header === 'deleted') return String(tx.deleted) === 'true' ? 'true' : 'false';
    return text_(tx[header]);
  });
  if (rowIndex >= 0) sheet.getRange(rowIndex + 1, 1, 1, row.length).setValues([row]);
  else sheet.appendRow(row);
}

function upsertMeta_(meta) {
  var sheet = sheet_('meta');
  var row = META_HEADERS.map(function (header) { return text_(meta[header]); });
  writeRow_(sheet, String(meta.key || ''), 0, row);
}

function findTxRow_(values, tx) {
  var id = String(tx.id || '');
  var month = (id.match(/(\d{4}-\d{2})/) || [])[1] || '';
  var r;
  for (r = 1; r < values.length; r += 1) {
    if (String(values[r][0]) === id) return r;
  }
  if (!month || (tx.type !== 'monthly' && tx.type !== 'interest')) return -1;
  for (r = 1; r < values.length; r += 1) {
    if (String(values[r][1]) === String(tx.childId) && String(values[r][2]) === String(tx.type) && asDate_(values[r][5]).indexOf(month) === 0) {
      return r;
    }
  }
  return -1;
}

function writeRow_(sheet, id, idColumn, row) {
  var values = sheet.getDataRange().getValues();
  for (var r = 1; r < values.length; r += 1) {
    if (String(values[r][idColumn]) === id) {
      sheet.getRange(r + 1, 1, 1, row.length).setValues([row]);
      return;
    }
  }
  sheet.appendRow(row);
}

function readTable_(name) {
  var sheet = sheet_(name);
  var values = sheet.getDataRange().getValues();
  if (values.length < 2) return [];
  var headers = values[0].map(function (header) { return String(header); });
  var rows = [];
  for (var r = 1; r < values.length; r += 1) {
    if (String(values[r][0] || '') === '') continue;
    var obj = {};
    headers.forEach(function (header, index) {
      obj[header] = cellText_(header, values[r][index]);
    });
    rows.push(obj);
  }
  return rows;
}

function cellText_(header, value) {
  if (header === 'date') return asDate_(value);
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), "yyyy-MM-dd'T'HH:mm:ss'Z'");
  }
  return value == null ? '' : String(value);
}

function asDate_(value) {
  if (Object.prototype.toString.call(value) === '[object Date]' && !isNaN(value.getTime())) {
    return Utilities.formatDate(value, Session.getScriptTimeZone(), 'yyyy-MM-dd');
  }
  return String(value || '').slice(0, 10);
}

function text_(value) {
  return value == null ? '' : String(value);
}

function ensureSheets_() {
  var book = SpreadsheetApp.getActiveSpreadsheet();
  ensureSheet_(book, 'children', CHILD_HEADERS);
  ensureSheet_(book, 'transactions', TX_HEADERS);
  ensureSheet_(book, 'meta', META_HEADERS);
}

function ensureSheet_(book, name, headers) {
  var sheet = book.getSheetByName(name);
  if (!sheet) sheet = book.insertSheet(name);
  if (String(sheet.getRange(1, 1).getValue() || '') === '') {
    sheet.getRange(1, 1, 1, headers.length).setValues([headers]);
  }
  sheet.getRange(1, 1, Math.max(sheet.getMaxRows(), 2), headers.length).setNumberFormat('@');
  return sheet;
}

function sheet_(name) {
  ensureSheets_();
  return SpreadsheetApp.getActiveSpreadsheet().getSheetByName(name);
}

function json_(payload) {
  return ContentService.createTextOutput(JSON.stringify(payload)).setMimeType(ContentService.MimeType.JSON);
}

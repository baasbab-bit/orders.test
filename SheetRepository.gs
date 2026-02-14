/** SheetRepository.gs **/


function repo_getSpreadsheet_() {
  var ssId = getScriptProp_("SPREADSHEET_ID", "");
  if (!ssId) throw new Error("Missing Script Property: SPREADSHEET_ID");
  return SpreadsheetApp.openById(ssId);
}


function repo_getSheet_(nameKey, fallbackName) {
  var sheetName = getScriptProp_(nameKey, fallbackName);
  var ss = repo_getSpreadsheet_();
  var sh = ss.getSheetByName(sheetName);
  if (!sh) throw new Error("Sheet not found: " + sheetName);
  return sh;
}


function repo_readAllOrders_() {
  var sh = repo_getSheet_("ORDERS_SHEET_NAME", "Orders");
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return []; // only header or empty


  var headers = values[0].map(String);
  var rows = [];


  for (var r = 1; r < values.length; r++) {
    var row = values[r];
    var obj = { __rowNumber: r + 1 };


    var isAllEmpty = true;
    for (var c = 0; c < headers.length; c++) {
      var key = headers[c];
      if (!key) continue;
      var val = row[c];


      if (val !== "" && val !== null && val !== undefined) isAllEmpty = false;
      obj[key] = val;
    }
    if (isAllEmpty) continue;


    rows.push(obj);
  }
  return rows;
}


function repo_getOrdersByStatus_(statusList) {
  var all = repo_readAllOrders_();
  var wanted = {};
  statusList.forEach(function (s) { wanted[String(s)] = true; });


  return all.filter(function (o) {
    var st = (o.OrderStatus === null || o.OrderStatus === undefined) ? "" : String(o.OrderStatus).trim();
    if (st === "") st = "Open"; // empty means Open
    return !!wanted[st];
  });
}


function repo_getOrderByNumber_(orderNumber) {
  var all = repo_readAllOrders_();
  var target = String(orderNumber).trim();
  var found = all.find(function (o) {
    return String(o.OrderNumber || "").trim() === target;
  });
  return found || null;
}


function repo_getSettings_() {
  var sh = repo_getSheet_("SETTINGS_SHEET_NAME", "Settings");
  var values = sh.getDataRange().getValues();
  if (values.length < 2) return {};


  var headers = values[0].map(String);
  var keyIdx = headers.indexOf("Key");
  var valIdx = headers.indexOf("Value");
  if (keyIdx === -1 || valIdx === -1) throw new Error("Settings sheet must have headers: Key, Value");


  var out = {};
  for (var r = 1; r < values.length; r++) {
    var k = String(values[r][keyIdx] || "").trim();
    if (!k) continue;
    out[k] = values[r][valIdx];
  }
  return out;
}
function repo_setWhatsAppSent_(orderNumber, sent, user) {
  var sh = repo_getSheet_("ORDERS_SHEET_NAME", "Orders");
  var values = sh.getDataRange().getValues();
  if (values.length < 2) throw new Error("Orders sheet is empty");


  var headers = values[0].map(String);
  var idxOrder = headers.indexOf("OrderNumber");
  var idxSent = headers.indexOf("WhatsAppSent");
  var idxSentAt = headers.indexOf("WhatsAppSentAt");
  var idxSentBy = headers.indexOf("WhatsAppSentBy");


  if (idxOrder === -1) throw new Error("Missing header: OrderNumber");
  if (idxSent === -1) throw new Error("Missing header: WhatsAppSent");
  if (idxSentAt === -1) throw new Error("Missing header: WhatsAppSentAt");
  // idxSentBy optional


  var target = String(orderNumber).trim();
  var rowIndex = -1;


  for (var r = 1; r < values.length; r++) {
    if (String(values[r][idxOrder] || "").trim() === target) {
      rowIndex = r + 1; // sheet row
      break;
    }
  }
  if (rowIndex === -1) throw new Error("Order not found: " + target);


  var updates = {};
  updates[idxSent + 1] = sent ? true : false;
  updates[idxSentAt + 1] = sent ? new Date() : "";
  if (idxSentBy !== -1 && user) updates[idxSentBy + 1] = user;


  // batch set by individual cells
  Object.keys(updates).forEach(function (colStr) {
    var col = Number(colStr);
    sh.getRange(rowIndex, col).setValue(updates[colStr]);
  });
}
function repo_setPickChecks_(orderNumber, pickChecksJson, pickComplete) {
  var sh = repo_getSheet_("ORDERS_SHEET_NAME", "Orders");
  var values = sh.getDataRange().getValues();
  if (values.length < 2) throw new Error("Orders sheet is empty");


  var headers = values[0].map(String);
  var idxOrder = headers.indexOf("OrderNumber");
  var idxChecks = headers.indexOf("PickChecksJSON");
  var idxComplete = headers.indexOf("PickComplete");


  if (idxOrder === -1) throw new Error("Missing header: OrderNumber");
  if (idxChecks === -1) throw new Error("Missing header: PickChecksJSON");
  if (idxComplete === -1) throw new Error("Missing header: PickComplete");


  var target = String(orderNumber).trim();
  var rowIndex = -1;


  for (var r = 1; r < values.length; r++) {
    if (String(values[r][idxOrder] || "").trim() === target) {
      rowIndex = r + 1; // sheet row
      break;
    }
  }
  if (rowIndex === -1) throw new Error("Order not found: " + target);


  sh.getRange(rowIndex, idxChecks + 1).setValue(pickChecksJson);
  sh.getRange(rowIndex, idxComplete + 1).setValue(!!pickComplete);
}
function repo_upsertOrdersFromEcwid_(mappedOrders) {
  var sh = repo_getSheet_("ORDERS_SHEET_NAME", "Orders");
  var values = sh.getDataRange().getValues();
  if (values.length < 1) throw new Error("Orders sheet has no header row");


  var headers = values[0].map(String);
  var idx = {};
  for (var c = 0; c < headers.length; c++) {
    if (headers[c]) idx[headers[c]] = c;
  }
  if (idx.OrderNumber === undefined) throw new Error("Missing header: OrderNumber");


  // existing map OrderNumber -> row index in values array (0-based)
  var existing = {};
  for (var r = 1; r < values.length; r++) {
    var on = String(values[r][idx.OrderNumber] || "").trim();
    if (on) existing[on] = r;
  }


  var coreKeys = [
    "EcwidOrderId",
    "OrderNumber",
    "CreatedAt",
    "CustomerName",
    "CustomerPhone",
    "CustomerEmail",
    "OrderCurrency",
    "OrderTotal",
    "OrderTotalSRD",
    "ItemsJSON"
  ];


  var updated = 0, inserted = 0, skipped = 0;


  for (var i = 0; i < mappedOrders.length; i++) {
    var o = mappedOrders[i] || {};
    var orderNumber = String(o.OrderNumber || "").trim();
    if (!orderNumber) continue;


    if (existing[orderNumber] !== undefined) {
      var rowIdx = existing[orderNumber];


      // if OrderStatus is non-open, skip
      var st = "";
      if (idx.OrderStatus !== undefined) {
        st = String(values[rowIdx][idx.OrderStatus] || "").trim();
      }
      if (st === "") st = "Open";
      var isOpen = (String(st).toLowerCase() === "open");
      if (!isOpen) { skipped++; continue; }


      // update core fields only
      for (var k = 0; k < coreKeys.length; k++) {
        var key = coreKeys[k];
        if (idx[key] === undefined) continue;
        values[rowIdx][idx[key]] = (o[key] === undefined || o[key] === null) ? "" : o[key];
      }
      updated++;


    } else {
      // create new row
      var newRow = new Array(headers.length);
      for (var z = 0; z < newRow.length; z++) newRow[z] = "";


      for (var k2 = 0; k2 < coreKeys.length; k2++) {
        var key2 = coreKeys[k2];
        if (idx[key2] === undefined) continue;
        newRow[idx[key2]] = (o[key2] === undefined || o[key2] === null) ? "" : o[key2];
      }
      values.push(newRow);
      inserted++;
    }
  }


  sh.getRange(1, 1, values.length, headers.length).setValues(values);
  return { ok: true, updated: updated, inserted: inserted, skipped: skipped, totalIn: mappedOrders.length };
}


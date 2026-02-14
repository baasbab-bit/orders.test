/** Api.gs **/

var CLOSED_LOOKBACK_DAYS = 7; // show last N days for Afgehandeld


function test_ui_api() {
  // legacy helper; in Netlify/JSONP mode you test via ?action=ping etc.
  return api_ping_();
}

function doGet(e) {
  try {
    var p = (e && e.parameter) ? e.parameter : {};

    // If no action provided, you MAY serve UI. In Netlify mode you typically won't use this,
    // but leaving it here is harmless.
    if (!p.action) {
      return HtmlService.createHtmlOutputFromFile('index').setTitle('Pick Queue v1');
    }

    var action = String(p.action || "ping");
    var cb = p.callback;

    var out;
    if (action === "ping") {
      out = api_ping_();

    } else if (action === "getOpenOrders") {
      out = api_getOrders_("open");

    } else if (action === "getClosedOrders") {
      out = api_getOrders_("closed");

    } else if (action === "getOrder") {
      var orderNumber = String(p.orderNumber || "").trim();
      if (!orderNumber) throw new Error("Missing parameter: orderNumber");
      out = api_getOrder_(orderNumber);

    } else if (action === "setPickChecks") {
      var orderNumber4 = String(p.orderNumber || "").trim();
      if (!orderNumber4) throw new Error("Missing parameter: orderNumber");

      // checks is JSON string like [true,false,true]
      var checksStr = String(p.checks || "[]");
      out = api_setPickChecks_(orderNumber4, checksStr);

    } else if (action === "setWhatsAppSent") {
      var orderNumber2 = String(p.orderNumber || "").trim();
      if (!orderNumber2) throw new Error("Missing parameter: orderNumber");
      var sent = String(p.sent || "true").toLowerCase() === "true";
      var user = String(p.user || "").trim(); // optional
      out = api_setWhatsAppSent_(orderNumber2, sent, user);

    } else if (action === "setOrderStatus") {
      // ✅ Added for v1 completion (Afgehandeld/Cancel)
      var on = String(p.orderNumber || "").trim();
      if (!on) throw new Error("Missing parameter: orderNumber");

      var st = String(p.status || "").trim(); // Open | PickedUp | Delivered | Cancelled
      if (!st) throw new Error("Missing parameter: status");

      var note = String(p.note || "").trim();
      var user2 = String(p.user || "").trim(); // optional

      if (st === "Cancelled" && !note) throw new Error("Cancelled requires a note");

      out = repo_setOrderStatus_(on, st, note, user2);

    } else if (action === "getWhatsAppMessage") {
      var orderNumber3 = String(p.orderNumber || "").trim();
      if (!orderNumber3) throw new Error("Missing parameter: orderNumber");
      out = api_getWhatsAppMessage_(orderNumber3);

    } else {
      throw new Error("Unknown action: " + action);
    }

    return respondJSONP_(out, cb);

  } catch (err) {
    var cb2 = (e && e.parameter) ? e.parameter.callback : null;
    return respondJSONP_(
      { ok: false, error: String(err && err.message ? err.message : err) },
      cb2
    );
  }
}

function api_ping_() {
  return {
    ok: true,
    build: "PQ-PHASE1-READONLY",
    time: new Date().toISOString()
  };
}

function api_getOrders_(mode) {
  // mode: open | closed
  var statuses = (mode === "closed")
    ? ["Closed","Delivered","PickedUp","Cancelled"]
    : ["Open",""];

  var orders = repo_getOrdersByStatus_(statuses);
function _ms_(v){
  if (v && Object.prototype.toString.call(v) === "[object Date]") return v.getTime();
  var t = Date.parse(String(v || ""));
  return isNaN(t) ? 0 : t;
}

// Limit 'closed' list to last N days (by StatusUpdatedAt if available, else CreatedAt)
if (mode === "closed" && CLOSED_LOOKBACK_DAYS && CLOSED_LOOKBACK_DAYS > 0) {
  var cutoff = Date.now() - (CLOSED_LOOKBACK_DAYS * 24 * 60 * 60 * 1000);
  orders = orders.filter(function(o){
    var ms = _ms_(o.StatusUpdatedAt || o.CreatedAt);
    return ms >= cutoff;
  });
}


  // Lightweight list for UI
  var list = orders.map(function (o) {
    return {
      rowNumber: o.__rowNumber,
      OrderNumber: String(o.OrderNumber || ""),
      CustomerName: String(o.CustomerName || ""),
      OrderTotalSRD: o.OrderTotalSRD || 0,
      OrderStatus: (String(o.OrderStatus || "").trim() || "Open"),
      WhatsAppSent: !!o.WhatsAppSent,
      PaymentStatus: String(o.PaymentStatus || ""),
      CreatedAt: o.CreatedAt || "",
      StatusUpdatedAt: o.StatusUpdatedAt || ""
    };
  });

  return { ok: true, orders: list };
}

function api_getOrder_(orderNumber) {
  var o = repo_getOrderByNumber_(orderNumber);
  if (!o) throw new Error("Order not found: " + orderNumber);

  var items = safeJsonParse_(o.ItemsJSON, []);
  if (!Array.isArray(items)) items = [];

  return {
    ok: true,
    order: {
      rowNumber: o.__rowNumber,
      OrderNumber: String(o.OrderNumber || ""),
      CreatedAt: o.CreatedAt || "",
      CustomerName: String(o.CustomerName || ""),
      CustomerPhone: String(o.CustomerPhone || ""),
      CustomerEmail: String(o.CustomerEmail || ""),
      OrderTotalSRD: o.OrderTotalSRD || 0,
      OrderStatus: (String(o.OrderStatus || "").trim() || "Open"),
      WhatsAppSent: !!o.WhatsAppSent,
      WhatsAppSentAt: o.WhatsAppSentAt || "",
      PaymentStatus: String(o.PaymentStatus || ""),
      Notes: String(o.Notes || ""),
      Items: items,
      PickChecks: safeJsonParse_(o.PickChecksJSON, []),
      PickComplete: !!o.PickComplete
    }
  };
}

function api_setWhatsAppSent_(orderNumber, sent, user) {
  repo_setWhatsAppSent_(orderNumber, sent, user);
  return { ok: true };
}

function api_getWhatsAppMessage_(orderNumber) {
  var settings = repo_getSettings_();

  var template = String(settings.wa_template_customer || "").trim();
  if (!template) {
    throw new Error("Missing Settings key: wa_template_customer");
  }

  var storeName = String(settings.store_name || "KevinJuices");
  var pickupLink = String(settings.pickup_link || "");
  var pickupHours = String(settings.pickup_hours_text || "");
  var paymentMethods = String(settings.payment_methods_text || "* Contant\n* POS (pin)");

  var order = repo_getOrderByNumber_(orderNumber);
  if (!order) throw new Error("Order not found: " + orderNumber);

  var items = safeJsonParse_(order.ItemsJSON, []);
  if (!Array.isArray(items)) items = [];

  var customerName = String(order.CustomerName || "").trim();
  var firstName = customerName ? customerName.split(/\s+/)[0] : "klant";

  var orderItemsText = buildOrderItemsText_(items);
  var totalText = formatSRDText_(order.OrderTotalSRD);

  var vars = {
    CustomerFirstName: firstName,
    StoreName: storeName,
    OrderNumber: String(order.OrderNumber || ""),
    OrderItemsText: orderItemsText,
    OrderTotalSRDText: totalText,
    PaymentMethodsText: paymentMethods,
    PickupLink: pickupLink,
    PickupHoursText: pickupHours
  };

  var msg = applyTemplate_(template, vars);
  return { ok: true, message: msg };
}

function buildOrderItemsText_(items) {
  if (!items || !items.length) return "";

  var lines = items.map(function (it) {
    var qty = Number(it.qty || 1);
    var name = String(it.name || "").trim();

    var opts = "";
    if (Array.isArray(it.options) && it.options.length) {
      var parts = it.options.map(function (o) {
        var n = (o && o.name) ? String(o.name).trim() : "";
        var v = (o && o.value) ? String(o.value).trim() : "";
        if (!n && !v) return "";
        if (n && v) return n + ": " + v;
        return n || v;
      }).filter(Boolean);
      if (parts.length) opts = " (" + parts.join(", ") + ")";
    }

    return qty + "x " + name + opts;
  });

  return lines.join("\n");
}

function formatSRDText_(v) {
  var n = Number(v || 0);
  // show integer if integer, else 2 decimals
  var isInt = Math.abs(n - Math.round(n)) < 1e-9;
  var num = isInt ? String(Math.round(n)) : n.toFixed(2);
  return "SRD " + num;
}

function applyTemplate_(template, vars) {
  var out = String(template);

  // Replace {{Key}} tokens
  Object.keys(vars).forEach(function (k) {
    var val = (vars[k] === null || vars[k] === undefined) ? "" : String(vars[k]);
    var re = new RegExp("\\{\\{\\s*" + escapeRegex_(k) + "\\s*\\}\\}", "g");
    out = out.replace(re, val);
  });

  return out;
}

function escapeRegex_(s) {
  return String(s).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function api_setPickChecks_(orderNumber, checksStr) {
  // 1) Load order to know items length
  var order = repo_getOrderByNumber_(orderNumber);
  if (!order) throw new Error("Order not found: " + orderNumber);

  var items = safeJsonParse_(order.ItemsJSON, []);
  if (!Array.isArray(items)) items = [];

  // 2) Parse checks
  var checks = safeJsonParse_(checksStr, []);
  if (!Array.isArray(checks)) checks = [];

  // 3) Normalize length: exactly items.length booleans
  var norm = [];
  for (var i = 0; i < items.length; i++) {
    norm[i] = !!checks[i];
  }

  // 4) PickComplete = all true AND at least 1 item
  var pickComplete = items.length > 0 ? norm.every(function (x) { return !!x; }) : false;

  // 5) Write to sheet
  repo_setPickChecks_(orderNumber, JSON.stringify(norm), pickComplete);

  return { ok: true, PickComplete: pickComplete };
}
/**
 * repo_setOrderStatus_(orderNumber, status, note, user)
 * - zoekt OrderNumber in sheet "Orders"
 * - zet OrderStatus
 * - schrijft Notes (bij Cancelled verplicht; jij checkt dat al in Api.gs)
 * - zet StatusUpdatedAt als die kolom bestaat
 */
function repo_setOrderStatus_(orderNumber, status, note, user) {
  var sh = SpreadsheetApp.getActive().getSheetByName("Orders");
  if (!sh) throw new Error('Sheet "Orders" not found');

  var headers = sh.getRange(1, 1, 1, sh.getLastColumn()).getValues()[0];
  var colOrderNumber = colIndex_(headers, "OrderNumber");
  var colOrderStatus = colIndex_(headers, "OrderStatus");
  var colNotes = colIndexOptional_(headers, "Notes");
  var colStatusUpdatedAt = colIndexOptional_(headers, "StatusUpdatedAt");
  var colStatusUpdatedBy = colIndexOptional_(headers, "StatusUpdatedBy");

  if (colOrderNumber < 0) throw new Error('Missing header "OrderNumber"');
  if (colOrderStatus < 0) throw new Error('Missing header "OrderStatus"');

  // find row by OrderNumber
  var lastRow = sh.getLastRow();
  if (lastRow < 2) throw new Error("Orders sheet is empty");

  var values = sh.getRange(2, colOrderNumber + 1, lastRow - 1, 1).getValues();
  var targetRow = -1;
  for (var i = 0; i < values.length; i++) {
    var v = String(values[i][0] || "").trim();
    if (v === String(orderNumber).trim()) {
      targetRow = i + 2; // sheet row number
      break;
    }
  }
  if (targetRow < 0) throw new Error("Order not found: " + orderNumber);

  // write status
  sh.getRange(targetRow, colOrderStatus + 1).setValue(status);

  // write/update notes (only if column exists)
  if (colNotes >= 0) {
    var existing = String(sh.getRange(targetRow, colNotes + 1).getValue() || "").trim();
    var newNote = String(note || "").trim();

    // For Cancelled: store/append reason clearly
    if (newNote) {
      var stamp = Utilities.formatDate(new Date(), "America/Paramaribo", "yyyy-MM-dd HH:mm");
      var who = user ? (" (" + user + ")") : "";
      var line = stamp + who + ": " + newNote;

      // append if there is existing text
      var out = existing ? (existing + "\n" + line) : line;
      sh.getRange(targetRow, colNotes + 1).setValue(out);
    }
  }

  // optional audit fields
  if (colStatusUpdatedAt >= 0) {
    sh.getRange(targetRow, colStatusUpdatedAt + 1)
      .setValue(Utilities.formatDate(new Date(), "America/Paramaribo", "yyyy-MM-dd HH:mm:ss"));
  }
  if (colStatusUpdatedBy >= 0) {
    sh.getRange(targetRow, colStatusUpdatedBy + 1).setValue(user || "");
  }

  return { ok: true, OrderNumber: String(orderNumber), OrderStatus: String(status) };
}

/** Helpers */
function colIndex_(headers, name) {
  var n = String(name).trim().toLowerCase();
  for (var i = 0; i < headers.length; i++) {
    if (String(headers[i] || "").trim().toLowerCase() === n) return i;
  }
  return -1;
}
function colIndexOptional_(headers, name) {
  return colIndex_(headers, name);
}

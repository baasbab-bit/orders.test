/** EcwidClients.gs
 *  Ecwid API client (read-only)
 *  Fetch all non-delivered orders of current year using pagination.
 */

function ecwid_getConfig_() {
  var props = PropertiesService.getScriptProperties();
  var storeId = props.getProperty("ECWID_STORE_ID");
  var token = props.getProperty("ECWID_API_TOKEN");

  if (!storeId) throw new Error("Missing Script Property: ECWID_STORE_ID");
  if (!token) throw new Error("Missing Script Property: ECWID_API_TOKEN");

  return {
    storeId: String(storeId).trim(),
    token: String(token).trim()
  };
}

function ecwid_apiGet_(path, params) {
  var cfg = ecwid_getConfig_();

  var base =
    "https://app.ecwid.com/api/v3/" +
    encodeURIComponent(cfg.storeId) +
    path;

  var q = [];
  for (var k in params) {
    if (!params.hasOwnProperty(k)) continue;
    if (params[k] === null || params[k] === undefined || params[k] === "") continue;
    q.push(encodeURIComponent(k) + "=" + encodeURIComponent(String(params[k])));
  }

  var url = base + (q.length ? "?" + q.join("&") : "");

  var resp = UrlFetchApp.fetch(url, {
    method: "get",
    muteHttpExceptions: true,
    headers: {
      Authorization: "Bearer " + cfg.token
    }
  });

  var code = resp.getResponseCode();
  var text = resp.getContentText();

  if (code < 200 || code >= 300) {
    throw new Error("Ecwid API error " + code + ": " + text);
  }

  return JSON.parse(text);
}

/**
 * Fetch ALL orders (paginated) of current year
 * with specific fulfillment statuses.
 */
function ecwid_fetchOpenOrders_() {
  var limit = 100;
  var offset = 0;
  var all = [];

  var year = new Date().getFullYear();
  var createdFrom = year + "-01-01 00:00:00";

  var fulfillmentStatuses =
    "AWAITING_PROCESSING," +
    "PROCESSING," +
    "READY_FOR_PICKUP," +
    "SHIPPED," +
    "OUT_FOR_DELIVERY";

  while (true) {
    var data = ecwid_apiGet_("/orders", {
      limit: limit,
      offset: offset,
      sortBy: "createDate",
      sortOrder: "DESC",
      createdFrom: createdFrom,
      fulfillmentStatus: fulfillmentStatuses
    });

    var items = data.items || [];
    if (!items.length) break;

    for (var i = 0; i < items.length; i++) {
      all.push(items[i]);
    }

    offset += items.length;

    // Stop when fewer than limit returned (last page)
    if (items.length < limit) break;
  }

  return all;
}

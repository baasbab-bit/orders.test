/** EcwidSync.gs
 *  Orchestration for read-only sync: Ecwid -> Orders sheet.
 */

function syncEcwidOpenOrdersReadOnly() {
  var lock = LockService.getScriptLock();
  if (!lock.tryLock(25 * 1000)) throw new Error("Sync already running (lock busy)");

  try {
    var settings = repo_getSettings_();
    var limit = Number(settings.ecwid_fetch_limit || 100);

    var raw = ecwid_fetchOpenOrders_(limit);

    var mapped = [];
    for (var i = 0; i < raw.length; i++) {
      mapped.push(ecwid_mapOrderToRow_(raw[i], settings));
    }

    var result = repo_upsertOrdersFromEcwid_(mapped);
    Logger.log(JSON.stringify(result));
    return result;

  } finally {
    lock.releaseLock();
  }
}

function installEcwidSyncTrigger_5min() {
  // Remove old triggers for this handler
  var triggers = ScriptApp.getProjectTriggers();
  for (var i = 0; i < triggers.length; i++) {
    if (triggers[i].getHandlerFunction() === "syncEcwidOpenOrdersReadOnly") {
      ScriptApp.deleteTrigger(triggers[i]);
    }
  }

  ScriptApp.newTrigger("syncEcwidOpenOrdersReadOnly")
    .timeBased()
    .everyMinutes(5)
    .create();

  return { ok: true, trigger: "syncEcwidOpenOrdersReadOnly every 5 minutes" };
}
function debugOneEcwidOrder_() {
  var orders = ecwid_fetchOpenOrders_(1);
  if (!orders || !orders.length) throw new Error("No orders returned");
  Logger.log(JSON.stringify(orders[0], null, 2));
}

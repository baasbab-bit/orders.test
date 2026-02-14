/** Mapper.gs
 *  Mapping from Ecwid order JSON -> our Orders sheet row object.
 *  Robust against Ecwid field inconsistencies.
 *  Phone normalization: International-safe (E.164-ish) + SR local fallback.
 */

function ecwid_mapOrderToRow_(ecwidOrder, settings) {
  settings = settings || {};

  // ---- Order number (required)
  var orderNumber = String(ecwidOrder.orderNumber || "").trim();
  if (!orderNumber) {
    throw new Error("Ecwid order missing orderNumber");
  }

  // ---- CreatedAt (Suriname time)
  var createdAt = ecwidOrder.createDate
    ? formatDateSR_(ecwidOrder.createDate)
    : "";

  // ---- Customer name (robust fallback logic)
  var customerName = resolveCustomerName_(ecwidOrder);

  // ---- Customer phone (international-safe normalization)
  var rawPhone = "";
  if (ecwidOrder.shippingPerson && ecwidOrder.shippingPerson.phone) {
    rawPhone = ecwidOrder.shippingPerson.phone;
  } else if (ecwidOrder.billingPerson && ecwidOrder.billingPerson.phone) {
    rawPhone = ecwidOrder.billingPerson.phone;
  }
  var phone = normalizePhoneIntlSafe_(rawPhone);

  // ---- Customer email (Ecwid often uses top-level `email`)
  var email = resolveCustomerEmail_(ecwidOrder);

  // ---- Order totals
  var currency = String(ecwidOrder.currency || "USD").trim().toUpperCase();
  var total = Number(ecwidOrder.total || 0);

  // Ecwid → SRD display conversion rates (NOT payment rates)
  var fxUsd = Number(settings.ecwid_usd_to_srd_rate || 0);
  var fxEur = Number(settings.ecwid_eur_to_srd_rate || 0);

  var totalSRD = 0;
  if (currency === "SRD") {
    totalSRD = roundToNearest5_(total);
  } else if (currency === "USD" && fxUsd > 0) {
    totalSRD = roundToNearest5_(total * fxUsd);
  } else if (currency === "EUR" && fxEur > 0) {
    totalSRD = roundToNearest5_(total * fxEur);
  } else {
    totalSRD = 0;
  }

  // ---- Items
  var lineItems = ecwidOrder.items || [];
  var itemsOut = [];

  for (var i = 0; i < lineItems.length; i++) {
    var it = lineItems[i] || {};

    var mapped = {
      qty: Number(it.quantity || 1),
      name: String(it.name || "").trim()
    };

    // Options
    var selectedOptions = it.selectedOptions || [];
    if (selectedOptions.length) {
      var opts = [];
      for (var o = 0; o < selectedOptions.length; o++) {
        var so = selectedOptions[o] || {};
        var val = so.value;
        if (val && typeof val === "object" && val.text) {
          val = val.text;
        }
        opts.push({
          name: String(so.name || "").trim(),
          value: String(val || "").trim()
        });
      }
      if (opts.length) mapped.options = opts;
    }

    // Images (UI has fallback chain)
    if (it.smallThumbnailUrl) {
      mapped.thumbUrl = it.smallThumbnailUrl;
    } else if (it.thumbnailUrl) {
      mapped.thumbUrl = it.thumbnailUrl;
    }
    if (it.imageUrl) {
      mapped.imageUrl = it.imageUrl;
    }

    itemsOut.push(mapped);
  }

  // ---- Final row object
  return {
    EcwidOrderId: ecwidOrder.id || "",
    OrderNumber: orderNumber,
    CreatedAt: createdAt,
    CustomerName: customerName,
    CustomerPhone: phone,
    CustomerEmail: email,
    OrderCurrency: currency,
    OrderTotal: total,
    OrderTotalSRD: totalSRD,
    ItemsJSON: JSON.stringify(itemsOut)
  };
}

/* =========================================================
   Helper functions
   ========================================================= */

function resolveCustomerName_(order) {
  var sp = order.shippingPerson || {};
  var bp = order.billingPerson || {};

  var name =
    [sp.firstName, sp.lastName].filter(Boolean).join(" ").trim() ||
    String(sp.name || "").trim() ||
    [bp.firstName, bp.lastName].filter(Boolean).join(" ").trim() ||
    String(bp.name || "").trim() ||
    String(order.name || "").trim();

  if (name) return name;

  var email = order.email || order.customerEmail || "";
  if (email && email.indexOf("@") > 0) {
    return email.split("@")[0];
  }

  return "Klant";
}

function resolveCustomerEmail_(order) {
  if (order.email) return String(order.email).trim();
  if (order.shippingPerson && order.shippingPerson.email) {
    return String(order.shippingPerson.email).trim();
  }
  if (order.billingPerson && order.billingPerson.email) {
    return String(order.billingPerson.email).trim();
  }
  if (order.customerEmail) {
    return String(order.customerEmail).trim();
  }
  return "";
}

/**
 * International-safe phone normalization:
 * - keep first candidate if multiple numbers are present
 * - digits only
 * - if starts with 00 => remove 00
 * - if 7 digits => assume Suriname local and prepend 597
 * - accept only 10..15 digits (E.164 max 15)
 * - reject if starts with 0 after normalization
 *
 * Returns: digits only (no +), or "" if not safe.
 */
function normalizePhoneIntlSafe_(raw) {
  if (!raw) return "";

  // take first number if multiple
  var s = String(raw).split(/[;,/]/)[0].trim();

  // digits only
  s = s.replace(/\D/g, "");
  if (!s) return "";

  // convert 00 prefix to intl
  if (s.indexOf("00") === 0) s = s.substring(2);

  // Suriname local (7 digits) -> prepend 597
  if (s.length === 7) s = "597" + s;

  // E.164 safety window
  if (s.length < 10 || s.length > 15) return "";

  // should not start with 0
  if (s.indexOf("0") === 0) return "";

  return s;
}

function formatDateSR_(isoOrDate) {
  var tz = "America/Paramaribo";
  var d = (isoOrDate instanceof Date) ? isoOrDate : new Date(isoOrDate);
  return Utilities.formatDate(d, tz, "yyyy-MM-dd HH:mm:ss");
}

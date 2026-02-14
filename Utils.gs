/** Utils.gs **/

function respondJSONP_(data, callback) {
  var payload = JSON.stringify(data);
  if (callback && String(callback).trim()) {
    return ContentService
      .createTextOutput(callback + "(" + payload + ");")
      .setMimeType(ContentService.MimeType.JAVASCRIPT);
  }
  return ContentService
    .createTextOutput(payload)
    .setMimeType(ContentService.MimeType.JSON);
}

function getScriptProp_(key, fallback) {
  var v = PropertiesService.getScriptProperties().getProperty(key);
  return (v === null || v === undefined || v === "") ? fallback : v;
}

function safeJsonParse_(s, fallback) {
  try {
    if (s === null || s === undefined || String(s).trim() === "") return fallback;
    return JSON.parse(String(s));
  } catch (e) {
    return fallback;
  }
}

function roundToNearest5_(n) {
  n = Number(n || 0);
  return Math.round(n / 5) * 5;
}
function normalizePhoneSR_(raw) {
  if (!raw) return "";

  // Neem eerste nummer als er meerdere zijn
  var s = String(raw).split(/[;,/]/)[0];

  // Alleen digits
  s = s.replace(/\D/g, "");

  if (!s) return "";

  // Suriname regels
  if (s.length === 7) {
    // lokaal nummer → voeg 597 toe
    return "597" + s;
  }
  if (s.length === 10 && s.indexOf("597") === 0) {
    return s;
  }
  if (s.length > 10 && s.indexOf("00597") === 0) {
    return s.substring(2);
  }

  // Onbekend formaat → toch digits teruggeven (maar gemarkeerd)
  return s;
}

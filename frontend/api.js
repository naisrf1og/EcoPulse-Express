/* EcoPulse API клиенті: бэкендке барлық сұраныс осы жерден өтеді.
 *  - API_BASE (config.js) -> фронтенд пен бэкенд бөлек доменде жұмыс істей алады
 *  - JWT токенді localStorage-та сақтайды, әр сұранысқа Authorization: Bearer қосады
 *  - қатені бір форматқа келтіреді: {ok, status, data, error, requestId}
 *  - желі қатесі / timeout / 401 / 403 / 422 / 5xx бөлек өңделеді
 *  - debug: URL-ге ?debug=1 қосыңыз -> барлық сұраныс console-ға жазылады
 */
const API_BASE = String(window.ECOPULSE_API_BASE || "").replace(/\/+$/, "");
const TOKEN_KEY = "ecopulse-token";
const API_DEBUG = /[?&]debug=1\b/.test(location.search);
const API_TIMEOUT_MS = 60000; // тегін хостингтегі "суық старт" 30-50 секунд алуы мүмкін

function getToken() { try { return localStorage.getItem(TOKEN_KEY); } catch (e) { return null; } }
function setToken(t) { try { t ? localStorage.setItem(TOKEN_KEY, t) : localStorage.removeItem(TOKEN_KEY); } catch (e) { /* private mode */ } }

/* Express қатесін (string немесе 422 валидация тізімі) оқылатын мәтінге айналдырады. */
function errorText(data, status) {
  const d = data && data.detail;
  if (Array.isArray(d)) {
    return d.map(x => {
      const field = Array.isArray(x.loc) ? x.loc.filter(p => p !== "body").join(".") : "";
      const msg = String(x.msg || "").replace(/^Value error, /, "");
      return field ? `${field}: ${msg}` : msg;
    }).join("; ");
  }
  if (typeof d === "string" && d) return d;
  if (status >= 500) return window.t ? t("errServer") : "Server error. Please try again later.";
  return window.t ? t("errUnknown") : "Something went wrong.";
}

let slowTimer = null, pending = 0;
function setSlow(on) {
  const el = document.getElementById("netBanner");
  if (el) el.classList.toggle("show", on);
}

/**
 * api(path, {method, body, form, auth}) -> Promise<{ok, status, data, error, requestId}>
 *  body: объект -> JSON; form: объект -> application/x-www-form-urlencoded (login үшін)
 *  Ешқашан throw жасамайды: шақырушы тек result.ok тексереді.
 */
async function api(path, opts = {}) {
  const headers = {};
  const token = getToken();
  if (token && opts.auth !== false) headers.Authorization = "Bearer " + token;
  let body;
  if (opts.form) body = new URLSearchParams(opts.form);
  else if (opts.body !== undefined) { headers["Content-Type"] = "application/json"; body = JSON.stringify(opts.body); }

  const method = opts.method || (body ? "POST" : "GET");
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), API_TIMEOUT_MS);
  // 4 секундтан ұзақ күтсе - "сервер оянуда" баннері
  pending++; clearTimeout(slowTimer); slowTimer = setTimeout(() => setSlow(true), 4000);
  const started = performance.now();
  let res;
  try {
    res = await fetch(API_BASE + path, { method, headers, body, signal: controller.signal });
  } catch (err) {
    const timeout = err && err.name === "AbortError";
    if (API_DEBUG) console.error("[api]", method, path, "NETWORK", err);
    return { ok: false, status: 0, data: null,
             error: window.t ? t(timeout ? "errTimeout" : "errNetwork")
                             : "Cannot reach the server." };
  } finally {
    clearTimeout(timer);
    if (--pending <= 0) { pending = 0; clearTimeout(slowTimer); setSlow(false); }
  }

  const requestId = res.headers.get("X-Request-ID");
  let data = null;
  const text = await res.text();
  if (text) { try { data = JSON.parse(text); } catch (e) { data = { detail: text.slice(0, 200) }; } }
  if (API_DEBUG) console.log("[api]", method, path, res.status,
                             `${Math.round(performance.now() - started)}ms`, "id=" + requestId, data);

  if (res.status === 401 && token && opts.auth !== false) {
    setToken(null);                                // токен ескірген/жарамсыз
    if (window.onUnauthorized) window.onUnauthorized();
  }
  if (res.ok) return { ok: true, status: res.status, data, error: null, requestId };
  let error = errorText(data, res.status);
  if (res.status >= 500 && requestId) error += ` (id: ${requestId})`;
  return { ok: false, status: res.status, data, error, requestId };
}

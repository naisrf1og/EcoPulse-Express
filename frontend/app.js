/* EcoPulse негізгі UI логикасы.
 * Тәуелділіктер: config.js -> i18n.js (T, t, lang) -> api.js (api, getToken) -> map3d.js (EcoMap) -> app.js -> auth.js
 *
 * Күй (state): b
 *   user       - /auth/me (null = анонимді)
 *   volunteer  - /api/volunteers/{id} (ағымдағы user-дің профилі, events тізімімен)
 *   reports, events, stats, insights - көпшілікке ашық деректер
 *   confirmed  - Set(report_id): осы user растаған хабарламалар
 *   volunteers - id -> волонтер (тек кірген пайдаланушыға, аттарды көрсету үшін)
 */
const $ = s => document.querySelector(s);
const $$ = s => Array.from(document.querySelectorAll(s));
const state = { user: null, volunteer: null, reports: [], events: [], stats: null, insights: null,
                confirmed: new Set(), volunteers: {}, insightCity: "Almaty", firstPaint: true,
                impact: null, near: null, wallet: null, rewards: [], game: null };
const CATEGORIES = [["Waste", "cat_Waste"], ["Air", "cat_Air"], ["Water", "cat_Water"], ["Green space", "cat_Green"], ["Other", "cat_Other"]];
const CAT_SYM = { "Waste": "i-waste", "Air": "i-air", "Water": "i-water", "Green space": "i-tree", "Other": "i-other" };
const ic = id => `<svg class="ic"><use href="#${id}"/></svg>`;
const catIcon = c => ic(CAT_SYM[c] || "i-other");
const CAT_ICON = new Proxy({}, { get: (_, c) => catIcon(c) });
const STATUSES = [["Open", "st_Open"], ["In Progress", "st_InProgress"], ["Resolved", "st_Resolved"]];
const SORTS = [["priority", "sortPriority"], ["newest", "sortNewest"], ["confirmed", "sortConfirmed"]];
const isAdmin = () => state.user && state.user.role === "admin";

function safe(s) { return String(s ?? "").replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
window.safe = safe;
function toast(m, kind) { const el = $("#toast"); el.textContent = m; el.className = "toast show" + (kind ? " " + kind : ""); clearTimeout(toast.tm); toast.tm = setTimeout(() => el.classList.remove("show"), 3600); }
const locale = () => (lang === "kk" ? "kk-KZ" : lang === "ru" ? "ru-RU" : "en-GB");
function fmtDate(s) { if (!s) return ""; const d = new Date(s); return isNaN(d) ? s : d.toLocaleDateString(locale(), { day: "numeric", month: "short", year: "numeric" }); }
window.fmtDate = fmtDate;
function daysSince(s) { const d = new Date(s); return isNaN(d) ? 0 : Math.max(0, Math.floor((Date.now() - d) / 864e5)); }
function daysUntil(s) { const d = new Date(s + "T00:00:00"); return isNaN(d) ? 0 : Math.ceil((d - Date.now()) / 864e5); }
const statusLabel = s => t((STATUSES.find(x => x[0] === s) || [s, s])[1]);
const categoryLabel = c => t((CATEGORIES.find(x => x[0] === c) || [c, c])[1]);
const sevLabel = n => t("sev" + n);
const formData = form => Object.fromEntries(new FormData(form).entries());

/* Батырманы сұраныс кезінде өшіреді (екі рет басудан қорғау). */
async function busy(btn, fn) {
  if (btn) { if (btn.disabled) return; btn.disabled = true; btn.classList.add("loading"); }
  try { return await fn(); } finally { if (btn) { btn.disabled = false; btn.classList.remove("loading"); } }
}
/* Қатені көрсету: 401 -> логин терезесі, қалғаны -> toast немесе форма астындағы хабарлама */
function showError(res, msgEl) {
  if (res.status === 401) { if (window.openAuth) openAuth("login"); toast(t("loginNeeded"), "err"); return; }
  if (msgEl) { msgEl.textContent = res.error; msgEl.className = "formmsg err"; }
  else toast(res.error, "err");
}
function okMsg(el, text) { el.textContent = text; el.className = "formmsg ok"; }

/* Сандарды 0-ден бастап "жүгіртіп" көрсету (тек бірінші жүктеуде) */
function setNumber(el, value) {
  if (!el) return;
  const target = Number(value) || 0;
  if (!state.firstPaint || matchMedia("(prefers-reduced-motion: reduce)").matches) { el.textContent = target; return; }
  const t0 = performance.now(), dur = 550;
  const step = now => { const k = Math.min(1, (now - t0) / dur); el.textContent = Math.round(target * (1 - Math.pow(1 - k, 3))); if (k < 1) requestAnimationFrame(step); };
  requestAnimationFrame(step);
}

/* ---------------- Тіл ---------------- */
function setLanguage() {
  document.documentElement.lang = lang;
  document.querySelectorAll("[data-i18n]").forEach(el => { const v = T[lang][el.dataset.i18n] || T.en[el.dataset.i18n]; if (v) el.innerHTML = v; });
  $("#language").value = lang;
  try { localStorage.setItem("ecopulse-lang", lang); } catch (e) { }
  fillSelects();
  $("#fSearch").placeholder = t("searchPh");
  updateSevName();
  if (!$("#reportLat").value) $("#reportCoords").textContent = t("pickOnMap");
}
function fillSelects() {
  const keep = el => el.value;
  const rc = $("#reportCategory"), v1 = keep(rc);
  rc.innerHTML = CATEGORIES.map(([v, k]) => `<option value="${v}">${t(k)}</option>`).join(""); if (v1) rc.value = v1;
  const fs = $("#fStatus"), v2 = keep(fs);
  fs.innerHTML = `<option value="">${t("allStatuses")}</option>` + STATUSES.map(([v, k]) => `<option value="${v}">${t(k)}</option>`).join(""); fs.value = v2 || "";
  const fc = $("#fCategory"), v3 = keep(fc);
  fc.innerHTML = `<option value="">${t("allCategories")}</option>` + CATEGORIES.map(([v, k]) => `<option value="${v}">${t(k)}</option>`).join(""); fc.value = v3 || "";
  const so = $("#fSort"), v4 = keep(so);
  so.innerHTML = SORTS.map(([v, k]) => `<option value="${v}">${t(k)}</option>`).join(""); so.value = v4 || "priority";
}
$("#language").addEventListener("change", e => { lang = e.target.value; setLanguage(); renderAll(); if (window.renderAuthBox) renderAuthBox(); });

/* ---------------- 3D карта ---------------- */
EcoMap.init($("#mapView"));

function setReportLocation(lat, lng) {
  $("#reportLat").value = lat.toFixed(6); $("#reportLng").value = lng.toFixed(6);
  $("#reportCoords").textContent = `${lat.toFixed(4)}, ${lng.toFixed(4)}`;
  $("#pickBtn").classList.add("set");
  updateCashback();
  $("#eventPointNote").textContent = t("eventPointSet", { lat: lat.toFixed(4), lng: lng.toFixed(4) });
  EcoMap.setPick(lat, lng);
  $("#stageHint").innerHTML = `${ic("i-pin")} ${t("locationSet", { lat: lat.toFixed(4), lng: lng.toFixed(4) })} · <a href="#report">${t("continueReport")} →</a>`;
  $("#stageHint").classList.add("set");
  checkDuplicates();
}
EcoMap.onPick(setReportLocation);
EcoMap.onReport(id => focusReport(id));

$$("[data-layer]").forEach(cb => cb.addEventListener("change", () => EcoMap.toggleLayer(cb.dataset.layer, cb.checked)));
$("#viewToggle").addEventListener("click", e => { const on = !EcoMap.is3D; EcoMap.set3D(on); e.currentTarget.classList.toggle("on", on); e.currentTarget.textContent = on ? "3D" : "2D"; });
$("#orbitToggle").addEventListener("click", () => EcoMap.orbit(!EcoMap.orbiting));
$("#resetView").addEventListener("click", () => EcoMap.reset());
$("#pickBtn").addEventListener("click", () => { $("#map").scrollIntoView({ behavior: "smooth" }); EcoMap.orbit(false); toast(t("mapClickHint")); });

function locate() {
  if (!navigator.geolocation) { toast(t("geoUnsupported"), "err"); return; }
  $("#locationStatus").textContent = t("geoWaiting");
  navigator.geolocation.getCurrentPosition(p => {
    const { latitude, longitude } = p.coords;
    EcoMap.setUser(latitude, longitude); EcoMap.flyTo(latitude, longitude, 15.5);
    $("#locationStatus").textContent = `${latitude.toFixed(3)}, ${longitude.toFixed(3)}`;
    setReportLocation(latitude, longitude); toast(t("locAdded"));
  }, err => { const m = err.code === 1 ? t("geoDenied") : t("geoFail"); $("#locationStatus").textContent = m; toast(m, "err"); },
    { enableHighAccuracy: true, timeout: 10000 });
}
$("#locBtn").addEventListener("click", locate); $("#locBtn2").addEventListener("click", locate);

function flyTo(lat, lng, zoom) { $("#map").scrollIntoView({ behavior: "smooth" }); setTimeout(() => EcoMap.flyTo(lat, lng, zoom), 350); }
function focusReport(id) {
  const card = document.querySelector(`.report-card[data-id="${id}"]`);
  if (!card) { $("#fStatus").value = ""; $("#fCategory").value = ""; $("#fSearch").value = ""; renderReports(); }
  const c = document.querySelector(`.report-card[data-id="${id}"]`);
  if (c) { c.scrollIntoView({ behavior: "smooth", block: "center" }); c.classList.remove("flash"); void c.offsetWidth; c.classList.add("flash"); }
}

/* ---------------- Деректерді жүктеу ---------------- */
async function loadPublic() {
  if (state.firstPaint || !state.reports.length) {
    $("#reportList").innerHTML = `<p class="empty loading-state">${t("loadingReports")}</p>`;
  }
  if (state.firstPaint || !state.events.length) {
    $("#eventGrid").innerHTML = `<p class="empty loading-state">${t("loadingEvents")}</p>`;
  }
  const city = state.insightCity ? `?city=${encodeURIComponent(state.insightCity)}` : "";
  const [reports, stats, events, insights, rewards] = await Promise.all([
    api("/api/reports"), api("/api/stats"), api("/api/events?upcoming_only=true"), api("/api/stats/insights" + city), api("/api/rewards")]);
  state.rewards = rewards.ok ? rewards.data : [];
  const failed = [reports, stats, events].find(r => !r.ok);
  $("#loadError").classList.toggle("hidden", !failed);
  if (failed) { $("#loadErrorDetail").textContent = window.authError ? authError(failed) : failed.error; return false; }
  state.reports = reports.data; state.stats = stats.data; state.events = events.data;
  state.insights = insights.ok ? insights.data : null;   // ескі бэкенд болса - бөлім жасырылады
  return true;
}
/* Кірген пайдаланушыға: өз волонтер профилі, растаулары және волонтер аттары */
async function loadPrivate() {
  state.volunteer = null; state.volunteers = {}; state.confirmed = new Set(); state.impact = null;
  if (!state.user) { state.wallet = null; state.game = null; return; }
  const [me, all, conf, impact, wallet] = await Promise.all([api("/api/volunteers/me"), api("/api/volunteers"), api("/api/reports/confirmed-by-me"), api("/api/me/impact"), api("/api/wallet")]);
  state.impact = impact.ok ? impact.data : null;
  const before = state.wallet ? state.wallet.balance : null;
  state.wallet = wallet.ok ? wallet.data : null;
  if (state.wallet && before !== null && state.wallet.balance > before) coinGain(state.wallet.balance - before);
  if (all.ok) all.data.forEach(v => { state.volunteers[v.id] = v; });
  if (conf.ok) state.confirmed = new Set(conf.data);
  if (me.ok && me.data) {
    const detail = await api(`/api/volunteers/${me.data.id}`);
    state.volunteer = detail.ok ? detail.data : { ...me.data, events: [], active_reports: [] };
  }
}
async function refresh() {
  await Promise.all([loadPublic(), loadPrivate()]);
  renderAll();
  if (state.firstPaint) setTimeout(openFromHash, 300);
  state.firstPaint = false;
  if (isAdmin()) loadUsers();
}
window.refresh = refresh;
$("#retryBtn").addEventListener("click", e => busy(e.target, refresh));

/* Тек insights-ті қайта жүктеу (қала ауысқанда) */
$("#insightCity").addEventListener("change", async e => {
  state.insightCity = e.target.value;
  const r = await api("/api/stats/insights" + (state.insightCity ? `?city=${encodeURIComponent(state.insightCity)}` : ""));
  if (r.ok) { state.insights = r.data; renderPulse(); renderLeaderboard(); EcoMap.setData({ reports: state.reports, events: state.events, hotspots: r.data.hotspots }); }
});

function renderAll() {
  const s = state.stats;
  if (s) {
    setNumber($("#reportCount"), s.reports_total);
    setNumber($("#resolvedCount"), s.reports_by_status["Resolved"] || 0);
    setNumber($("#volunteerCount"), s.volunteers_total);
  }
  setNumber($("#eventCount"), state.events.length);
  renderVisibility();
  EcoMap.setData({ reports: state.reports, events: state.events, hotspots: state.insights ? state.insights.hotspots : [] });
  renderTicker(); renderPulse(); renderReports(); renderEvents(); renderProfile(); renderLeaderboard(); renderGarden();
  renderWallet(); renderShop(); renderGameIdle(); updateCashback();
  if (isAdmin()) renderAdminDashboard();
}
function renderVisibility() {
  const logged = !!state.user;
  $("#reportLoginNote").classList.toggle("hidden", logged);
  $("#volLoginNote").classList.toggle("hidden", logged);
  $("#fMineWrap").classList.toggle("hidden", !logged);
  ["#navAdmin", "#admin", "#eventCreate"].forEach(sel => $(sel).classList.toggle("hidden", !isAdmin()));
}

/* ---------------- Тікер (соңғы белсенділік) ---------------- */
function renderTicker() {
  const items = [...state.reports].sort((a, b) => new Date(b.created_at) - new Date(a.created_at)).slice(0, 10)
    .map(r => `<span class="tk"><i style="--c:${({ "Open": "var(--coral)", "In Progress": "var(--amber)", "Resolved": "var(--mint)" })[r.status]}"></i>${safe(statusLabel(r.status))} · ${safe(r.title)} · ${safe(r.city)} · ${t("sevShort")} ${r.severity || 2}</span>`)
    .concat(state.events.slice(0, 4).map(e => `<span class="tk"><i style="--c:var(--sky)"></i>${safe(t("navEvents"))} · ${safe(e.title)} · ${safe(fmtDate(e.event_date))}</span>`));
  const html = items.join("");
  $("#ticker").innerHTML = html ? html + html : `<span class="tk">${t("noReports")}</span>`;   // екі есе: шексіз айналу
  $("#ticker").style.animationDuration = Math.max(25, items.length * 6) + "s";
}

/* ---------------- City pulse: Eco Index ---------------- */
function ecoLabel(v) { return v >= 80 ? ["ecoHealthy", "var(--mint)"] : v >= 60 ? ["ecoStable", "var(--lime)"] : v >= 40 ? ["ecoStressed", "var(--amber)"] : ["ecoCritical", "var(--coral)"]; }
function fmtHours(h) {
  if (h == null) return "—";
  return h < 48 ? t("hoursN", { n: Math.round(h) }) : t("daysN", { n: (h / 24).toFixed(1) });
}
function renderPulse() {
  // қала тізімі хабарламалардан алынады
  const cities = [...new Set(state.reports.map(r => r.city).concat(state.insightCity ? [state.insightCity] : []))].sort();
  const sel = $("#insightCity");
  sel.innerHTML = `<option value="">${t("allCities")}</option>` + cities.map(c => `<option ${c === state.insightCity ? "selected" : ""}>${safe(c)}</option>`).join("");
  sel.value = state.insightCity;

  const d = state.insights;
  $("#pulse").classList.toggle("hidden", !d);
  if (!d) return;
  const [lblKey, color] = ecoLabel(d.eco_index);
  setNumber($("#ecoIndex"), d.eco_index);
  $("#ecoLabel").textContent = t(lblKey); $("#ecoLabel").style.color = color;
  const C = 2 * Math.PI * 82;
  const arc = $("#gaugeArc");
  arc.style.strokeDasharray = `${C}`;
  arc.style.strokeDashoffset = `${C * (1 - d.eco_index / 100)}`;
  arc.style.stroke = color;
  if (!$("#gaugeTicks").childElementCount) {
    $("#gaugeTicks").innerHTML = Array.from({ length: 40 }, (_, i) => { const a = i / 40 * Math.PI * 2 - Math.PI / 2, r1 = 94, r2 = i % 5 ? 97 : 100;
      return `<line x1="${100 + r1 * Math.cos(a)}" y1="${100 + r1 * Math.sin(a)}" x2="${100 + r2 * Math.cos(a)}" y2="${100 + r2 * Math.sin(a)}"/>`; }).join("");
  }

  $("#mRate").textContent = Math.round(d.resolution_rate * 100) + "%";
  $("#mRateBar").style.width = Math.round(d.resolution_rate * 100) + "%";
  $("#mSpeed").textContent = fmtHours(d.avg_resolution_hours);
  $("#mLoad").textContent = d.open_severity_load;
  $("#mLoadBar").style.width = Math.min(100, d.open_severity_load / 40 * 100) + "%";
  const sevMax = Math.max(1, ...Object.values(d.by_severity));
  $("#sevStrip").innerHTML = [1, 2, 3, 4, 5].map(n => `<div title="${safe(sevLabel(n))}"><span style="height:${8 + 52 * (d.by_severity[n] || 0) / sevMax}px" class="sv${n}"></span><b>${d.by_severity[n] || 0}</b><small>${n}</small></div>`).join("");

  const catMax = Math.max(1, ...Object.values(d.by_category).map(c => c.total));
  $("#catBars").innerHTML = CATEGORIES.map(([c, k]) => { const v = d.by_category[c] || { total: 0, open: 0 };
    return `<div class="catrow"><span>${CAT_ICON[c]} ${t(k)}</span><div class="cbar"><div class="all" style="width:${v.total / catMax * 100}%"></div><div class="open" style="width:${v.open / catMax * 100}%"></div></div><b>${v.open}<small>/${v.total}</small></b></div>`; }).join("")
    + `<div class="catlegend"><span><i class="open"></i>${t("openWord")}</span><span><i class="all"></i>${t("totalWord")}</span></div>`;

  $("#hotList").innerHTML = d.hotspots.length ? d.hotspots.map((h, i) => `<li><span class="rank">${String(i + 1).padStart(2, "0")}</span><div><b>${catIcon(h.top_category)} ${t("hotspotN", { n: h.count })}</b><small>${t("severitySum")}: ${h.severity_sum} · ${h.lat.toFixed(3)}, ${h.lng.toFixed(3)}</small></div><button class="chip" data-fly="${h.lat},${h.lng},15">${ic("i-pin")} ${t("fly")}</button></li>`).join("")
    : `<li class="empty">${t("noHotspots")}</li>`;

  const queue = state.reports.filter(r => r.status !== "Resolved" && (!state.insightCity || r.city.toLowerCase() === state.insightCity.toLowerCase()))
    .sort((a, b) => (b.priority || 0) - (a.priority || 0)).slice(0, 5);
  const pmax = Math.max(1, ...queue.map(r => r.priority || 0));
  $("#queueList").innerHTML = queue.length ? queue.map((r, i) => `<li><span class="rank">${i + 1}</span><div><b>${safe(r.title)}</b><small>${safe(categoryLabel(r.category))} · ${t("sevShort")} ${r.severity || 2}/5 · ${ic("i-people")}${r.confirmations || 0} · ${t("daysOpen", { n: daysSince(r.created_at) })}</small><div class="pbar"><div style="width:${(r.priority || 0) / pmax * 100}%"></div></div></div>${r.lat != null ? `<button class="chip" data-fly="${r.lat},${r.lng},16.5" aria-label="map">${ic("i-pin")}</button>` : ""}</li>`).join("")
    : `<li class="empty">${t("queueEmpty")}</li>`;
}
document.addEventListener("click", e => {
  const b = e.target.closest("[data-fly]"); if (!b) return;
  const [lat, lng, z] = b.dataset.fly.split(",").map(Number); flyTo(lat, lng, z);
});

/* ---------------- Reports ---------------- */
function canEditReport(r) { return state.user && (isAdmin() || r.owner_id === state.user.id); }
function canResolve(r) { return r.status === "In Progress" && (isAdmin() || (state.volunteer && r.assigned_volunteer_id === state.volunteer.id)); }
function canConfirm(r) { return r.status !== "Resolved" && !(state.user && r.owner_id === state.user.id); }

function renderReports() {
  const st = $("#fStatus").value, cat = $("#fCategory").value, q = $("#fSearch").value.trim().toLowerCase(), mine = $("#fMine").checked, sort = $("#fSort").value || "priority";
  let list = state.reports.filter(r => (!st || r.status === st) && (!cat || r.category === cat)
    && (!q || (r.title + " " + r.description + " " + r.city).toLowerCase().includes(q))
    && (!state.near || state.near.has(r.id))
    && (!mine || (state.user && (r.owner_id === state.user.id || (state.volunteer && r.assigned_volunteer_id === state.volunteer.id)))));
  const by = { priority: r => r.priority || 0, confirmed: r => (r.confirmations || 0) * 1000 + (r.priority || 0), newest: r => new Date(r.created_at).getTime() || r.id };
  list = [...list].sort((a, b) => by[sort](b) - by[sort](a));
  if (!list.length) { $("#reportList").innerHTML = `<p class="empty">${t("noReports")}</p>`; return; }
  const pmax = Math.max(1, ...state.reports.map(r => r.priority || 0));
  $("#reportList").innerHTML = list.map(r => {
    const v = r.assigned_volunteer_id ? state.volunteers[r.assigned_volunteer_id] : null;
    const assigned = r.assigned_volunteer_id ? `<div class="meta">${ic("i-people")} ${t("assignedTo")}: <b>${safe(v ? v.name : "#" + r.assigned_volunteer_id)}</b></div>` : "";
    const own = state.user && r.owner_id === state.user.id ? ` · <span class="mine">${t("byYou")}</span>` : "";
    const sev = r.severity || 2, conf = r.confirmations || 0, mineConf = state.confirmed.has(r.id);
    const btns = [];
    if (r.lat != null) btns.push(`<button class="chip" data-act="map" data-id="${r.id}">${ic("i-pin")} ${t("showOnMap")}</button>`);
    btns.push(`<button class="chip ghost" data-act="share" data-id="${r.id}" title="${t("copyLink")}">${t("copyLink")}</button>`);
    if (canConfirm(r)) btns.push(mineConf ? `<button class="chip confirmed" data-act="unconfirm" data-id="${r.id}">✓ ${t("confirmedByYou")}</button>`
                                          : `<button class="chip glow" data-act="confirm" data-id="${r.id}">＋1 ${t("iSeeIt")}</button>`);
    if (canEditReport(r) && r.status !== "Resolved") btns.push(`<button class="chip" data-act="edit" data-id="${r.id}">✎ ${t("edit")}</button>`);
    if (isAdmin() && r.status === "Open") btns.push(`<button class="chip strong" data-act="assign" data-id="${r.id}">${t("assign")}</button>`);
    if (canResolve(r)) btns.push(`<button class="chip strong" data-act="resolve" data-id="${r.id}">✓ ${t("resolve")}</button>`);
    if (isAdmin() && r.status === "Resolved") btns.push(`<button class="chip" data-act="reopen" data-id="${r.id}">↺ ${t("reopen")}</button>`);
    if (canEditReport(r) && r.status !== "In Progress") btns.push(`<button class="chip danger" data-act="delete" data-id="${r.id}">${t("del")}</button>`);
    const age = r.status === "Resolved" ? `✓ ${t("resolvedOn")} ${safe(fmtDate(r.resolved_at))}` : t("daysOpen", { n: daysSince(r.created_at) });
    return `<article class="report-card st-${r.status.replace(" ", "")}" data-id="${r.id}"><div class="cardtop"><span class="badge cat">${CAT_ICON[r.category] || ""} ${safe(categoryLabel(r.category))}</span><span class="badge st st-${r.status.replace(" ", "")}">${safe(statusLabel(r.status))}</span></div>
      <h3>${safe(r.title)}</h3><p>${safe(r.description)}</p>
      <div class="signals"><div class="sev" title="${safe(sevLabel(sev))}">${[1, 2, 3, 4, 5].map(n => `<i class="${n <= sev ? "on sv" + sev : ""}"></i>`).join("")}<span>${safe(sevLabel(sev))}</span></div>
        <div class="conf" title="${t("confirmations")}">${ic("i-people")} <b>${conf}</b></div></div>
      ${r.status !== "Resolved" ? `<div class="prio"><span>${t("priority")}</span><div class="pbar"><div style="width:${(r.priority || 0) / pmax * 100}%"></div></div><b>${Math.round(r.priority || 0)}</b></div>` : ""}
      <div class="meta">${safe(r.city)} · ${age}${own}</div>${assigned}
      <div class="cardbtns">${btns.join("")}</div></article>`;
  }).join("");
}
$("#reportFilters").addEventListener("input", renderReports);
$("#reportFilters").addEventListener("submit", e => e.preventDefault());

async function confirmReport(id, btn, undo) {
  if (!state.user) { openAuth("login"); return; }
  const res = await busy(btn, () => api(`/api/reports/${id}/confirm`, { method: undo ? "DELETE" : "POST" }));
  if (!res.ok) return showError(res);
  toast(t(undo ? "unconfirmedOk" : "confirmedOk")); if (!undo) celebrate(14, btn); return refresh();
}

$("#reportList").addEventListener("click", async e => {
  const btn = e.target.closest("button[data-act]"); if (!btn) return;
  const r = state.reports.find(x => x.id === Number(btn.dataset.id)); if (!r) return;
  const act = btn.dataset.act;
  if (act === "map") return flyTo(r.lat, r.lng, 16.5);
  if (act === "share") return shareReport(r);
  if (act === "confirm" || act === "unconfirm") return confirmReport(r.id, btn, act === "unconfirm");
  if (act === "edit") return editReport(r);
  if (act === "assign") return assignReport(r);
  if (act === "delete") {
    if (!confirm(t("confirmDelete"))) return;
    const res = await busy(btn, () => api(`/api/reports/${r.id}`, { method: "DELETE" }));
    if (!res.ok) return showError(res);
    toast(t("deleted")); return refresh();
  }
  if (act === "resolve" || act === "reopen") {
    const res = await busy(btn, () => api(`/api/reports/${r.id}/${act}`, { method: "PATCH" }));
    if (!res.ok) return showError(res);
    toast(t(act === "resolve" ? "resolvedOk" : "reopenedOk")); if (act === "resolve") celebrate(36); return refresh();
  }
});

/* ---------- Хабарлама формасы: severity + дубликат тексеру ---------- */
function updateSevName() {
  const v = Number(($("#sevPick input:checked") || {}).value || 2);
  $("#sevName").textContent = sevLabel(v); $("#sevName").className = "sevname sv" + v;
}
$("#sevPick").addEventListener("change", updateSevName);
$("#reportForm [name=description]").addEventListener("input", updateCashback);

let dupTimer = null, dupSeq = 0;
function checkDuplicates() {
  clearTimeout(dupTimer);
  dupTimer = setTimeout(async () => {
    const lat = $("#reportLat").value, lng = $("#reportLng").value, box = $("#dupBox");
    if (!lat || !lng) { box.classList.add("hidden"); return; }
    const seq = ++dupSeq;
    const res = await api(`/api/reports/nearby?lat=${lat}&lng=${lng}&radius=100&category=${encodeURIComponent($("#reportCategory").value)}`);
    if (seq !== dupSeq) return;                         // ескірген жауапты елемеу
    if (!res.ok || !res.data.length) { box.classList.add("hidden"); return; }
    const d = res.data[0], already = state.confirmed.has(d.id), own = state.user && d.owner_id === state.user.id;
    box.innerHTML = `<b>${t("dupTitle")}</b><p>«${safe(d.title)}» — ${t("dupMeta", { m: d.distance_m, n: d.confirmations || 0 })}</p>
      <div class="cardbtns">${!own && !already ? `<button type="button" class="chip glow" data-dup-confirm="${d.id}">＋1 ${t("dupConfirm")}</button>` : ""}${already ? `<span class="chip confirmed">✓ ${t("confirmedByYou")}</span>` : ""}<button type="button" class="chip" data-dup-show="${d.id}">${t("openCard")}</button></div>`;
    box.classList.remove("hidden");
  }, 250);
}
$("#reportCategory").addEventListener("change", checkDuplicates);
$("#dupBox").addEventListener("click", async e => {
  const c = e.target.closest("[data-dup-confirm]"), s = e.target.closest("[data-dup-show]");
  if (c) { await confirmReport(Number(c.dataset.dupConfirm), c); checkDuplicates(); }
  if (s) focusReport(Number(s.dataset.dupShow));
});

function resetReportForm(form) {
  form.reset(); $("#reportCity").value = "Almaty"; $("#reportCountry").value = "Kazakhstan";
  $("#reportLat").value = ""; $("#reportLng").value = "";
  $("#reportCoords").textContent = t("pickOnMap"); $("#pickBtn").classList.remove("set");
  $("#dupBox").classList.add("hidden"); updateSevName(); EcoMap.clearPick(); updateCashback();
  $("#stageHint").innerHTML = `<span>${t("mapClickHint")}</span>`; $("#stageHint").classList.remove("set");
}
$("#reportForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.target, msg = $("#reportMsg"); msg.textContent = "";
  if (!getToken()) { openAuth("login"); return; }
  if (!form.reportValidity()) return;
  const f = formData(form);
  f.lat = f.lat ? Number(f.lat) : null; f.lng = f.lng ? Number(f.lng) : null;
  f.severity = Number(f.severity || 2);
  const res = await busy(form.querySelector("[type=submit]"), () => api("/api/reports", { body: f }));
  if (!res.ok) { showError(res, msg); if (res.status === 409) checkDuplicates(); return; }
  okMsg(msg, t("reportAdded"));
  showTips(f.category); celebrate(26, form.querySelector("[type=submit]"));
  resetReportForm(form);
  await refresh();
  if (res.data.lat != null) flyTo(res.data.lat, res.data.lng, 16.5);
});

/* ---------------- Әмбебап модаль ---------------- */
let modalSubmit = null;
function openModal(title, bodyHtml, onSubmit, { okText, hideOk } = {}) {
  $("#modalTitle").textContent = title; $("#modalBody").innerHTML = bodyHtml;
  $("#modalMsg").textContent = ""; $("#modalMsg").className = "formmsg";
  $("#modalOk").textContent = okText || t("save"); $("#modalOk").classList.toggle("hidden", !!hideOk);
  $("#modalCancel").textContent = hideOk ? t("close") : t("cancel");
  modalSubmit = onSubmit; $("#modal").showModal();
}
$("#modalCancel").addEventListener("click", () => $("#modal").close());
$("#modalForm").addEventListener("submit", async e => {
  e.preventDefault(); if (!modalSubmit) return;
  if (!e.target.reportValidity()) return;
  const res = await busy($("#modalOk"), () => modalSubmit(formData(e.target)));
  if (res && !res.ok) return showError(res, $("#modalMsg"));
  $("#modal").close();
});

function editReport(r) {
  openModal(t("editReport"), `
    <label>${t("issueName")}</label><input name="title" required minlength="3" maxlength="120" value="${safe(r.title)}">
    <label>${t("category")}</label><select name="category">${CATEGORIES.map(([v, k]) => `<option value="${v}" ${v === r.category ? "selected" : ""}>${t(k)}</option>`).join("")}</select>
    <label>${t("severity")}</label><select name="severity">${[1, 2, 3, 4, 5].map(n => `<option value="${n}" ${n === (r.severity || 2) ? "selected" : ""}>${n} — ${safe(sevLabel(n))}</option>`).join("")}</select>
    <label>${t("description")}</label><textarea name="description" required minlength="5" maxlength="1000">${safe(r.description)}</textarea>`,
    async f => { f.severity = Number(f.severity); const res = await api(`/api/reports/${r.id}`, { method: "PATCH", body: f }); if (res.ok) { toast(t("saved")); refresh(); } return res; });
}
/* Диспетчер: сервер волонтерлерді дағдысы мен жүктемесі бойынша сұрыптап береді */
async function assignReport(r) {
  let res = await api(`/api/reports/${r.id}/candidates`);
  let list;
  if (res.ok) list = res.data;
  else {                                   // ескі бэкенд: қарапайым тізім
    res = await api(`/api/volunteers?city=${encodeURIComponent(r.city)}`);
    if (!res.ok) return showError(res);
    list = res.data.map(v => ({ ...v, active_reports: 0, resolved_reports: 0, skill_match: false, available: true }));
  }
  if (!list.length) { toast(t("noVolInCity", { city: r.city }), "err"); return; }
  const firstFree = list.find(c => c.available);
  openModal(`${t("assignTitle")}: ${r.title}`, `<p class="muted small">${t("assignHint")}</p><div class="cands">${list.map((v, i) => `
    <label class="cand ${v.available ? "" : "busy"}"><input type="radio" name="volunteer_id" value="${v.id}" ${v.available ? "" : "disabled"} ${firstFree && v.id === firstFree.id ? "checked" : ""} required>
      <span class="cand-body"><b>${safe(v.name)}</b>${i === 0 && v.available ? ` <span class="tag lime">${t("bestMatch")}</span>` : ""}${v.skill_match ? ` <span class="tag">${t("skillMatch")}</span>` : ""}
      <small>${safe(v.city)}${v.skills ? " · " + safe(v.skills) : ""}</small>
      <span class="load">${[0, 1, 2].map(n => `<i class="${n < v.active_reports ? "on" : ""}"></i>`).join("")} ${t("loadN", { n: v.active_reports })} · ✓ ${v.resolved_reports}</span></span></label>`).join("")}</div>`,
    async f => { if (!f.volunteer_id) return { ok: false, status: 0, error: t("chooseVolunteer") };
      const out = await api(`/api/reports/${r.id}/assign`, { body: { volunteer_id: Number(f.volunteer_id) } }); if (out.ok) { toast(t("assignedOk")); refresh(); } return out; },
    { okText: t("assign") });
}

/* ---------------- Events ---------------- */
function renderEvents() {
  if (!state.events.length) { $("#eventGrid").innerHTML = `<p class="empty">${t("noEvents")}</p>`; return; }
  const mine = new Set(state.volunteer ? state.volunteer.events : []);
  $("#eventGrid").innerHTML = state.events.map(e => {
    const joined = mine.has(e.id), left = daysUntil(e.event_date), d = new Date(e.event_date + "T00:00:00");
    const btns = [];
    if (joined) btns.push(`<button class="outline" data-act="leave" data-id="${e.id}">${t("leaveEvent")}</button>`);
    else btns.push(`<button class="primary small join-btn" data-act="join" data-id="${e.id}" ${e.spots_left <= 0 ? "disabled" : ""}>${e.spots_left <= 0 ? t("full") : t("joinEvent")}</button>`);
    if (state.user) btns.push(`<button class="chip" data-act="people" data-id="${e.id}">${ic("i-people")} ${t("participants")}</button>`);
    if (e.lat != null) btns.push(`<button class="chip" data-fly="${e.lat},${e.lng},16" aria-label="map">${ic("i-pin")}</button>`);
    if (isAdmin()) btns.push(`<button class="chip danger" data-act="delete" data-id="${e.id}">${t("del")}</button>`);
    return `<article class="event-card ${joined ? "joined" : ""}"><div class="evdate"><b>${isNaN(d) ? "" : d.getDate()}</b><span>${isNaN(d) ? "" : d.toLocaleDateString(locale(), { month: "short" })}</span></div>
      <div class="date">${left <= 0 ? t("today") : t("inDays", { n: left })}${joined ? ` · <span class="mine">✓ ${t("youAreIn")}</span>` : ""}</div><h3>${safe(e.title)}</h3><p>${safe(e.description)}</p>
      <small>${safe(e.city)}, ${safe(e.country)}</small><div class="spots"><div style="width:${Math.min(100, 100 * e.registered_count / e.capacity)}%"></div></div>
      <small>${t("spotsLeft", { n: e.spots_left, cap: e.capacity })}</small><div class="cardbtns">${btns.join("")}</div></article>`;
  }).join("");
}

$("#eventGrid").addEventListener("click", async e => {
  const btn = e.target.closest("button[data-act]");
  if (!btn) return;

  const ev = state.events.find(x => x.id === Number(btn.dataset.id));
  if (!ev) return;

  const act = btn.dataset.act;

  if (act === "edit") {
    editingEventId = ev.id;
    renderEvents();
    return;
  }

  if (act === "cancel-edit") {
    editingEventId = null;
    renderEvents();
    return;
  }

  if (act === "join") { 
    if (!state.user) { openAuth("login"); return; }
    if (!state.volunteer) { toast(t("needProfile"), "err"); $("#volunteer").scrollIntoView({ behavior: "smooth" }); return; }
    const res = await busy(btn, () => api(`/api/events/${ev.id}/registrations`, { body: { volunteer_id: state.volunteer.id } }));
    if (!res.ok) return showError(res);
    toast(t("joined")); return refresh();
  }
  if (act === "leave") {
    const res = await busy(btn, () => api(`/api/events/${ev.id}/registrations/${state.volunteer.id}`, { method: "DELETE" }));
    if (!res.ok) return showError(res);
    toast(t("left")); return refresh();
  }
  if (act === "people") {
    const res = await busy(btn, () => api(`/api/events/${ev.id}/volunteers`));
    if (!res.ok) return showError(res);
    const body = res.data.length ? `<ul class="plist">${res.data.map(v => `<li><b>${safe(v.name)}</b> · ${safe(v.city)}${v.skills ? ` · <span class="muted">${safe(v.skills)}</span>` : ""}</li>`).join("")}</ul>` : `<p class="muted">${t("noParticipants")}</p>`;
    return openModal(`${t("participants")}: ${ev.title}`, body, null, { hideOk: true });
  }
  if (act === "delete") {
    if (!confirm(t("confirmDelete"))) return;
    const res = await busy(btn, () => api(`/api/events/${ev.id}`, { method: "DELETE" }));
    if (!res.ok) return showError(res);
    toast(t("deleted")); return refresh();
  }
});

$("#eventForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.target, msg = $("#eventMsg"); msg.textContent = "";
  if (!form.reportValidity()) return;
  const f = formData(form); f.capacity = Number(f.capacity);
  // картада белгіленген нүкте болса - іс-шара сол жерде өтеді
  if ($("#reportLat").value) { f.lat = Number($("#reportLat").value); f.lng = Number($("#reportLng").value); }
  const res = await busy(form.querySelector("[type=submit]"), () => api("/api/events", { body: f }));
  if (!res.ok) return showError(res, msg);
  okMsg(msg, t("eventCreated")); form.reset(); refresh();
});

/* ---------------- Волонтер профилі ---------------- */
function renderProfile() {
  const v = state.volunteer, card = $("#profileCard"), form = $("#volunteerForm");
  card.classList.toggle("hidden", !v); form.classList.toggle("hidden", !!v);
  if (!v) return;
  const evNames = (v.events || []).map(id => (state.events.find(e => e.id === id) || {}).title || "#" + id);
  const row = state.insights && state.insights.leaderboard.find(x => x.volunteer_id === v.id);
  const tasks = (v.active_reports || []).map(id => { const r = state.reports.find(x => x.id === id); return r ? r.title : "#" + id; });
  card.innerHTML = `<div class="pc-head"><div class="avatar">${safe((v.name || "?").trim()[0] || "?").toUpperCase()}</div><div><h3>${safe(v.name)}</h3><p class="muted small">${safe(v.city)}, ${safe(v.country)} · ${safe(state.user.email)}</p></div><div class="pts"><b>${row ? row.points : 0}</b><small>${t("pointsWord")}</small></div></div>
    ${v.skills ? `<p class="small">${safe(v.skills)}</p>` : ""}
    <p class="small"><b>${t("myEvents")}</b>: ${evNames.length ? evNames.map(safe).join(", ") : t("noneYet")}</p>
    <p class="small"><b>${t("myTasks")}</b>: ${tasks.length ? tasks.map(safe).join(", ") : t("noneYet")}</p>
    <div class="cardbtns"><button class="chip" id="profEdit">✎ ${t("editProfile")}</button><button class="chip danger" id="profDelete">${t("deleteProfile")}</button></div>`;
  $("#profEdit").onclick = () => openModal(t("editProfile"), `
    <label>${t("fullName")}</label><input name="name" required minlength="2" maxlength="80" value="${safe(v.name)}">
    <div class="formrow"><div><label>${t("city")}</label><input name="city" required minlength="2" value="${safe(v.city)}"></div><div><label>${t("country")}</label><input name="country" required minlength="2" value="${safe(v.country)}"></div></div>
    <label>${t("skills")}</label><input name="skills" maxlength="300" value="${safe(v.skills)}">`,
    async f => { const res = await api(`/api/volunteers/${v.id}`, { method: "PATCH", body: f }); if (res.ok) { toast(t("saved")); refresh(); } return res; });
  $("#profDelete").onclick = async e => {
    if (!confirm(t("confirmDelete"))) return;
    const res = await busy(e.target, () => api(`/api/volunteers/${v.id}`, { method: "DELETE" }));
    if (!res.ok) return showError(res);
    toast(t("profileDeleted")); refresh();
  };
}

$("#volunteerForm").addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.target, msg = $("#volMsg"); msg.textContent = "";
  if (!getToken()) { openAuth("signup"); return; }
  if (!form.reportValidity()) return;
  const res = await busy(form.querySelector("[type=submit]"), () => api("/api/volunteers", { body: formData(form) }));
  if (!res.ok) return showError(res, msg);
  form.reset(); toast(t("profileCreated")); celebrate(20); refresh();
});

/* ---------------- Heroes: рейтинг ---------------- */
function renderLeaderboard() {
  const rows = state.insights ? state.insights.leaderboard : [];
  $("#heroes").classList.toggle("hidden", !state.insights);
  if (!rows.length) { $("#leaderboard").innerHTML = `<p class="empty">${t("noHeroes")}</p>`; return; }
  const max = Math.max(1, rows[0].points);
  const me = state.volunteer ? state.volunteer.id : null;
  $("#leaderboard").innerHTML = rows.map((r, i) => `<article class="hero-row ${i < 3 ? "top top" + (i + 1) : ""} ${r.volunteer_id === me ? "me" : ""}">
    <span class="rank">${i + 1}</span>
    <div class="avatar">${safe((r.name || "?").trim()[0] || "?").toUpperCase()}</div>
    <div class="hr-main"><b>${safe(r.name)}${r.volunteer_id === me ? ` <span class="tag lime">${t("you")}</span>` : ""}</b><small>${safe(r.city)} · ${r.resolved} ${t("resolvedShort")} · ${r.events} ${t("eventsShort")} · ${r.active} ${t("activeShort")}</small><div class="pbar"><div style="width:${r.points / max * 100}%"></div></div></div>
    <div class="pts"><b>${r.points}</b><small>${t("pointsWord")}</small></div></article>`).join("");
}


/* ---------------- Менің бағым (жеке үлес) ---------------- */
const LEVEL_KEYS = ["lvSeed", "lvSprout", "lvSapling", "lvTree", "lvForest"];
const BADGE_ICON = { first_seed: "i-leaf", sharp_eye: "i-people", voice_heard: "i-other", guardian: "i-pin", team_player: "i-people", fixer: "i-tree", forest_keeper: "i-tree" };
let lastLevel = null;
function renderGarden() {
  const d = state.impact, logged = !!state.user;
  $("#gardenLogin").classList.toggle("hidden", logged);
  const level = d ? d.level : 0;
  $("#gardenPlant").dataset.level = level;
  $("#gardenLevelName").textContent = t(LEVEL_KEYS[level]);
  setNumber($("#gardenPoints"), d ? d.points : 0);
  $("#gardenBar").style.width = Math.round((d ? d.level_progress : 0) * 100) + "%";
  $("#gardenNext").textContent = d && d.next_level_points != null
    ? t("toNextLevel", { n: d.next_level_points - d.points, name: t(LEVEL_KEYS[level + 1]) }) : (d ? t("maxLevel") : t("gardenStart"));
  const badges = d ? d.badges : ["first_seed", "sharp_eye", "voice_heard", "guardian", "team_player", "fixer", "forest_keeper"].map(code => ({ code, value: 0, target: 1, earned: false }));
  $("#badges").innerHTML = badges.map(b => `<div class="badge-item ${b.earned ? "earned" : ""}" title="${safe(t("bd_" + b.code + "_d"))}">
      <span class="bd-ico">${ic(BADGE_ICON[b.code] || "i-leaf")}</span><b>${t("bd_" + b.code)}</b><small>${b.earned ? t("earned") : `${b.value}/${b.target}`}</small></div>`).join("");
  // деңгей өсті ме? (бірінші жүктеуде емес)
  if (d && lastLevel !== null && d.level > lastLevel) { celebrate(48); toast(t("levelUp", { name: t(LEVEL_KEYS[d.level]) })); }
  lastLevel = d ? d.level : null;
}

/* Жапырақ жаңбыры: жақсы әрекеттен кейінгі кішкене қуаныш */
function celebrate(n = 24, origin, coins = false) {
  if (matchMedia("(prefers-reduced-motion: reduce)").matches) return;
  const box = $("#leafRain"), colors = ["#c8f560", "#43e5a0", "#9be26b", "#2fbf71", "#e8f5ee"];
  const r = origin ? origin.getBoundingClientRect() : null;
  for (let i = 0; i < n; i++) {
    const el = document.createElement("i");
    if (coins && i % 2 === 0) el.className = "c";
    const x = r ? r.left + r.width / 2 + (Math.random() - .5) * 160 : Math.random() * innerWidth;
    el.style.cssText = `left:${x}px;top:${r ? r.top - 10 : -30}px;--c:${colors[i % colors.length]};--dx:${(Math.random() - .5) * 220}px;--rot:${Math.random() * 720 - 360}deg;--dur:${1.6 + Math.random() * 1.6}s;--delay:${Math.random() * .35}s;--s:${.6 + Math.random() * .8}`;
    box.appendChild(el);
    setTimeout(() => el.remove(), 3800);
  }
}

/* Хабарлама жібергеннен кейін: дәл қазір не істеуге болады */
function showTips(category) {
  const key = { "Waste": "Waste", "Air": "Air", "Water": "Water", "Green space": "Green", "Other": "Other" }[category] || "Other";
  $("#tipCard").innerHTML = `<span class="hand">${t("tipsTitle")}</span><ul>${t("tips_" + key).split("|").map(x => `<li>${x}</li>`).join("")}</ul><p class="muted small">${t("tipsCity")}</p>`;
  $("#tipCard").classList.remove("hidden");
}

/* Менің жанымда (1 км): сервердің /nearby endpoint-і */
$("#fNear").addEventListener("change", e => {
  if (!e.target.checked) { state.near = null; renderReports(); return; }
  if (!navigator.geolocation) { e.target.checked = false; toast(t("geoUnsupported"), "err"); return; }
  toast(t("geoWaiting"));
  navigator.geolocation.getCurrentPosition(async p => {
    const { latitude: lat, longitude: lng } = p.coords;
    const res = await api(`/api/reports/nearby?lat=${lat}&lng=${lng}&radius=1000`);
    if (!res.ok) { e.target.checked = false; return showError(res); }
    state.near = new Set(res.data.map(r => r.id));
    EcoMap.setUser(lat, lng); renderReports();
    toast(t("nearFound", { n: res.data.length }));
  }, err => { e.target.checked = false; toast(err.code === 1 ? t("geoDenied") : t("geoFail"), "err"); }, { timeout: 10000 });
});

/* Хабарламаға сілтеме: .../#r-12 -> ашылғанда сол карточкаға және картадағы нүктеге апарады */
async function shareReport(r) {
  const url = location.href.split("#")[0] + "#r-" + r.id;
  try { await navigator.clipboard.writeText(url); toast(t("linkCopied")); }
  catch (e) { history.replaceState(null, "", "#r-" + r.id); toast(t("linkInBar")); }
}
function openFromHash() {
  const m = location.hash.match(/^#r-(\d+)$/); if (!m) return;
  const r = state.reports.find(x => x.id === Number(m[1])); if (!r) return;
  focusReport(r.id); if (r.lat != null) setTimeout(() => EcoMap.flyTo(r.lat, r.lng, 16.5), 600);
}
window.addEventListener("hashchange", openFromHash);


/* =================== EcoCoin: кэшбэк, әмиян, дүкен =================== */
const REWARD_ICON = { eco_lecture: "🎓", coffee_own_cup: "☕", bike_30: "🚲", eco_bag: "👜", tree: "🌳", plant_tree: "🌳" };
const tr = (key, fallback) => (T[lang][key] || T.en[key] || fallback);

/* Хабарлама формасындағы кэшбэк есептегіші: сипаттама неғұрлым толық болса, соғұрлым көп монета */
function updateCashback() {
  const min = state.wallet ? state.wallet.detail_min_chars : 80;
  const len = ($("#reportForm [name=description]").value || "").trim().length;
  const pinned = !!$("#reportLat").value;
  const detailed = len >= min && pinned;
  $("#cbDetail").classList.toggle("ok", detailed);
  $("#cbVerified").classList.add("later"); $("#cbResolved").classList.add("later");
  $("#cbDetailHint").textContent = detailed ? "" : `(${Math.min(len, min)}/${min}${pinned ? "" : " · " + t("cbNeedPin")})`;
  $("#cbBar").style.width = Math.min(100, (Math.min(len, min) / min * 80) + (pinned ? 20 : 0)) + "%";
  $("#cbTotal").textContent = "+" + (20 + 30 + (detailed ? 10 : 0));
}

function coinGain(n) {
  const chip = $("#coinChip"); chip.classList.remove("bump"); void chip.offsetWidth; chip.classList.add("bump");
  toast(t("coinsGot", { n })); celebrate(Math.min(40, 10 + n), chip, true);
}

function renderWallet() {
  const w = state.wallet, logged = !!state.user;
  $("#coinChip").classList.toggle("hidden", !w);
  $("#coinBalance").textContent = w ? w.balance : 0;
  $("#walletLogin").classList.toggle("hidden", logged);
  setNumber($("#walletBalance"), w ? w.balance : 0);
  $("#walletEarned").textContent = w ? t("earnedTotal", { n: w.earned_total }) : "";
  const rules = w ? w.earn_rules : { welcome: 10, confirm: 2, report_verified: 20, detail_bonus: 10, report_resolved: 30, volunteer_fix: 50, game_per_answer: 2 };
  $("#earnList").innerHTML = ["report_verified", "detail_bonus", "report_resolved", "volunteer_fix", "confirm", "game_per_answer", "welcome"]
    .map(k => `<li><span>${t("er_" + k)}</span><b>+${rules[k]}</b></li>`).join("");
  $("#txList").innerHTML = w && w.transactions.length ? w.transactions.slice(0, 8).map(x => `<li><span>${t("tx_" + x.reason)}<small>${safe(fmtDate(x.created_at))}</small></span><b class="${x.amount < 0 ? "neg" : ""}">${x.amount > 0 ? "+" : ""}${x.amount}</b></li>`).join("")
    : `<li class="muted">${t("noHistory")}</li>`;
  const reds = w ? w.redemptions : [];
  $("#myCodes").classList.toggle("hidden", !reds.length);
  $("#codeList").innerHTML = reds.map(r => `<li><span>${REWARD_ICON[r.reward_code] || "🎁"} ${safe(tr("rw_" + r.reward_code + "_t", r.reward_title))}<small class="muted"> · ${safe(fmtDate(r.created_at))}</small></span><code>${safe(r.code)}</code></li>`).join("");
}

function renderShop() {
  const have = state.wallet ? state.wallet.balance : 0;
  if (!state.rewards.length) { $("#shopGrid").innerHTML = `<p class="empty">${t("noRewards")}</p>`; return; }
  $("#shopGrid").innerHTML = state.rewards.map(r => {
    const afford = state.wallet && have >= r.cost, out = r.stock !== null && r.stock <= 0;
    const btn = !state.user ? `<button class="chip" data-open-auth="signup">${t("signup")}</button>`
      : out ? `<span class="need">${t("outOfStock")}</span>`
      : afford ? `<button class="chip strong" data-redeem="${r.id}">${t("redeem")}</button>`
      : `<span class="need">${t("needMore", { n: r.cost - have })}</span>`;
    return `<article class="reward ${afford && !out ? "afford" : ""}">${r.stock !== null ? `<span class="stock">${t("stockLeft", { n: r.stock })}</span>` : ""}
      <span class="r-ico">${REWARD_ICON[r.code] || "🎁"}</span><span class="partner">${safe(r.partner)}</span>
      <h4>${safe(tr("rw_" + r.code + "_t", r.title))}</h4><p>${safe(tr("rw_" + r.code + "_d", r.description))}</p>
      <div class="r-foot"><span class="price"><i class="coin"></i>${r.cost}</span>${btn}</div></article>`;
  }).join("");
}
$("#shopGrid").addEventListener("click", async e => {
  const b = e.target.closest("[data-redeem]"); if (!b) return;
  const r = state.rewards.find(x => x.id === Number(b.dataset.redeem)); if (!r) return;
  const title = tr("rw_" + r.code + "_t", r.title);
  openModal(t("redeemTitle"), `<p>${t("confirmRedeem", { cost: r.cost, title: safe(title) })}</p>`, async () => {
    const res = await api(`/api/rewards/${r.id}/redeem`, { method: "POST" });
    if (!res.ok) return res;
    setTimeout(() => {
      openModal(t("redeemed"), `<div class="codebox"><span style="font-size:42px">${REWARD_ICON[r.code] || "🎁"}</span><br><code>${safe(res.data.code)}</code><p class="muted small">${t("redeemShow")}</p></div>`, null, { hideOk: true });
      celebrate(36, null, true);
    }, 50);
    refresh();
    return res;
  }, { okText: t("redeem") + ` · ${r.cost}` });
});

/* =================== Күнделікті ойын: қоқысты дұрыс сұрыпта =================== */
const BINS = ["plastic", "paper", "glass", "organic", "hazardous"];
const GAME_EMOJI = { 1: "🧴", 2: "🥛", 3: "🛍️", 4: "📰", 5: "📦", 6: "🥚", 7: "🫙", 8: "🍾", 9: "🍎", 10: "🍌", 11: "☕", 12: "🔋", 13: "💡", 14: "🌡️", 15: "📓", 16: "🍯" };
const binBtn = (b, i) => `<button type="button" data-bin="${b}" style="--b:var(--${b})"><span class="bin b-${b}"></span>${t("bin_" + b)}<kbd>${i + 1}</kbd></button>`;

function renderBinGuide() {
  $("#binGuide").innerHTML = BINS.map(b => `<li><span class="bin b-${b}"></span><div><b>${t("bin_" + b)}</b>${t("binDesc_" + b)}</div></li>`).join("");
}
function showGamePane(name) { ["#gameIntro", "#gamePlay", "#gameResult"].forEach(id => $(id).classList.toggle("hidden", id !== name)); }

function renderGameIdle() {
  renderBinGuide();
  if (state.game && state.game.playing) return;          // ойын жүріп жатса - тиіспейміз
  if (state.game && state.game.result) return;            // нәтиже көрсетіліп тұр
  showGamePane("#gameIntro");
  const btn = $("#gameStart"), msg = $("#gameMsg");
  msg.className = "formmsg";
  if (!state.user) { btn.textContent = t("gameLogin"); msg.textContent = ""; return; }
  if (state.wallet && state.wallet.game_played_today) { btn.textContent = t("gameShowResult"); msg.textContent = t("gamePlayed"); return; }
  btn.textContent = t("gameStart"); msg.textContent = "";
}

$("#gameStart").addEventListener("click", async e => {
  if (!state.user) { openAuth("signup"); return; }
  const res = await busy(e.currentTarget, () => api("/api/game/start", { method: "POST" }));
  if (!res.ok) return showError(res, $("#gameMsg"));
  if (res.data.finished) { $("#gameMsg").textContent = t("gamePlayedScore", { score: res.data.score, total: res.data.items.length }); return; }
  state.game = { round: res.data, idx: 0, answers: {}, playing: true, result: null };
  showGamePane("#gamePlay"); renderGameStep();
});

function renderGameStep() {
  const g = state.game, items = g.round.items, id = items[g.idx];
  $("#gameDots").innerHTML = items.map((_, i) => `<i class="${i < g.idx ? "ok" : i === g.idx ? "cur" : ""}"></i>`).join("");
  $("#gameCount").textContent = `${g.idx + 1} / ${items.length}`;
  $("#gameItem").innerHTML = `<span class="gi-emoji">${GAME_EMOJI[id] || "❔"}</span><b>${t("gi_" + id)}</b>`;
  $("#gameItem").style.animation = "none"; void $("#gameItem").offsetWidth; $("#gameItem").style.animation = "";
  $("#gameBins").innerHTML = BINS.map(binBtn).join("");
}
async function chooseBin(bin) {
  const g = state.game; if (!g || !g.playing) return;
  const id = g.round.items[g.idx];
  g.answers[id] = bin;
  $(`#gameBins [data-bin="${bin}"]`).classList.add("right");   // таңдауды белгілеу (дұрысын сервер айтады)
  g.idx++;
  if (g.idx < g.round.items.length) { setTimeout(renderGameStep, 180); return; }
  g.playing = false;
  const res = await api("/api/game/submit", { body: { answers: g.answers } });
  if (!res.ok) { state.game = null; showGamePane("#gameIntro"); return showError(res, $("#gameMsg")); }
  g.result = res.data; renderGameResult(res.data);
  if (res.data.coins) celebrate(30, null, true);
  refresh();
}
$("#gameBins").addEventListener("click", e => { const b = e.target.closest("[data-bin]"); if (b) chooseBin(b.dataset.bin); });
document.addEventListener("keydown", e => {
  if (!state.game || !state.game.playing || e.target.matches("input,textarea,select")) return;
  const n = Number(e.key); if (n >= 1 && n <= 5) chooseBin(BINS[n - 1]);
});
function renderGameResult(r) {
  showGamePane("#gameResult");
  const mood = r.score === r.total ? "gamePerfect" : r.score >= r.total * .6 ? "gameGood" : "gameTry";
  $("#gameResult").innerHTML = `<div class="score">${r.score}<small>/${r.total}</small></div><p>${t(mood)}</p>
    ${r.coins ? `<span class="won"><i class="coin"></i>${t("coinsGot", { n: r.coins })}</span>` : ""}
    <ul class="res-list">${r.results.map(x => `<li class="${x.ok ? "ok" : "bad"}"><span class="gi">${GAME_EMOJI[x.item_id] || ""}</span><div>${t("gi_" + x.item_id)}<small>${x.ok ? t("bin_" + x.correct) : t("gameWasRight", { bin: t("bin_" + x.correct) })}</small></div><span class="mark">${x.ok ? "✓" : "✗"}</span></li>`).join("")}</ul>
    <p class="muted small" style="margin-top:14px">${t("gameTomorrow")}</p>`;
}

/* ---------------- Admin:submissions, events & users ---------------- */
function renderAdminDashboard() {
  const rBody = $("#adminReportRows"), eBody = $("#adminEventRows");
  if (rBody) {
    rBody.innerHTML = state.reports.length
      ? state.reports.map(r => `<tr>
          <td>${r.id}</td>
          <td><b>${safe(r.title)}</b></td>
          <td>${safe(categoryLabel(r.category))}</td>
          <td>${safe(r.city)}</td>
          <td><span class="badge st st-${r.status.replace(" ", "")}">${safe(statusLabel(r.status))}</span></td>
          <td>${safe(fmtDate(r.created_at))}</td>
          <td><button class="chip danger" type="button" data-admin-del-report="${r.id}" ${r.status === "In Progress" ? "disabled" : ""}>${t("del")}</button></td>
        </tr>`).join("")
      : `<tr><td colspan="7" class="muted">${t("noReports")}</td></tr>`;
  }
  if (eBody) {
    eBody.innerHTML = state.events.length
      ? state.events.map(ev => `<tr>
          <td>${ev.id}</td>
          <td><b>${safe(ev.title)}</b></td>
          <td>${safe(ev.city)}</td>
          <td>${safe(fmtDate(ev.event_date))}</td>
          <td>${ev.registered_count} / ${ev.capacity}</td>
          <td><button class="chip danger" type="button" data-admin-del-event="${ev.id}">${t("del")}</button></td>
        </tr>`).join("")
      : `<tr><td colspan="6" class="muted">${t("noEvents")}</td></tr>`;
  }
}
$("#adminReportRows")?.addEventListener("click", async e => {
  const btn = e.target.closest("button[data-admin-del-report]"); if (!btn) return;
  if (!confirm(t("confirmDelete"))) return;
  const res = await busy(btn, () => api(`/api/reports/${btn.dataset.adminDelReport}`, { method: "DELETE" }));
  if (!res.ok) return showError(res);
  toast(t("deleted")); return refresh();
});
$("#adminEventRows")?.addEventListener("click", async e => {
  const btn = e.target.closest("button[data-admin-del-event]"); if (!btn) return;
  if (!confirm(t("confirmDelete"))) return;
  const res = await busy(btn, () => api(`/api/events/${btn.dataset.adminDelEvent}`, { method: "DELETE" }));
  if (!res.ok) return showError(res);
  toast(t("deleted")); return refresh();
});
$("#adminEventForm")?.addEventListener("submit", async e => {
  e.preventDefault();
  const form = e.target, msg = $("#adminEventMsg"); msg.textContent = "";
  if (!form.reportValidity()) return;
  const f = formData(form); f.capacity = Number(f.capacity);
  const res = await busy(form.querySelector("[type=submit]"), () => api("/api/events", { body: f }));
  if (!res.ok) return showError(res, msg);
  okMsg(msg, t("eventCreated")); form.reset();
  form.city.value = "Almaty"; form.country.value = "Kazakhstan"; form.capacity.value = "20";
  return refresh();
});

async function loadUsers() {
  const res = await api("/api/users");
  if (!res.ok) { $("#userRows").innerHTML = `<tr><td colspan="5" class="err">${safe(res.error)}</td></tr>`; return; }
  $("#userRows").innerHTML = res.data.map(u => `<tr><td>${u.id}</td><td><b>${safe(u.username)}</b>${u.id === state.user.id ? ` <span class="muted">(${t("you")})</span>` : ""}</td><td>${safe(u.email)}</td>
    <td><select data-user="${u.id}" ${u.id === state.user.id ? "disabled" : ""}><option value="user" ${u.role === "user" ? "selected" : ""}>user</option><option value="admin" ${u.role === "admin" ? "selected" : ""}>admin</option></select></td><td>${safe(fmtDate(u.created_at))}</td></tr>`).join("");
}
$("#userRows").addEventListener("change", async e => {
  const sel = e.target.closest("select[data-user]"); if (!sel) return;
  sel.disabled = true;
  const res = await api(`/api/users/${sel.dataset.user}/role`, { method: "PATCH", body: { role: sel.value } });
  sel.disabled = false;
  if (!res.ok) { showError(res); return loadUsers(); }
  toast(t("roleChanged"));
});

/* Бөлім экранға кіргенде жұмсақ пайда болады */
if ("IntersectionObserver" in window) {
  const io = new IntersectionObserver(es => es.forEach(en => { if (en.isIntersecting) { en.target.classList.add("in"); io.unobserve(en.target); } }), { threshold: 0.08 });
  $$(".section, .columns, .bottom-cta").forEach(el => { el.classList.add("reveal"); io.observe(el); });
}

/* Бэкенд бөлек доменде болса, "Developer API" сілтемесі сол доменге бағытталады */
if (API_BASE) $("#apiDocsLink").href = API_BASE + "/docs";
setLanguage();

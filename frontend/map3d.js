/* EcoPulse 3D картасы (MapLibre GL JS + OpenFreeMap векторлық тайлдары, API кілт керек емес).
 *
 *  Қабаттар:
 *   - 3d-buildings   : OSM ғимараттары нақты биіктігімен (render_height)
 *   - report-cols    : әр хабарлама = алтыбұрышты "баған"; биіктігі = priority, түсі = статус
 *   - report-glow    : бағанның жердегі жарқылы, report-dots: алыстан көрінетін нүкте
 *   - report-heat    : ластану жылу картасы (салмағы = severity)
 *   - hotspot-ring   : ~1 км ошақтар (бэкенд /api/stats/insights есептейді)
 *   - events         : HTML маркерлер (пульсацияланатын сақина)
 *
 *  app.js тек осы объектіні қолданады: EcoMap.init / setData / flyTo / setPick / ...
 *  MapLibre жүктелмесе (CDN жоқ, WebGL жоқ) - сайт картасыз жұмыс істей береді.
 */
(function () {
  const STYLE = "https://tiles.openfreemap.org/styles/dark";
  const HOME = { center: [76.915, 43.236], zoom: 12.4, pitch: 58, bearing: -18 };
  const STATUS_COLOR = { "Open": "#ff6a4d", "In Progress": "#ffc53d", "Resolved": "#43e5a0" };
  const reduceMotion = window.matchMedia && matchMedia("(prefers-reduced-motion: reduce)").matches;

  let map = null, ready = false, is3D = true, orbiting = false, orbitFrame = 0, lastTs = 0;
  let pending = null, eventMarkers = [], pickMarker = null, userMarker = null, popup = null;
  const vis = { buildings: true, columns: true, heat: false, hotspots: true, events: true };
  const handlers = { pick: null, report: null };

  /* Нүктенің айналасында алтыбұрыш (метрмен) -> fill-extrusion үшін полигон */
  function hexagon(lng, lat, r) {
    const kx = 111320 * Math.cos(lat * Math.PI / 180), ky = 110540, ring = [];
    for (let i = 0; i <= 6; i++) {
      const a = Math.PI / 3 * i + Math.PI / 6;
      ring.push([lng + r * Math.cos(a) / kx, lat + r * Math.sin(a) / ky]);
    }
    return [ring];
  }

  function reportFeatures(reports) {
    const pts = [], cols = [];
    reports.forEach(r => {
      if (r.lat == null || r.lng == null) return;
      const props = {
        id: r.id, title: r.title, status: r.status, category: r.category,
        severity: r.severity || 2, confirmations: r.confirmations || 0,
        priority: r.priority || 0, color: STATUS_COLOR[r.status] || "#999",
        // шешілгендер аласа "пень" болып қалады - тарих көрінеді, бірақ назар аудартпайды
        height: r.status === "Resolved" ? 25 : 70 + (r.priority || 20) * 6,
      };
      pts.push({ type: "Feature", properties: props, geometry: { type: "Point", coordinates: [r.lng, r.lat] } });
      cols.push({ type: "Feature", properties: props, geometry: { type: "Polygon", coordinates: hexagon(r.lng, r.lat, 38 + (r.severity || 2) * 4) } });
    });
    return { pts: { type: "FeatureCollection", features: pts }, cols: { type: "FeatureCollection", features: cols } };
  }

  function hotspotFeatures(hs) {
    return { type: "FeatureCollection", features: (hs || []).map((h, i) => ({
      type: "Feature", properties: { rank: i + 1, count: h.count, sev: h.severity_sum },
      geometry: { type: "Point", coordinates: [h.lng, h.lat] } })) };
  }

  function firstSymbolLayer() {
    const layers = map.getStyle().layers || [];
    const l = layers.find(x => x.type === "symbol");
    return l ? l.id : undefined;
  }

  function addLayers() {
    const before = firstSymbolLayer();
    map.addSource("ofm", { type: "vector", url: "https://tiles.openfreemap.org/planet" });
    map.addLayer({
      id: "3d-buildings", source: "ofm", "source-layer": "building", type: "fill-extrusion", minzoom: 12.5,
      filter: ["!=", ["get", "hide_3d"], true],
      paint: {
        "fill-extrusion-color": ["interpolate", ["linear"], ["coalesce", ["get", "render_height"], 0],
          0, "#0f2a22", 30, "#16392e", 80, "#1e4d3d", 200, "#2b6b54"],
        "fill-extrusion-height": ["interpolate", ["linear"], ["zoom"], 12.5, 0, 14, ["coalesce", ["get", "render_height"], 0]],
        "fill-extrusion-base": ["coalesce", ["get", "render_min_height"], 0],
        "fill-extrusion-opacity": 0.82,
      },
    }, before);

    map.addSource("reports", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("report-cols", { type: "geojson", data: { type: "FeatureCollection", features: [] } });
    map.addSource("hotspots", { type: "geojson", data: { type: "FeatureCollection", features: [] } });

    map.addLayer({ id: "report-heat", type: "heatmap", source: "reports", layout: { visibility: "none" },
      paint: {
        "heatmap-weight": ["/", ["get", "severity"], 5],
        "heatmap-intensity": ["interpolate", ["linear"], ["zoom"], 10, 1, 15, 2.2],
        "heatmap-radius": ["interpolate", ["linear"], ["zoom"], 10, 25, 15, 70],
        "heatmap-opacity": 0.75,
        "heatmap-color": ["interpolate", ["linear"], ["heatmap-density"],
          0, "rgba(0,0,0,0)", 0.2, "rgba(67,229,160,.35)", 0.45, "#c8f560", 0.7, "#ffc53d", 1, "#ff6a4d"],
      } });
    map.addLayer({ id: "hotspot-ring", type: "circle", source: "hotspots",
      paint: {
        "circle-radius": ["interpolate", ["exponential", 2], ["zoom"], 10, 5, 16, 320],
        "circle-color": "rgba(255,106,77,0.07)",
        "circle-stroke-color": "rgba(255,106,77,0.55)", "circle-stroke-width": 1.5,
        "circle-pitch-alignment": "map",
      } });
    map.addLayer({ id: "report-glow", type: "circle", source: "reports",
      paint: {
        "circle-radius": ["interpolate", ["linear"], ["zoom"], 10, 6, 16, 46],
        "circle-color": ["get", "color"], "circle-blur": 1, "circle-opacity": 0.55,
        "circle-pitch-alignment": "map",
      } });
    map.addLayer({ id: "report-cols", type: "fill-extrusion", source: "report-cols",
      paint: {
        "fill-extrusion-color": ["get", "color"],
        "fill-extrusion-height": ["get", "height"],
        "fill-extrusion-base": 0,
        "fill-extrusion-opacity": 0.9,
      } });
    map.addLayer({ id: "report-dots", type: "circle", source: "reports", maxzoom: 13.2,
      paint: {
        "circle-radius": ["+", 3, ["get", "severity"]],
        "circle-color": ["get", "color"],
        "circle-stroke-color": "#050d0a", "circle-stroke-width": 1.5,
      } });

    ["report-cols", "report-dots"].forEach(id => {
      map.on("mouseenter", id, () => { map.getCanvas().style.cursor = "pointer"; });
      map.on("mouseleave", id, () => { map.getCanvas().style.cursor = ""; });
    });
  }

  function popupHtml(p) {
    const T = window.t || (k => k), S = window.safe || (x => x);
    return `<div class="mp"><span class="mp-st" style="--c:${p.color}">${S(T(statusKey(p.status)))}</span>
      <b>${S(p.title)}</b><div class="mp-row"><span>${S(T("cat_" + catKey(p.category)))}</span><span>${S(T("sevShort"))} ${p.severity}/5</span><span>+${p.confirmations}</span></div>
      <button type="button" class="mp-btn" data-report="${p.id}">${S(T("openCard"))} →</button></div>`;
  }
  const statusKey = s => ({ "Open": "st_Open", "In Progress": "st_InProgress", "Resolved": "st_Resolved" }[s] || s);
  const catKey = c => (c === "Green space" ? "Green" : c);

  function onClick(e) {
    const hits = map.queryRenderedFeatures(e.point, { layers: ["report-cols", "report-dots"].filter(l => map.getLayer(l)) });
    if (hits.length) {
      const p = hits[0].properties;
      if (popup) popup.remove();
      popup = new maplibregl.Popup({ offset: 14, closeButton: false, className: "eco-popup", maxWidth: "280px" })
        .setLngLat(e.lngLat).setHTML(popupHtml(p)).addTo(map);
      return;
    }
    if (handlers.pick) handlers.pick(e.lngLat.lat, e.lngLat.lng);
  }

  function stopOrbit() {
    orbiting = false; cancelAnimationFrame(orbitFrame);
    document.getElementById("orbitToggle")?.classList.remove("on");
  }
  function orbitStep(ts) {
    if (!orbiting) return;
    if (lastTs) map.setBearing(map.getBearing() + (ts - lastTs) * 0.004);
    lastTs = ts; orbitFrame = requestAnimationFrame(orbitStep);
  }

  function applyData() {
    if (!ready || !pending) return;
    const { reports, events, hotspots } = pending;
    const f = reportFeatures(reports || []);
    map.getSource("reports").setData(f.pts);
    map.getSource("report-cols").setData(f.cols);
    map.getSource("hotspots").setData(hotspotFeatures(hotspots));
    eventMarkers.forEach(m => m.remove()); eventMarkers = [];
    (events || []).forEach(ev => {
      if (ev.lat == null || ev.lng == null) return;
      const el = document.createElement("div");
      el.className = "ev-marker" + (vis.events ? "" : " hidden");
      el.innerHTML = '<i></i><span><svg viewBox="0 0 24 24" width="15" height="15"><path d="M12 21v-7M12 14c-5 0-8-3-8-8 5 0 8 3 8 8zM12 12c0-5 3-8 8-8 0 5-3 8-8 8z" fill="#5ab8ff"/></svg></span>';
      const S = window.safe || (x => x);
      const m = new maplibregl.Marker({ element: el }).setLngLat([ev.lng, ev.lat])
        .setPopup(new maplibregl.Popup({ offset: 18, closeButton: false, className: "eco-popup" })
          .setHTML(`<div class="mp"><span class="mp-st" style="--c:#5ab8ff">${S(window.fmtDate ? fmtDate(ev.event_date) : ev.event_date)}</span><b>${S(ev.title)}</b><div class="mp-row"><span>${S(ev.city)}</span><span>${ev.spots_left}/${ev.capacity}</span></div></div>`))
        .addTo(map);
      eventMarkers.push(m);
    });
  }

  function setVisibility(layer, on) {
    vis[layer] = on;
    if (!ready) return;
    const set = (id, v) => map.getLayer(id) && map.setLayoutProperty(id, "visibility", v ? "visible" : "none");
    if (layer === "buildings") set("3d-buildings", on && is3D);
    if (layer === "columns") { set("report-cols", on); set("report-glow", on); set("report-dots", on); }
    if (layer === "heat") set("report-heat", on);
    if (layer === "hotspots") set("hotspot-ring", on);
    if (layer === "events") eventMarkers.forEach(m => m.getElement().classList.toggle("hidden", !on));
  }

  function htmlMarker(cls, lat, lng, old) {
    if (old) { old.setLngLat([lng, lat]); return old; }
    const el = document.createElement("div"); el.className = cls; el.innerHTML = "<i></i>";
    return new maplibregl.Marker({ element: el }).setLngLat([lng, lat]).addTo(map);
  }

  window.EcoMap = {
    get ready() { return ready; },
    init(container) {
      const fail = () => { document.getElementById("mapFallback")?.classList.remove("hidden"); };
      if (!window.maplibregl || (maplibregl.supported && !maplibregl.supported())) { fail(); return false; }
      try {
        map = new maplibregl.Map({ container, style: STYLE, ...HOME, antialias: true, maxPitch: 75,
                                   attributionControl: { compact: true } });
      } catch (e) { console.warn("[map]", e); fail(); return false; }
      map.addControl(new maplibregl.NavigationControl({ visualizePitch: true }), "bottom-right");
      map.on("load", () => {
        addLayers(); ready = true;
        Object.keys(vis).forEach(k => setVisibility(k, vis[k]));
        applyData();
        if (!reduceMotion) this.orbit(true);
      });
      map.on("click", onClick);
      ["mousedown", "touchstart", "wheel"].forEach(ev => map.on(ev, stopOrbit));
      map.on("error", e => console.warn("[map]", e && e.error ? e.error.message : e));
      // popup ішіндегі "Карточканы ашу" батырмасы
      container.addEventListener("click", e => {
        const b = e.target.closest("[data-report]");
        if (b && handlers.report) handlers.report(Number(b.dataset.report));
      });
      return true;
    },
    setData(data) { pending = data; applyData(); },
    onPick(fn) { handlers.pick = fn; },
    onReport(fn) { handlers.report = fn; },
    flyTo(lat, lng, zoom = 16) {
      if (!ready) return; stopOrbit();
      map.flyTo({ center: [lng, lat], zoom, pitch: is3D ? 62 : 0, bearing: map.getBearing() + 35, speed: 0.9, curve: 1.5 });
    },
    setPick(lat, lng) { if (ready) pickMarker = htmlMarker("pick-marker", lat, lng, pickMarker); },
    clearPick() { if (pickMarker) { pickMarker.remove(); pickMarker = null; } },
    setUser(lat, lng) { if (ready) userMarker = htmlMarker("user-marker", lat, lng, userMarker); },
    toggleLayer: setVisibility,
    set3D(on) {
      is3D = on; if (!ready) return;
      setVisibility("buildings", vis.buildings);
      map.easeTo({ pitch: on ? 58 : 0, bearing: on ? map.getBearing() : 0, duration: 900 });
    },
    get is3D() { return is3D; },
    orbit(on) {
      if (!ready) return;
      if (on && !orbiting) { orbiting = true; lastTs = 0; orbitFrame = requestAnimationFrame(orbitStep);
                             document.getElementById("orbitToggle")?.classList.add("on"); }
      else if (!on) stopOrbit();
    },
    get orbiting() { return orbiting; },
    reset() { if (!ready) return; stopOrbit(); map.flyTo({ ...HOME, pitch: is3D ? HOME.pitch : 0, speed: 0.8 }); },
    resize() { if (map) map.resize(); },
  };
})();

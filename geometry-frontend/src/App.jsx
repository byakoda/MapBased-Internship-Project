import React, { useEffect, useMemo, useRef, useState } from "react";
import "ol/ol.css";
import Map from "ol/Map";
import View from "ol/View";
import TileLayer from "ol/layer/Tile";
import OSM from "ol/source/OSM";
import XYZ from "ol/source/XYZ";
import VectorLayer from "ol/layer/Vector";
import VectorSource from "ol/source/Vector";
import Feature from "ol/Feature";
import Overlay from "ol/Overlay";
import Draw from "ol/interaction/Draw";
import Translate from "ol/interaction/Translate";
import Modify from "ol/interaction/Modify";
import Select from "ol/interaction/Select";
import Snap from "ol/interaction/Snap";
import { pointerMove } from "ol/events/condition";
import { fromLonLat, toLonLat } from "ol/proj";
import WKT from "ol/format/WKT";
import { Style, Circle as CircleStyle, Fill, Stroke } from "ol/style";
import { getCenter as getExtentCenter } from "ol/extent";

/* ---------------- Global error overlay ---------------- */
function useGlobalError() {
  const [err, setErr] = useState(null);
  useEffect(() => {
    const onError = (e) => setErr(e?.error?.message || e?.message || String(e));
    const onRej = (e) => setErr(e?.reason?.message || String(e?.reason));
    window.addEventListener("error", onError);
    window.addEventListener("unhandledrejection", onRej);
    return () => {
      window.removeEventListener("error", onError);
      window.removeEventListener("unhandledrejection", onRej);
    };
  }, []);
  return [err, () => setErr(null)];
}

/* ---------------- API helpers ---------------- */
const API_BASE = import.meta.env.VITE_API_BASE ?? "http://localhost:5041";
const API_PREFIX = "/api/geometry";

async function safeFetch(url, init) {
  const r = await fetch(url, init);
  const text = await r.text();
  let data = null;
  try { data = text ? JSON.parse(text) : null; } catch { data = text || null; }
  if (!r.ok) {
    const msg = (data && (data.message || data.error)) || text || r.statusText;
    throw new Error(msg);
  }
  return data;
}
const apiGet    = (p)    => safeFetch(`${API_BASE}${API_PREFIX}${p}`);
const apiPost   = (p, b) => safeFetch(`${API_BASE}${API_PREFIX}${p}`, { method:"POST", headers:{ "Content-Type":"application/json" }, body:JSON.stringify(b) });
const apiPut    = (p, b) => safeFetch(`${API_BASE}${API_PREFIX}${p}`, { method:"PUT",  headers:{ "Content-Type":"application/json" }, body:JSON.stringify(b) });
const apiDelete = (p)    => safeFetch(`${API_BASE}${API_PREFIX}${p}`, { method:"DELETE" });
const unwrapData = (j) => (j && typeof j === "object" && "data" in j ? j.data : j);

/* ---------------- Styles (neon) ---------------- */
const pointGlowStyle = new Style({ image: new CircleStyle({ radius: 11, fill: new Fill({ color: "rgba(31,119,180,0.28)" }) }) });
const pointStyle     = new Style({ image: new CircleStyle({ radius: 6,  fill: new Fill({ color: "#1f77b4" }), stroke: new Stroke({ color: "white", width: 2 }) }) });

const lineGlowStyle  = new Style({ stroke: new Stroke({ color: "rgba(0,224,255,0.30)", width: 6, lineCap: "round" }) });
const lineStyle      = new Style({ stroke: new Stroke({ color: "#00e0ff", width: 3.2, lineCap: "round" }) });

const polygonGlowStyle = new Style({ stroke: new Stroke({ color: "rgba(255,45,149,0.35)", width: 5 }) });
const polygonStyle     = new Style({ stroke: new Stroke({ color: "#ff2d95", width: 2.2 }), fill: new Fill({ color: "rgba(255,45,149,0.25)" }) });

const styleFn = (f) => {
  const t = f.getGeometry().getType();
  if (t === "Point")      return [pointGlowStyle, pointStyle];
  if (t === "LineString") return [lineGlowStyle,  lineStyle];
  if (t === "Polygon")    return [polygonGlowStyle, polygonStyle];
  return pointStyle;
};

/* ---------------- Animated hover styles ---------------- */
const hPointGlow = new Style({ image: new CircleStyle({ radius: 12, fill: new Fill({ color: "rgba(255,255,255,.35)" }) }) });
const hPointCore = new Style({ image: new CircleStyle({ radius: 7,  fill: new Fill({ color: "#1f77b4" }), stroke: new Stroke({ color: "white", width: 2 }) }) });
const hLineGlow  = new Style({ stroke: new Stroke({ color: "rgba(255,255,255,.55)", width: 6, lineCap: "round" }) });
const hLineCore  = new Style({ stroke: new Stroke({ color: "#00e0ff", width: 3.5, lineCap: "round" }) });
const hPolyGlow  = new Style({ stroke: new Stroke({ color: "rgba(255,255,255,.50)", width: 3 }) });
const hPolyCore  = new Style({ stroke: new Stroke({ color: "#ff2d95", width: 2.4 }), fill: new Fill({ color: "rgba(255,45,149,.20)" }) });

const hoverStyleFn = (f) => {
  const t = f.getGeometry().getType();
  if (t === "Point")      return [hPointGlow, hPointCore];
  if (t === "LineString") return [hLineGlow,  hLineCore];
  if (t === "Polygon")    return [hPolyGlow,  hPolyCore];
  return undefined;
};
const hoverAnimRef = { raf: null, type: null };
function startHoverAnim(type, map) {
  stopHoverAnim(map);
  hoverAnimRef.type = type;
  const t0 = performance.now();
  function tick(t) {
    const s = (Math.sin(((t - t0) / 520) * 2 * Math.PI) + 1) / 2;
    if (type === "Point") {
      hPointCore.getImage().setRadius(7 + s * 2.2);
      hPointGlow.getImage().setRadius(12 + s * 5.0);
    } else if (type === "LineString") {
      hLineCore.getStroke().setWidth(3.5 + s * 1.4);
      hLineGlow.getStroke().setWidth(6 + s * 3.0);
    } else if (type === "Polygon") {
      hPolyCore.getStroke().setWidth(2.4 + s * 1.0);
      hPolyGlow.getStroke().setWidth(3 + s * 2.0);
      const alpha = 0.20 + s * 0.18;
      hPolyCore.getFill().setColor(`rgba(255,45,149,${alpha.toFixed(3)})`);
    }
    map && map.render();
    hoverAnimRef.raf = requestAnimationFrame(tick);
  }
  hoverAnimRef.raf = requestAnimationFrame(tick);
}
function stopHoverAnim(map) {
  if (hoverAnimRef.raf) cancelAnimationFrame(hoverAnimRef.raf);
  hoverAnimRef.raf = null;
  if (hoverAnimRef.type === "Point")   { hPointCore.getImage().setRadius(7);  hPointGlow.getImage().setRadius(12); }
  if (hoverAnimRef.type === "LineString") { hLineCore.getStroke().setWidth(3.5); hLineGlow.getStroke().setWidth(6); }
  if (hoverAnimRef.type === "Polygon"){ hPolyCore.getStroke().setWidth(2.4); hPolyGlow.getStroke().setWidth(3); hPolyCore.getFill().setColor("rgba(255,45,149,.20)"); }
  hoverAnimRef.type = null;
  map && map.render();
}

/* ---------------- Segmented control ---------------- */
function Seg({ options, activeIndex, onChange, className }) {
  const wrapRef = useRef(null);
  const [slider, setSlider] = useState({ w: 0, x: 0 });
  const recalc = () => {
    const wrap = wrapRef.current; if (!wrap) return;
    const btns = wrap.querySelectorAll("button");
    const btn = btns[activeIndex]; if (!btn) return;
    const r = btn.getBoundingClientRect(); const pr = wrap.getBoundingClientRect();
    setSlider({ w: r.width, x: r.left - pr.left });
  };
  useEffect(() => { recalc(); }, [activeIndex, options.length]);
  useEffect(() => { const on = () => recalc(); window.addEventListener("resize", on); return () => window.removeEventListener("resize", on); }, []);
  return (
    <div className={`seg ${className ?? ""}`} ref={wrapRef}>
      <div className="seg-slider" style={{ width: slider.w, transform: `translateX(${slider.x}px)` }} />
      {options.map((opt, i) => (
        <div key={opt.value} className="tooltip">
          <button 
            className={`btn toolbtn ${opt.extra ?? ""} ${i === activeIndex ? "active is-active" : ""}`}
            onClick={() => !opt.disabled && onChange(i)} 
            disabled={!!opt.disabled}
          >
            {opt.icon && <span className={`btn-icon icon-${opt.icon}`}></span>}
            {opt.label}
          </button>
          {opt.title && (
            <div className="tooltip-content">
              {opt.title}
            </div>
          )}
        </div>
      ))}
    </div>
  );
}

/* ======================= Point-in-Polygon yardımcıları ======================= */
function ringContainsCoord(ring, coord) {
  const x = coord[0], y = coord[1];
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const xi = ring[i][0], yi = ring[i][1];
    const xj = ring[j][0], yj = ring[j][1];
    const intersects = ((yi > y) !== (yj > y)) &&
      (x < ((xj - xi) * (y - yi)) / (yj - yi) + xi);
    if (intersects) inside = !inside;
  }
  return inside;
}
function polygonRingsContainsCoord(rings, coord) {
  if (!rings || !rings.length) return false;
  if (!ringContainsCoord(rings[0], coord)) return false; // outer
  for (let k = 1; k < rings.length; k++) {
    if (ringContainsCoord(rings[k], coord)) return false; // hole
  }
  return true;
}
function geometryContainsCoord(geom3857, coord) {
  const type = geom3857.getType();
  const coords = geom3857.getCoordinates();
  if (type === "Polygon") {
    return polygonRingsContainsCoord(coords, coord);
  } else if (type === "MultiPolygon") {
    for (const rings of coords) {
      if (polygonRingsContainsCoord(rings, coord)) return true;
    }
    return false;
  }
  return false;
}
function countPointsInGeometry(geom3857, vectorSrc) {
  let n = 0;
  const feats = vectorSrc.getFeatures();
  for (const f of feats) {
    const g = f.getGeometry();
    if (!g || g.getType() !== "Point") continue;
    if (geometryContainsCoord(geom3857, g.getCoordinates())) n++;
  }
  return n;
}

/* ---- EK: Ayrıntılı listeleme + zoom + export yardımcıları ---- */
function listPointsInGeometry(geom3857, vectorSrc) {
  const feats = vectorSrc.getFeatures();
  const out = [];
  for (const f of feats) {
    const g = f.getGeometry();
    if (!g || g.getType() !== "Point") continue;
    if (!geometryContainsCoord(geom3857, g.getCoordinates())) continue;
    const [x, y] = g.getCoordinates();
    const [lon, lat] = toLonLat([x, y]);
    out.push({
      id:   f.get("id") ?? null,
      name: f.get("name") ?? "",
      lat:  +lat.toFixed(6),
      lon:  +lon.toFixed(6),
    });
  }
  out.sort((a, b) => (a.name || "").localeCompare(b.name || "") || (a.id ?? 0) - (b.id ?? 0));
  return out;
}

function flyToPointById(id, map, src, zoom = 17) {
  if (!id || !map || !src) return;
  const feat = src.getFeatures().find(f => f.get("id") === id);
  if (!feat) return;
  const view = map.getView();
  view.animate({ center: feat.getGeometry().getCoordinates(), duration: 400 },
               { zoom: Math.max(view.getZoom() ?? 12, zoom), duration: 500 });
}

function downloadCSV(rows, filename = "polygon_points.csv") {
  const header = "id,name,lat,lon\n";
  const body = rows.map(p => [
    p.id ?? "",
    `"${String(p.name || "").replace(/"/g, '""')}"`,
    p.lat,
    p.lon
  ].join(",")).join("\n");
  const blob = new Blob([header + body], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

function downloadJSON(rows, filename = "polygon_points.json") {
  const blob = new Blob([JSON.stringify(rows, null, 2)], { type: "application/json" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = filename;
  a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 2000);
}

async function copyToClipboard(text) {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    return false;
  }
}

/* -------- Foto galeri helpers (localStorage) -------- */
function photosKey(id) { return `geomphotos:${id}`; }
function loadPhotos(id) {
  if (id == null) return [];
  try { return JSON.parse(localStorage.getItem(photosKey(id)) || "[]"); }
  catch { return []; }
}
function savePhotos(id, arr) {
  if (id == null) return;
  try { localStorage.setItem(photosKey(id), JSON.stringify(arr || [])); } catch {}
}

/* -------- Dosyaları Base64'e çevir -------- */
function fileToDataUrl(file) {
  return new Promise((res, rej) => {
    const fr = new FileReader();
    fr.onload = () => res(fr.result);
    fr.onerror = rej;
    fr.readAsDataURL(file);
  });
}

function useDraggable(handleRef, boxRef) {
  useEffect(() => {
    const handle = handleRef.current, box = boxRef.current;
    if (!handle || !box) return;

    let sx=0, sy=0, bx=0, by=0, dragging=false;

    const down = (e) => {
      dragging = true;
      const r = box.getBoundingClientRect();
      bx = r.left; by = r.top;
      sx = ("touches" in e ? e.touches[0].clientX : e.clientX);
      sy = ("touches" in e ? e.touches[0].clientY : e.clientY);
      document.addEventListener("mousemove", move);
      document.addEventListener("mouseup", up);
      document.addEventListener("touchmove", move, { passive:false });
      document.addEventListener("touchend", up);
      e.preventDefault?.();
    };
    const move = (e) => {
      if (!dragging) return;
      const cx = ("touches" in e ? e.touches[0].clientX : e.clientX);
      const cy = ("touches" in e ? e.touches[0].clientY : e.clientY);
      const dx = cx - sx, dy = cy - sy;
      const vw = window.innerWidth, vh = window.innerHeight;
      const w = box.offsetWidth, h = box.offsetHeight;
      let nx = Math.min(vw - 12, Math.max(12 - w, bx + dx));
      let ny = Math.min(vh - 12, Math.max(12 - h, by + dy));
      box.style.transform = `translate(${nx}px, ${ny}px)`;
      e.preventDefault?.();
    };
    const up = () => {
      dragging = false;
      document.removeEventListener("mousemove", move);
      document.removeEventListener("mouseup", up);
      document.removeEventListener("touchmove", move);
      document.removeEventListener("touchend", up);
    };

    handle.addEventListener("mousedown", down);
    handle.addEventListener("touchstart", down, { passive:false });
    return () => {
      handle.removeEventListener("mousedown", down);
      handle.removeEventListener("touchstart", down);
    };
  }, [handleRef, boxRef]);
}

/* ===================================================== */
export default function App() {
  const [err, clearErr] = useGlobalError();

  const mapRef = useRef(null);
  const vectorSrcRef = useRef(new VectorSource());
  const vectorLayerRef = useRef(null);
  const hoverSelectRef = useRef(null);
  const translateRef = useRef(null);
  const modifyRef = useRef(null);
  const modifyingFeaturesRef = useRef(new Set());

  const overlayRef = useRef(null);
  const popupElRef = useRef(null);
  const drawRef = useRef(null);
  const nameInputRef = useRef(null);
  const wktFmt = useMemo(() => new WKT(), []);
  const popupHeaderRef = useRef(null);
  useDraggable(popupHeaderRef, popupElRef);

  // UI state
  const [mode, setMode] = useState("getall");
  const [geomType, setGeomType] = useState("All");
  const [count, setCount] = useState(0);
  const [toast, setToast] = useState("");
  const [popupOpen, setPopupOpen] = useState(false);
  const [popupGeom, setPopupGeom] = useState("Point");
  const [popupMode, setPopupMode] = useState(null);
  const [formName, setFormName] = useState("");
  const [formDistrict, setFormDistrict] = useState("");
  const [formWkt, setFormWkt] = useState("");
  const [previewId, setPreviewId] = useState(null);
  const [formCategory, setFormCategory] = useState("");
  const [batch, setBatch] = useState([]);
  const [polyPointCount, setPolyPointCount] = useState(null);
  const [polyPoints, setPolyPoints] = useState([]);
  const [lightboxOpen, setLightboxOpen] = useState(false);
  const [lightboxImage, setLightboxImage] = useState("");
  const [lightboxIndex, setLightboxIndex] = useState(0);
  const [theme, setTheme] = useState("dark");

  // Lightbox fonksiyonları
  const openLightbox = (imageSrc) => {
    const index = photos.findIndex(photo => photo === imageSrc);
    setLightboxIndex(index >= 0 ? index : 0);
    setLightboxImage(imageSrc);
    setLightboxOpen(true);
  };

  const closeLightbox = () => {
    setLightboxOpen(false);
    setLightboxImage("");
    setLightboxIndex(0);
    // Popup'ın kapanmasını engellemek için hiçbir şey yapma
  };

  const nextImage = () => {
    if (photos.length > 0) {
      const nextIndex = (lightboxIndex + 1) % photos.length;
      setLightboxIndex(nextIndex);
      setLightboxImage(photos[nextIndex]);
    }
  };

  const prevImage = () => {
    if (photos.length > 0) {
      const prevIndex = lightboxIndex === 0 ? photos.length - 1 : lightboxIndex - 1;
      setLightboxIndex(prevIndex);
      setLightboxImage(photos[prevIndex]);
    }
  };

  // Liste paneli + filtre + GetById inputu
  const [showPanel, setShowPanel] = useState(false);
  const [items, setItems] = useState([]);
  const [filter, setFilter] = useState("");
  const [lookupId, setLookupId] = useState("");

  // Basemap
  const [basemap, setBasemap] = useState("osm");
  const baseLayersRef = useRef({ osm: null, voyager: null, satellite: null });

  // ---- Foto galeri state (Point popup) ----
  const [photos, setPhotos] = useState([]);

  /* -------- Map bootstrap -------- */
  useEffect(() => {
    const osm = new TileLayer({ source: new OSM(), visible: basemap === "osm", zIndex: 0 });
    const voyager = new TileLayer({
      source: new XYZ({
        url: "https://{a-d}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png",
        attributions: "© OpenStreetMap contributors, © CARTO",
        crossOrigin: "anonymous",
        tilePixelRatio: window.devicePixelRatio > 1 ? 2 : 1,
      }),
      visible: basemap === "voyager",
      zIndex: 0,
    });
    const satellite = new TileLayer({
      source: new XYZ({
        url: "https://services.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}",
        attributions: "Tiles © Esri",
        crossOrigin: "anonymous",
      }),
      visible: basemap === "satellite",
      zIndex: 0,
    });
    baseLayersRef.current = { osm, voyager, satellite };

    const vector = new VectorLayer({ source: vectorSrcRef.current, style: styleFn, opacity: 1 });
    vectorLayerRef.current = vector;

    overlayRef.current = new Overlay({
      element: popupElRef.current,
      stopEvent: true,
      autoPan: { animation: { duration: 250 } },
      autoPanMargin: 32, // ⇐ ekle: ekrana sığmıyorsa akıllı kaydır
    });

    const map = new Map({
      target: "map",
      layers: [osm, voyager, satellite, vector],
      overlays: [overlayRef.current],
      view: new View({ center: fromLonLat([35, 39]), zoom: 5 }),
    });
    mapRef.current = map;

    const onResize = () => map.updateSize();
    window.addEventListener("resize", onResize);
    return () => {
      window.removeEventListener("resize", onResize);
      map.setTarget(undefined);
    };
  }, []);

  // basemap toggle
  useEffect(() => {
    const { osm, voyager, satellite } = baseLayersRef.current;
    if (!osm) return;
    osm.setVisible(basemap === "osm");
    voyager.setVisible(basemap === "voyager");
    satellite.setVisible(basemap === "satellite");
  }, [basemap]);

  /* -------- Hover select (getall/update/delete) -------- */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;

    if (hoverSelectRef.current) {
      map.removeInteraction(hoverSelectRef.current);
      hoverSelectRef.current = null;
    }
    if (!(mode === "getall" || mode === "update" || mode === "delete")) {
      stopHoverAnim(map);
      map.getTargetElement()?.style && (map.getTargetElement().style.cursor = "default");
      return;
    }

    const sel = new Select({ condition: pointerMove, hitTolerance: 6, style: hoverStyleFn });
    map.addInteraction(sel);
    hoverSelectRef.current = sel;

    const onSel = (e) => {
      if (e.selected.length) {
        const f = e.selected[0];
        const t = f.getGeometry()?.getType?.();
        if (t) startHoverAnim(t, map);
        map.getTargetElement()?.style && (map.getTargetElement().style.cursor = "pointer");
      }
      if (e.deselected.length && e.selected.length === 0) {
        stopHoverAnim(map);
        map.getTargetElement()?.style && (map.getTargetElement().style.cursor = "default");
      }
    };
    sel.on("select", onSel);

    return () => {
      try { sel.un("select", onSel); } catch {}
      map.removeInteraction(sel);
      hoverSelectRef.current = null;
      stopHoverAnim(map);
      map.getTargetElement()?.style && (map.getTargetElement().style.cursor = "default");
    };
  }, [mode, geomType]);

  /* -------- Translate (Move modunda sürükle-bırak ile taşı) -------- */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;

    if (translateRef.current) {
      try { map.removeInteraction(translateRef.current); } catch {}
      translateRef.current = null;
    }

    if (mode !== "move") return;

    const translate = new Translate({ layers: [vectorLayerRef.current] });

    const onStart = (e) => {
      e.features.forEach(f => {
        try { f.set("__origGeom", f.getGeometry()?.clone()); } catch {}
      });
    };

    const onEnd = async (e) => {
      const tasks = [];
      e.features.forEach(f => {
        const id = f.get("id");
        if (!id) return;
        try {
          const geom = f.getGeometry().clone();
          geom.transform("EPSG:3857", "EPSG:4326");
          const wkt = wktFmt.writeGeometry(geom);
          const name = (f.get("name") || "").toString();
          tasks.push(apiPut(`/update/${id}`, { name, wkt }).catch(err => ({ __error: err })));
        } catch (err) {
          tasks.push(Promise.resolve({ __error: err }));
        }
      });

      if (!tasks.length) return;

      const results = await Promise.all(tasks);
      let hadError = false;
      results.forEach((res, i) => {
        if (res && res.__error) {
          hadError = true;
          const f = e.features.item(i);
          const orig = f && f.get && f.get("__origGeom");
          if (orig) { try { f.setGeometry(orig); } catch {} }
        }
      });

      e.features.forEach(f => { try { f.unset("__origGeom"); } catch {} });

      if (hadError) {
        setToast("Taşıma kaydedilemedi. Geri alındı."); setTimeout(() => setToast(""), 2000);
      } else {
        setToast("Konum güncellendi ✅"); setTimeout(() => setToast(""), 1200);
        loadGeometries(geomType); loadListAll();
      }
    };

    translate.on("translatestart", onStart);
    translate.on("translateend", onEnd);
    map.addInteraction(translate);
    translateRef.current = translate;

    return () => {
      try { translate.un("translatestart", onStart); translate.un("translateend", onEnd); } catch {}
      try { map.removeInteraction(translate); } catch {}
      translateRef.current = null;
    };
  }, [mode, geomType]);

  /* -------- Modify (Edit modunda vertex düzenleme) -------- */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;

    if (modifyRef.current) {
      try { map.removeInteraction(modifyRef.current); } catch {}
      modifyRef.current = null;
    }

    if (mode !== "edit") return;

    const modify = new Modify({ source: vectorSrcRef.current, insertVertexCondition: () => true });

    const onStart = (e) => {
      // e.features olabilir; yoksa hedef feature'ı bulmaya çalış
      const coll = e.features || null;
      if (coll && coll.forEach) {
        coll.forEach(f => {
          try { f.set("__origGeom", f.getGeometry()?.clone()); modifyingFeaturesRef.current.add(f); } catch {}
        });
      }
    };

    const onEnd = async (e) => {
      const coll = (e.features && e.features.getLength && e.features.getLength() ? e.features : null);
      const feats = coll ? coll.getArray ? coll.getArray() : [] : Array.from(modifyingFeaturesRef.current);

      const tasks = [];
      feats.forEach(f => {
        const id = f.get("id");
        if (!id) return;
        try {
          const geom = f.getGeometry().clone();
          geom.transform("EPSG:3857", "EPSG:4326");
          const wkt = wktFmt.writeGeometry(geom);
          const name = (f.get("name") || "").toString();
          tasks.push(apiPut(`/update/${id}`, { name, wkt }).catch(err => ({ __error: err, __feature: f })));
        } catch (err) {
          tasks.push(Promise.resolve({ __error: err, __feature: f }));
        }
      });

      if (!tasks.length) return;

      const results = await Promise.all(tasks);
      let hadError = false;
      results.forEach(res => {
        if (res && res.__error) {
          hadError = true;
          const f = res.__feature;
          const orig = f && f.get && f.get("__origGeom");
          if (orig) { try { f.setGeometry(orig); } catch {} }
        }
      });

      feats.forEach(f => { try { f.unset("__origGeom"); } catch {} });
      modifyingFeaturesRef.current.clear();

      if (hadError) {
        setToast("Düzenleme kaydedilemedi. Geri alındı."); setTimeout(() => setToast(""), 2000);
      } else {
        setToast("Geometri güncellendi ✅"); setTimeout(() => setToast(""), 1200);
        loadGeometries(geomType); loadListAll();
      }
    };

    modify.on("modifystart", onStart);
    modify.on("modifyend", onEnd);
    map.addInteraction(modify);
    modifyRef.current = modify;

    return () => {
      try { modify.un("modifystart", onStart); modify.un("modifyend", onEnd); } catch {}
      try { map.removeInteraction(modify); } catch {}
      modifyRef.current = null;
      modifyingFeaturesRef.current.clear();
    };
  }, [mode, geomType]);

  /* -------- Fade-in helper -------- */
  function fadeInLayer(layer, ms = 300) {
    if (!layer) return;
    layer.setOpacity(0);
    const t0 = performance.now();
    function step(t) { const p = Math.min(1, (t - t0) / ms); layer.setOpacity(p); if (p < 1) requestAnimationFrame(step); }
    requestAnimationFrame(step);
  }

  /* -------- GetAll (All destekli) -------- */
  async function loadGeometries(t) {
    try {
      let items = [];
      if (t === "All") {
        const types = ["Point", "LineString", "Polygon"];
        const res = await Promise.all(types.map(tp => apiGet(`/getall?type=${tp}`)));
        items = res.flatMap((r, idx) => (unwrapData(r) || []).map(x => ({ ...x, __type: ["Point","LineString","Polygon"][idx] })));
      } else {
        items = (unwrapData(await apiGet(`/getall?type=${t}`)) || []).map(x => ({ ...x, __type: t }));
      }
      vectorSrcRef.current.clear();
      const feats = [];
      for (const g of items) {
        try {
          const geom = wktFmt.readGeometry(g.wkt);
          geom.transform("EPSG:4326", "EPSG:3857");
          const f = new Feature({ geometry: geom, name: g.name, id: g.id, type: g.__type, category: g.category });
          feats.push(f);
        } catch {}
      }
      vectorSrcRef.current.addFeatures(feats);
      setCount(feats.length);
      fadeInLayer(vectorLayerRef.current, 260);

      if (feats.length) {
        const extent = vectorSrcRef.current.getExtent();
        if (extent && extent.every(Number.isFinite)) {
          mapRef.current.getView().fit(extent, { padding: [40, 40, 40, 40], duration: 400, maxZoom: 15 });
        }
      }
    } catch (e) {
      console.error(e);
    }
  }

  // Liste için Tüm tipleri çek
  async function loadListAll() {
    const types = ["Point","LineString","Polygon"];
    const res = await Promise.all(types.map(tp => apiGet(`/getall?type=${tp}`)));
    const merged = res.flatMap((r, idx) => {
      const t = types[idx];
      return (unwrapData(r) || []).map(x => ({ id: x.id, name: x.name, wkt: x.wkt, type: t }));
    });
    setItems(merged);
  }

  // Tema değiştirme
  const toggleTheme = () => {
    const newTheme = theme === "dark" ? "light" : "dark";
    setTheme(newTheme);
    document.documentElement.setAttribute("data-theme", newTheme);
    localStorage.setItem("theme", newTheme);
  };

  // İlk açılış
  useEffect(() => { 
    loadGeometries(geomType); 
    loadListAll(); 
    // Tema ayarını yükle
    const savedTheme = localStorage.getItem("theme") || "dark";
    setTheme(savedTheme);
    document.documentElement.setAttribute("data-theme", savedTheme);
  }, []);
  
  useEffect(() => {
    if ((mode === "add" || mode === "addrange") && geomType === "All") { setGeomType("Point"); return; }
    if (mode === "getall" || mode === "update" || mode === "delete" || mode === "move" || mode === "edit") { loadGeometries(geomType); }
  }, [mode, geomType]);

  /* -------- Draw (Add & AddRange) -------- */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    if (drawRef.current) { map.removeInteraction(drawRef.current); drawRef.current = null; }
    if ((mode !== "add" && mode !== "addrange") || geomType === "All") return;

    const draw = new Draw({ source: vectorSrcRef.current, type: geomType });
    const snap = new Snap({ source: vectorSrcRef.current, pixelTolerance: 12 });
    draw.on("drawend", (evt) => {
      // Point için: en yakın LineString'e yapıştır
      if (geomType === "Point") {
        const p = evt.feature.getGeometry();
        const hit = map.forEachFeatureAtPixel(
          map.getPixelFromCoordinate(p.getCoordinates()),
          f => (f.getGeometry()?.getType?.() === "LineString" ? f : null),
          { hitTolerance: 10 }
        );
        if (hit) {
          const line = hit.getGeometry();
          const closest = line.getClosestPoint(p.getCoordinates());
          p.setCoordinates(closest);
        }
      }
      const geom3857 = evt.feature.getGeometry().clone();
      const t = geom3857.getType(); setPopupGeom(t);

      geom3857.transform("EPSG:3857", "EPSG:4326");
      const wkt = wktFmt.writeGeometry(geom3857);
      setFormWkt(wkt); setFormName(""); setFormDistrict(""); setFormCategory("");
      setPreviewId(null);
      setPopupMode(mode); // add | addrange

      const anchor = getAnchorForGeom(evt.feature.getGeometry());
      overlayRef.current.setPosition(anchor);
      setPopupOpen(true);
    });

    map.addInteraction(draw);
    map.addInteraction(snap);
    drawRef.current = draw;

    // LineString yakınında pulse göstermek için
    const onMove = (evt) => {
      if (geomType !== "Point") return;
      const hit = map.forEachFeatureAtPixel(
        evt.pixel,
        f => (f.getGeometry()?.getType?.() === "LineString" ? f : null),
        { hitTolerance: 8 }
      );
      if (hit) {
        startHoverAnim("LineString", map);
        map.getTargetElement()?.style && (map.getTargetElement().style.cursor = "crosshair");
      } else {
        stopHoverAnim(map);
        map.getTargetElement()?.style && (map.getTargetElement().style.cursor = "default");
      }
    };
    map.on("pointermove", onMove);

    return () => {
      try { map.removeInteraction(draw); } catch {}
      try { map.removeInteraction(snap); } catch {}
      try { map.un("pointermove", onMove); } catch {}
      stopHoverAnim(map);
      drawRef.current = null;
    };
  }, [mode, geomType]);

  /* -------- Keyboard (popup açıkken kapalı) -------- */
  useEffect(() => {
    const onKey = (e) => {
      const el = e.target; const tag = el?.tagName;
      const isEditable = el?.isContentEditable || tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT";
      if (popupOpen || isEditable) return;
      if (!drawRef.current) return;
      if (!(mode === "add" || mode === "addrange")) return;
      if (e.key === "Enter")      { e.preventDefault(); drawRef.current.finishDrawing(); }
      else if (e.key === "Escape"){ e.preventDefault(); drawRef.current.abortDrawing(); setPopupOpen(false); }
      else if (e.key === "Backspace" || e.key === "Delete"){ e.preventDefault(); drawRef.current.removeLastPoint(); }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [mode, popupOpen]);

  /* -------- Lightbox Keyboard -------- */
  useEffect(() => {
    const handleKeyDown = (event) => {
      if (lightboxOpen) {
        switch (event.key) {
          case 'Escape':
            closeLightbox();
            break;
          case 'ArrowLeft':
            prevImage();
            break;
          case 'ArrowRight':
            nextImage();
            break;
        }
      }
    };

    if (lightboxOpen) {
      document.addEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'hidden'; // Scroll'u engelle
    } else {
      document.body.style.overflow = 'unset'; // Scroll'u geri aç
    }

    return () => {
      document.removeEventListener('keydown', handleKeyDown);
      document.body.style.overflow = 'unset';
    };
  }, [lightboxOpen, lightboxIndex, photos.length]);

  /* -------- Popup dışına tık + autofocus -------- */
  useEffect(() => {
    const onDown = (e) => { if (popupOpen && popupElRef.current && !popupElRef.current.contains(e.target)) setPopupOpen(false); };
    document.addEventListener("mousedown", onDown);
    if (popupOpen && (popupMode === "add" || popupMode === "addrange")) setTimeout(() => nameInputRef.current?.focus(), 0);
    return () => document.removeEventListener("mousedown", onDown);
  }, [popupOpen, popupMode]);

  /* -------- Map click ripple + feature click -------- */
  useEffect(() => {
    const map = mapRef.current; if (!map) return;
    const getColor = () => {
      const root = getComputedStyle(document.documentElement);
      if (geomType === "Point")      return root.getPropertyValue("--accent-point")?.trim() || "#1f77b4";
      if (geomType === "LineString") return root.getPropertyValue("--accent-line")?.trim() || "#00e0ff";
      if (geomType === "Polygon")    return root.getPropertyValue("--accent-poly")?.trim() || "#ff2d95";
      return "rgba(255,255,255,.8)";
    };
    const onClick = (evt) => {
      // ripple
      const [x, y] = map.getPixelFromCoordinate(evt.coordinate);
      const el = document.createElement("div");
      el.className = "map-ripple";
      el.style.left = `${x}px`; el.style.top = `${y}px`; el.style.borderColor = getColor();
      document.body.appendChild(el);
      el.addEventListener("animationend", () => el.remove());

      // veri tıklandıysa
      if (mode === "getall" || mode === "update" || mode === "delete") {
        const feat = map.forEachFeatureAtPixel(evt.pixel, f => f);
        if (feat) {
          zoomToFeature(feat);
          const g = feat.getGeometry().clone();
          const t = g.getType(); setPopupGeom(t);
          g.transform("EPSG:3857", "EPSG:4326");
          const wkt = wktFmt.writeGeometry(g);
          setFormWkt(wkt);
          setFormName(feat.get("name") || "");
          setFormDistrict(""); setFormCategory(feat.get("category") || "");
          const id = feat.get("id") ?? null;
          setPreviewId(id);

          // Polygon sayımı + liste
          const originalGeom3857 = feat.getGeometry();
          if (originalGeom3857 && (originalGeom3857.getType() === "Polygon" || originalGeom3857.getType() === "MultiPolygon")) {
            const cnt = countPointsInGeometry(originalGeom3857, vectorSrcRef.current);
            setPolyPointCount(cnt);
            const rows = listPointsInGeometry(originalGeom3857, vectorSrcRef.current);
            setPolyPoints(rows);
          } else {
            setPolyPointCount(null);
            setPolyPoints([]);
          }

          // Point ise foto’ları yükle
          if (t === "Point" && id != null) {
            setPhotos(loadPhotos(id));
          } else {
            setPhotos([]);
          }

          setPopupMode(mode === "getall" ? "preview" : mode);
          overlayRef.current.setPosition(getAnchorForGeom(feat.getGeometry()));
          setPopupOpen(true);
        }
      }
    };
    map.on("singleclick", onClick);
    return () => map.un("singleclick", onClick);
  }, [geomType, mode]);

  // Point popup açıkken id değişirse foto’ları senkronla
  useEffect(() => {
    if (popupGeom === "Point" && previewId != null) setPhotos(loadPhotos(previewId));
  }, [popupGeom, previewId]);

  /* -------- Helpers -------- */
  function getAnchorForGeom(geom3857) {
    const type = geom3857.getType();
    if (type === "Point") return geom3857.getCoordinates();
    return getExtentCenter(geom3857.getExtent());
  }
  function wktToType(wkt) {
    try { return wktFmt.readGeometry(wkt).getType(); } catch { return "Unknown"; }
  }

  function zoomToFeature(feat) {
    if (!feat || !mapRef.current) return;
    const view = mapRef.current.getView();
    const geom = feat.getGeometry();
    const type = geom.getType();

    if (type === "Point") {
      const c = geom.getCoordinates();
      const current = view.getZoom() ?? 10;
      const target = Math.max(current, 16);
      view.animate({ center: c, duration: 400 }, { zoom: target, duration: 550 });
    } else {
      const ext = geom.getExtent();
      view.fit(ext, { padding: [48, 48, 48, 48], duration: 600, maxZoom: 12 });
    }
  }

  async function showItemOnMap(item) {
    try {
      const geom = wktFmt.readGeometry(item.wkt);
      geom.transform("EPSG:4326", "EPSG:3857");
      const anchor = getAnchorForGeom(geom);
      mapRef.current.getView().fit(geom.getExtent(), { padding: [40,40,40,40], duration: 400, maxZoom: 17 });

      const t = geom.getType(); setPopupGeom(t);
      setFormWkt(item.wkt);
      setFormName(item.name || "");
      setFormDistrict(""); setFormCategory(item.category || "");
      const id = item.id ?? null;
      setPreviewId(id);

      if (t === "Polygon" || t === "MultiPolygon") {
        const cnt = countPointsInGeometry(geom, vectorSrcRef.current);
        setPolyPointCount(cnt);
        const rows = listPointsInGeometry(geom, vectorSrcRef.current);
        setPolyPoints(rows);
      } else {
        setPolyPointCount(null);
        setPolyPoints([]);
      }

      // Point ise foto’ları yükle
      if (t === "Point" && id != null) {
        setPhotos(loadPhotos(id));
      } else {
        setPhotos([]);
      }

      setPopupMode(mode === "update" ? "update" : mode === "delete" ? "delete" : "preview");
      overlayRef.current.setPosition(anchor);
      setPopupOpen(true);
    } catch (e) {
      setToast(`Gösterilemedi: ${e.message}`); setTimeout(()=>setToast(""),1800);
    }
  }

  async function handleGetById() {
    const id = parseInt(lookupId, 10);
    if (!id) return;
    try {
      const r = await apiGet(`/getbyid/${id}`);
      const data = unwrapData(r);
      if (!data) throw new Error("Kayıt bulunamadı");
      const item = { id: data.id, name: data.name, wkt: data.wkt, type: wktToType(data.wkt) };
      await showItemOnMap(item);
    } catch (e) {
      setToast(`GetById hata: ${e.message}`); setTimeout(()=>setToast(""),2200);
    }
  }

  /* -------- Save / Update / AddRange / Delete -------- */
  async function handleSubmit(e) {
    e.preventDefault();
    const name = formName.trim(), wkt = formWkt.trim();

    if (popupMode === "add") {
      if (!name || !wkt) return;
      const category = (popupGeom === "Point" || popupGeom === "LineString" || popupGeom === "Polygon") ? formCategory.trim() : undefined;
      await apiPost("/add", { name: formDistrict ? `${name} (${formDistrict})` : name, wkt, category });
      setPopupOpen(false); setToast("Kaydedildi ✅"); setTimeout(() => setToast(""), 1600);
      loadGeometries(geomType); loadListAll();
    }
    else if (popupMode === "addrange") {
      if (!name || !wkt) return;
      const item = { name: formDistrict ? `${name} (${formDistrict})` : name, wkt, category: (popupGeom === "Point" || popupGeom === "LineString" || popupGeom === "Polygon") ? formCategory.trim() : undefined };
      setBatch(prev => [...prev, item]);
      setPopupOpen(false); setToast(`Listeye eklendi (${batch.length + 1})`); setTimeout(() => setToast(""), 1300);
    }
    else if (popupMode === "update") {
      if (!previewId) return;
      await apiPut(`/update/${previewId}`, { name, wkt, category: (popupGeom === "Point" || popupGeom === "LineString" || popupGeom === "Polygon") ? formCategory.trim() : undefined });
      setPopupOpen(false); setToast("Güncellendi ✅"); setTimeout(() => setToast(""), 1300);
      loadGeometries(geomType); loadListAll();
    }
  }

  async function sendBatch() {
    if (batch.length === 0) { setToast("Liste boş"); setTimeout(() => setToast(""), 1000); return; }
    try {
      await apiPost("/addrange", batch);
      setBatch([]); setToast("Toplu eklendi ✅"); setTimeout(() => setToast(""), 1500);
      loadGeometries(geomType); loadListAll();
    } catch (e) {
      setToast(`Hata: ${e.message}`); setTimeout(() => setToast(""), 2500);
    }
  }
  const clearBatch = () => setBatch([]);
  async function deleteCurrent() {
    if (!previewId) return;
    await apiDelete(`/delete/${previewId}`);
    setPopupOpen(false); setToast("Silindi 🗑️"); setTimeout(() => setToast(""), 1300);
    loadGeometries(geomType); loadListAll();
  }

  // Toolbar shortcuts
  const finishDrawing = () => { drawRef.current?.finishDrawing(); };
  const undoVertex    = () => { drawRef.current?.removeLastPoint(); };
  const cancelDrawing = () => { drawRef.current?.abortDrawing(); setPopupOpen(false); };

  /* -------- Global pulse (GetAll) -------- */
  const pulseRef = useRef(null);
  useEffect(() => {
    const reduce = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const layer = vectorLayerRef.current;
    const reset = () => {
      pointStyle.getImage().setRadius(6); pointGlowStyle.getImage().setRadius(11);
      lineStyle.getStroke().setWidth(3.2); lineGlowStyle.getStroke().setWidth(6);
      polygonStyle.getStroke().setWidth(2.2); polygonGlowStyle.getStroke().setWidth(5);
      polygonStyle.getFill().setColor("rgba(255,45,149,0.25)");
      layer && layer.changed();
    };
    const pulseThisType = (wanted) => (geomType === "All" || geomType === wanted);

    if (mode === "getall" && !reduce) {
      let start = performance.now();
      function tick(t) {
        const s = (Math.sin((t - start) / 650 * 2 * Math.PI) + 1) / 2;
        if (pulseThisType("Point"))     { pointStyle.getImage().setRadius(6 + s * 3.0);  pointGlowStyle.getImage().setRadius(11 + s * 6.0); }
        else                            { pointStyle.getImage().setRadius(6);            pointGlowStyle.getImage().setRadius(11); }
        if (pulseThisType("LineString")){ lineStyle.getStroke().setWidth(3.2 + s * 1.6); lineGlowStyle.getStroke().setWidth(6 + s * 3.2); }
        else                            { lineStyle.getStroke().setWidth(3.2);           lineGlowStyle.getStroke().setWidth(6); }
        if (pulseThisType("Polygon"))   { polygonStyle.getStroke().setWidth(2.2 + s * 1.2); polygonGlowStyle.getStroke().setWidth(5 + s * 2.4); polygonStyle.getFill().setColor(`rgba(255,45,149,${(0.18 + s * 0.22).toFixed(3)})`); }
        else                            { polygonStyle.getStroke().setWidth(2.2);        polygonGlowStyle.getStroke().setWidth(5); polygonStyle.getFill().setColor("rgba(255,45,149,0.25)"); }
        layer && layer.changed();
        pulseRef.current = requestAnimationFrame(tick);
      }
      pulseRef.current = requestAnimationFrame(tick);
      return () => { cancelAnimationFrame(pulseRef.current); pulseRef.current = null; reset(); };
    } else { reset(); return () => {}; }
  }, [mode, geomType]);

  /* -------- Segmented data -------- */
  const modeOptions = [
    { value: "getall",   label: "Tümünü Getir", title: "Veritabanındaki tüm geometrileri haritada gösterir", extra: "neon-mode" },
    { value: "getbyid",  label: "ID ile Getir", title: "Belirli bir ID'ye sahip geometriyi bulur ve gösterir", extra: "neon-mode" },
    { value: "add",      label: "Yeni Ekle", title: "Haritaya yeni geometri çizip kaydeder", extra: "neon-mode" },
    { value: "addrange", label: "Toplu", title: "Birden fazla geometriyi toplu olarak ekler", extra: "neon-mode" },
    { value: "update",   label: "Düzenle", title: "Mevcut geometrileri günceller", extra: "neon-mode" },
    { value: "move",     label: "Taşı", title: "Geometrileri sürükleyerek konumlarını değiştirir", extra: "neon-mode" },
    { value: "edit",     label: "Düzenle", title: "Geometrilerin şeklini ve köşelerini düzenler", extra: "neon-mode" },
    { value: "delete",   label: "Sil", title: "Seçilen geometrileri kalıcı olarak siler", extra: "neon-mode" },
  ];
  const modeActiveIndex = Math.max(0, modeOptions.findIndex(o => o.value === mode));

  const typeOptions = [
    { value: "All",        label: "Tümü",        disabled: mode === "add" || mode === "addrange", title: "Tüm geometri türlerini gösterir", icon: "all" },
    { value: "Point",      label: "Nokta",      extra: "neon-point", title: "Tek nokta geometrileri (ör. vana, sayaç)", icon: "point" },
    { value: "LineString", label: "Çizgi",       extra: "neon-line", title: "Çizgi geometrileri (ör. boru hattı, yol)", icon: "line" },
    { value: "Polygon",    label: "Alan",    extra: "neon-poly", title: "Alan geometrileri (ör. bina, arsa)", icon: "polygon" },
  ];
  const typeActiveIndex = Math.max(0, typeOptions.findIndex(o => o.value === geomType));
  const typeAccentClass = geomType === "Point" ? "point" : geomType === "LineString" ? "line" : geomType === "Polygon" ? "poly" : "";

  const basemapOptions = [
    { value: "osm", label: "Standart", extra: "bm-osm", title: "OpenStreetMap standart harita görünümü" },
    { value: "voyager", label: "Renkli", extra: "bm-voyager", title: "CartoDB Voyager renkli harita görünümü" },
    { value: "satellite", label: "Uydu", extra: "bm-sat", title: "Uydu görüntüsü harita" },
  ];
  const bmActiveIndex = Math.max(0, basemapOptions.findIndex(o => o.value === basemap));

  const filtered = items.filter(i => {
    if (!filter) return true;
    const q = filter.toLowerCase();
    return String(i.id).includes(q) || (i.name||"").toLowerCase().includes(q) || (i.type||"").toLowerCase().includes(q);
  });

  return (
    <>
      {/* Error overlay */}
      {err && (
        <div style={{ position:"fixed", inset:10, zIndex:2000, background:"rgba(0,0,0,.75)", color:"#fff", padding:16, borderRadius:12 }}>
          <div style={{ fontWeight:700, marginBottom:8 }}>Hata</div>
          <pre style={{ whiteSpace:"pre-wrap", wordBreak:"break-word" }}>{String(err)}</pre>
          <button onClick={clearErr} style={{ marginTop:8, padding:"6px 12px", borderRadius:8 }}>Kapat</button>
        </div>
      )}

      {/* Toolbar */}
      <div className="toolbar">
        <div className="grp">
          <span className="lbl">İşlem</span>
          <Seg options={modeOptions} activeIndex={modeActiveIndex} onChange={(i)=> setMode(modeOptions[i].value)} className="neon-gold" />
        </div>

        <div className="grp">
          <span className="lbl">Geometri Türü</span>
          <Seg options={typeOptions} activeIndex={typeActiveIndex} onChange={(i)=> setGeomType(typeOptions[i].value)} className={`seg-type ${typeAccentClass}`} />
        </div>

        {/* Harita seçimi */}
        <div className="grp">
          <span className="lbl">Harita Görünümü</span>
          <div className="bm-dd">
            <button type="button" className={`bm-trigger ${basemap}`} aria-haspopup="menu" aria-expanded="false" title="Harita görünümü seçin">
              <span className="swatch" />
              <span className="bm-current">{basemap === "osm" ? "Standart" : basemap === "voyager" ? "Renkli" : "Uydu"}</span>
              <span className="chev">▾</span>
            </button>
            <div className="bm-menu" role="menu">
              <button type="button" role="menuitem" className={`bm-item osm ${basemap==="osm"?"active":""}`} onClick={() => setBasemap("osm")} title="OpenStreetMap standart harita görünümü"><span className="swatch"/><span>Standart</span><span className="check">✓</span></button>
              <button type="button" role="menuitem" className={`bm-item voyager ${basemap==="voyager"?"active":""}`} onClick={() => setBasemap("voyager")} title="CartoDB Voyager renkli harita görünümü"><span className="swatch"/><span>Renkli</span><span className="check">✓</span></button>
              <button type="button" role="menuitem" className={`bm-item satellite ${basemap==="satellite"?"active":""}`} onClick={() => setBasemap("satellite")} title="Uydu görüntüsü harita"><span className="swatch"/><span>Uydu</span><span className="check">✓</span></button>
            </div>
          </div>
        </div>

        {(mode === "getall" || mode === "update" || mode === "delete") && (
                  <div className="tooltip">
          <button className="ghost toolbtn" onClick={() => { loadGeometries(geomType); loadListAll(); }}>Yenile</button>
          <div className="tooltip-content">Verileri yeniden yükler</div>
        </div>
        )}

        {mode === "getbyid" && (
          <div className="grp">
            <div className="tooltip">
              <input className="input idbox" placeholder="ID Girin" inputMode="numeric" value={lookupId} onChange={e=>setLookupId(e.target.value)} onKeyDown={e=>{ if(e.key==="Enter") handleGetById(); }} />
              <div className="tooltip-content">Aranacak geometri ID'sini girin</div>
            </div>
            <div className="tooltip">
              <button className="btn-primary toolbtn" onClick={handleGetById}>Getir</button>
              <div className="tooltip-content">Belirtilen ID'ye sahip geometriyi getirir</div>
            </div>
          </div>
        )}

        <div className="tooltip">
          <button className={`ghost toolbtn ${showPanel ? 'is-active' : ''}`} onClick={()=>setShowPanel(v=>!v)}>
            {showPanel ? "Listeyi Gizle" : "Listeyi Göster"}
          </button>
          <div className="tooltip-content">
            {showPanel ? "Kayıt listesini gizler" : "Kayıt listesini gösterir"}
          </div>
        </div>

        <div className="tooltip">
          <button className="ghost toolbtn" onClick={toggleTheme} title={`${theme === "dark" ? "Açık" : "Koyu"} temaya geç`}>
            {theme === "dark" ? "☀️" : "🌙"} Tema
          </button>
          <div className="tooltip-content">
            {theme === "dark" ? "Açık temaya geçer" : "Koyu temaya geçer"}
          </div>
        </div>

        {mode === "add" && geomType !== "All" && (
          <div className="kbd-hints" aria-label="Çizim kısayolları">
            <div className="tooltip">
              <button type="button" className="kbd-pill kbd-action toolbtn" onClick={finishDrawing}><span className="kbd">⏎</span><span>Bitir</span></button>
              <div className="tooltip-content">Çizimi tamamlar (Enter tuşu)</div>
            </div>
            <div className="tooltip">
              <button type="button" className="kbd-pill kbd-action toolbtn" onClick={undoVertex}><span className="kbd">⌫</span><span>Geri Al</span></button>
              <div className="tooltip-content">Son noktayı geri alır (Backspace tuşu)</div>
            </div>
            <div className="tooltip">
              <button type="button" className="kbd-pill kbd-action toolbtn" onClick={cancelDrawing}><span className="kbd">Esc</span><span>İptal</span></button>
              <div className="tooltip-content">Çizimi iptal eder (Esc tuşu)</div>
            </div>
          </div>
        )}

        {mode === "addrange" && geomType !== "All" && (
          <>
            <div className="kbd-hints" aria-label="Çizim kısayolları">
              <div className="tooltip">
                <button type="button" className="kbd-pill kbd-action toolbtn" onClick={finishDrawing}><span className="kbd">⏎</span><span>Bitir</span></button>
                <div className="tooltip-content">Çizimi tamamlar (Enter tuşu)</div>
              </div>
              <div className="tooltip">
                <button type="button" className="kbd-pill kbd-action toolbtn" onClick={undoVertex}><span className="kbd">⌫</span><span>Geri Al</span></button>
                <div className="tooltip-content">Son noktayı geri alır (Backspace tuşu)</div>
              </div>
              <div className="tooltip">
                <button type="button" className="kbd-pill kbd-action toolbtn" onClick={cancelDrawing}><span className="kbd">Esc</span><span>İptal</span></button>
                <div className="tooltip-content">Çizimi iptal eder (Esc tuşu)</div>
              </div>
            </div>
            <div className="tooltip">
              <button className="ghost toolbtn" onClick={sendBatch}>Gönder ({batch.length})</button>
              <div className="tooltip-content">Listedeki tüm geometrileri kaydeder</div>
            </div>
            {!!batch.length && (
              <div className="tooltip">
                <button className="ghost toolbtn" onClick={clearBatch}>Temizle</button>
                <div className="tooltip-content">Listeyi temizler</div>
              </div>
            )}
          </>
        )}
      </div>

      {/* Map */}
      <div id="map" />

      {/* Legend */}
      <div className="legend" role="status" aria-label="Harita lejandı">
        <div className="chip"><span className="dot point"></span>Nokta</div>
        <div className="chip"><span className="dot line"></span>Çizgi</div>
        <div className="chip"><span className="dot poly"></span>Alan</div>
        <div className="chip total">(Toplam: {count})</div>
      </div>

      {/* Liste Paneli (slide) */}
      <aside className={`list-panel ${showPanel ? "" : "collapsed"}`} aria-label="Veri listesi">
        <div className="panel-head" onClick={()=>setShowPanel(v=>!v)} title={showPanel ? "Listeyi gizle" : "Listeyi göster"}>
          <div className="title">
            Kayıtlar <span style={{ opacity:.75, fontWeight:500 }}>({items.length})</span>
            <span className="chev">⌃</span>
          </div>
          <div className="actions" onClick={(e)=>e.stopPropagation()}>
            <input className="input search" placeholder="Ara: ID / ad / tür"
                   value={filter} onChange={e=>setFilter(e.target.value)} title="Kayıtları filtrelemek için arama yapın" />
            <button className="ghost sm" onClick={()=>{ setFilter(""); loadListAll(); }} title="Arama filtresini temizler">Temizle</button>
          </div>
        </div>

        <div className="table-wrap">
          <table className="nice-table">
            <thead>
              <tr>
                <th style={{width:70}}>ID</th>
                <th>Ad</th>
                <th style={{width:120}}>Tür</th>
                <th style={{width:140}}></th>
              </tr>
            </thead>
            <tbody>
              {filtered.map(it=>(
                <tr key={it.id}>
                  <td className="mono">{it.id}</td>
                  <td className="truncate" title={it.name}>{it.name}</td>
                  <td>
                    <span className={`type-pill ${it.type?.toLowerCase()}`}>
                      <span className="dot" />{it.type}
                    </span>
                  </td>
                  <td>
                    <button className="btn-primary sm" onClick={()=>showItemOnMap(it)} title="Bu kaydı haritada gösterir">Haritada Göster</button>
                  </td>
                </tr>
              ))}
              {filtered.length===0 && (
                <tr><td colSpan={4} style={{opacity:.75, padding:"18px 8px"}}>Kayıt bulunamadı.</td></tr>
              )}
            </tbody>
          </table>
        </div>
      </aside>

      {/* Popup — sticky header + scrollable body + polygon iç liste + point foto galeri */}
      <div
        ref={popupElRef}
        className="popup"
        data-geom={popupGeom}
        style={{
          display: popupOpen ? "block" : "none",
          maxWidth: 520,
          width: "min(92vw, 520px)",
          maxHeight: "60vh",
          overflow: "hidden",
          borderRadius: 12,
          boxShadow: "0 12px 28px rgba(0,0,0,.35)",
          backdropFilter: "blur(6px)"
        }}
        role="dialog"
        aria-modal="true"
      >
        {/* Sabit başlık */}
        <div
          className="popup-header"
          style={{
            position: "sticky",
            top: 0,
            background: "rgba(0,0,0,.65)",
            borderBottom: "1px solid rgba(255,255,255,.08)",
            padding: "10px 12px",
            display: "flex",
            alignItems: "center",
            justifyContent: "space-between",
            zIndex: 1
          }}
        >
          <div className="type-chip"><span className="dot" /><span>{popupGeom}</span></div>
          <button className="close" onClick={() => setPopupOpen(false)} aria-label="Kapat">✕</button>
        </div>

        {/* Kaydırılabilir gövde */}
        <div className="popup-body" style={{ overflowY: "auto", maxHeight: "calc(80vh - 48px)", padding: 12 }}>
          <form onSubmit={handleSubmit}>
            <div className="popup-grid" style={{ gap: 10 }}>
              {previewId !== null && (popupMode === "preview" || popupMode === "update" || popupMode === "delete") && (
                <label>Kayıt Numarası <input value={String(previewId)} disabled /></label>
              )}
              <label>Geometri Adı
                <input ref={nameInputRef} value={formName} onChange={e => setFormName(e.target.value)} placeholder="ör. Varlık-1" disabled={popupMode === "preview" || popupMode === "delete"} />
              </label>
              <label>Konum (opsiyonel)
                <input value={formDistrict} onChange={e => setFormDistrict(e.target.value)} placeholder="ör. Kadıköy" disabled={popupMode === "preview" || popupMode === "delete"} />
              </label>
              <label style={{ gridColumn: "1 / -1" }}>Geometri Koordinatları (WKT)
                <input className="mono" value={formWkt} onChange={e => setFormWkt(e.target.value)} disabled={popupMode === "preview" || popupMode === "delete"} />
              </label>

              {/* Kategori alanı - Point, LineString, Polygon için */}
              {(popupGeom === "Point" || popupGeom === "LineString" || popupGeom === "Polygon") && (
                <label>
                  Kategori (opsiyonel)
                  <input 
                    value={formCategory} 
                    onChange={e => setFormCategory(e.target.value)} 
                    placeholder={
                      popupGeom === "Point" ? "ör. Doğalgaz Vanası / Elektrik Saati" :
                      popupGeom === "LineString" ? "ör. Elektrik Hattı / Doğalgaz Hattı" :
                      "ör. Okul / Hastane"
                    } 
                    disabled={popupMode === "preview" || popupMode === "delete"} 
                  />
                </label>
              )}

              {/* Polygon içindeki point sayısı + ayrıntı listesi */}
              {(popupGeom === "Polygon" || popupGeom === "MultiPolygon") && (
                <>
                  {polyPointCount !== null && (
                    <label style={{ gridColumn: "1 / -1" }}>
                      İçindeki Nokta Sayısı
                      <input value={String(polyPointCount)} disabled />
                    </label>
                  )}

                  {polyPoints.length > 0 && (
                    <div style={{ gridColumn: "1 / -1", marginTop: 6 }}>
                      <div className="subhead" style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom: 6 }}>
                        <span style={{ fontWeight:600 }}>İçerideki Noktalar</span>
                        <div className="row" style={{ gap:8 }}>
                          <button type="button" className="ghost sm" onClick={() => downloadCSV(polyPoints)} title="Nokta listesini CSV formatında indirir">CSV İndir</button>
                          <button type="button" className="ghost sm" onClick={() => downloadJSON(polyPoints)} title="Nokta listesini JSON formatında indirir">JSON İndir</button>
                        </div>
                      </div>

                      <div
                        className="table-wrap compact"
                        style={{
                          maxHeight: 200,
                          overflowY: "auto",
                          border: "1px solid rgba(255,255,255,0.1)",
                          borderRadius: 8
                        }}
                      >
                        <table className="nice-table small">
                          <thead>
                            <tr>
                              <th style={{width:68}}>ID</th>
                              <th>Nokta Adı</th>
                              <th style={{width:190}}>Koordinat (enlem, boylam)</th>
                              <th style={{width:120}}></th>
                            </tr>
                          </thead>
                          <tbody>
                            {polyPoints.map((p, idx) => (
                              <tr key={p.id ?? `row-${idx}`}>
                                <td className="mono">{p.id ?? "—"}</td>
                                <td className="truncate" title={p.name}>{p.name || "—"}</td>
                                <td className="mono">{p.lat}, {p.lon}</td>
                                <td style={{ display:"flex", gap:8, justifyContent:"flex-end" }}>
                                  {p.id != null && (
                                    <button
                                      type="button"
                                      className="btn-primary sm"
                                      title="Bu noktayı haritada gösterir"
                                      onClick={() => flyToPointById(p.id, mapRef.current, vectorSrcRef.current)}
                                    >
                                      Göster
                                    </button>
                                  )}
                                </td>
                              </tr>
                            ))}
                          </tbody>
                        </table>
                      </div>
                    </div>
                  )}
                </>
              )}

              {/* Point popup — Fotoğraflar */}
              {popupGeom === "Point" && previewId != null && (
                <div style={{ gridColumn: "1 / -1", marginTop: 6 }}>
                  <div className="subhead" style={{ display:"flex", alignItems:"center", justifyContent:"space-between", marginBottom: 6 }}>
                    <span style={{ fontWeight:600 }}>Nokta Fotoğrafları</span>
                  </div>

                  {/* Galeri */}
                  <div style={{ display:"flex", gap:8, overflowX:"auto", paddingBottom:4 }}>
                    {photos.length > 0 ? photos.map((url, idx) => (
                      <div key={`${url}-${idx}`} style={{ position:"relative", flex:"0 0 auto" }}>
                        <div style={{
                          width:96, height:96, borderRadius:10,
                          border:"1px solid rgba(255,255,255,0.12)",
                          overflow:"hidden", display:"grid", placeItems:"center",
                          background:"linear-gradient(180deg, rgba(255,255,255,.05), rgba(255,255,255,.03))"
                        }}>
                          <img
                            src={url}
                            alt=""
                            style={{ width:"100%", height:"100%", objectFit:"cover", display:"block", cursor:"pointer" }}
                            onError={(e)=>{ e.currentTarget.style.opacity = ".35"; e.currentTarget.alt = "yüklenemedi"; }}
                            onClick={() => openLightbox(url)}
                            title="Büyütmek için tıklayın"
                          />
                        </div>

                        <button
                          type="button"
                          title="Bu fotoğrafı kaldır"
                          onClick={() => {
                            const next = photos.filter((_, i) => i !== idx);
                            setPhotos(next);
                            savePhotos(previewId, next);
                          }}
                          style={{
                            position:"absolute", top:-6, right:-6,
                            background:"rgba(0,0,0,.7)", color:"#fff",
                            border:"1px solid rgba(255,255,255,.18)",
                            borderRadius:"12px", width:22, height:22,
                            lineHeight:"20px", fontSize:13, cursor:"pointer"
                          }}
                        >×</button>
                      </div>
                    )) : <div style={{ opacity:.7 }}>Fotoğraf yok.</div>}
                  </div>

                  {/* Dosyadan ekleme */}
                  <div style={{ display:"flex", gap:6, marginTop:6 }}>
                    <input
                      id="fileInput"
                      type="file"
                      accept="image/*"
                      multiple
                      style={{ display:"none" }}
                      onChange={async (e)=>{
                        const files = Array.from(e.target.files || []);
                        if (!files.length) return;
                        const dataUrls = [];
                        for (const f of files) {
                          try { dataUrls.push(await fileToDataUrl(f)); } catch {}
                        }
                        if (dataUrls.length) {
                          const next = [...photos, ...dataUrls];
                          setPhotos(next);
                          savePhotos(previewId, next);
                        }
                        e.target.value = "";
                      }}
                    />
                    <button type="button" className="ghost" onClick={()=>document.getElementById("fileInput")?.click()} title="Bilgisayarınızdan fotoğraf seçin">
                      Fotoğraf Ekle
                    </button>
                  </div>
                </div>
              )}
            </div>

            {/* Alt butonlar */}
            <div className="row" style={{ marginTop: 10 }}>
              {popupMode === "add"       && <button type="submit" className="btn-primary" title="Yeni geometriyi kaydeder">Kaydet</button>}
              {popupMode === "addrange"  && <button type="submit" className="btn-primary" title="Geometriyi toplu ekleme listesine ekler">Listeye Ekle</button>}
              {popupMode === "update"    && <button type="submit" className="btn-primary" title="Değişiklikleri kaydeder">Kaydet</button>}
              {popupMode === "delete"    && <button type="button" className="btn-primary" onClick={deleteCurrent} title="Bu geometriyi kalıcı olarak siler">Sil</button>}
            </div>
          </form>
        </div>
      </div>

      {/* Lightbox Modal */}
      {lightboxOpen && (
        <div 
          className="lightbox-overlay"
          onClick={(e) => {
            e.preventDefault();
            e.stopPropagation();
            closeLightbox();
          }}
          onMouseDown={(e) => {
            e.preventDefault();
            e.stopPropagation();
          }}
          style={{
            position: 'fixed',
            top: 0,
            left: 0,
            right: 0,
            bottom: 0,
            backgroundColor: 'rgba(0, 0, 0, 0.9)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'center',
            zIndex: 10000,
            cursor: 'pointer'
          }}
        >
          <div 
            className="lightbox-content"
            onClick={(e) => e.stopPropagation()}
            style={{
              position: 'relative',
              maxWidth: '90vw',
              maxHeight: '90vh',
              display: 'flex',
              alignItems: 'center',
              justifyContent: 'center'
            }}
          >
            {/* Sol ok tuşu */}
            {photos.length > 1 && (
              <button
                onClick={(e) => { e.stopPropagation(); prevImage(); }}
                style={{
                  position: 'absolute',
                  left: '-60px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  borderRadius: '50%',
                  width: '48px',
                  height: '48px',
                  color: 'white',
                  fontSize: '20px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backdropFilter: 'blur(10px)',
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={(e) => {
                  e.target.style.background = 'rgba(255, 255, 255, 0.2)';
                }}
                onMouseLeave={(e) => {
                  e.target.style.background = 'rgba(255, 255, 255, 0.1)';
                }}
                title="Önceki fotoğraf (←)"
              >
                ‹
              </button>
            )}

            {/* Sağ ok tuşu */}
            {photos.length > 1 && (
              <button
                onClick={(e) => { e.stopPropagation(); nextImage(); }}
                style={{
                  position: 'absolute',
                  right: '-60px',
                  top: '50%',
                  transform: 'translateY(-50%)',
                  background: 'rgba(255, 255, 255, 0.1)',
                  border: '1px solid rgba(255, 255, 255, 0.2)',
                  borderRadius: '50%',
                  width: '48px',
                  height: '48px',
                  color: 'white',
                  fontSize: '20px',
                  cursor: 'pointer',
                  display: 'flex',
                  alignItems: 'center',
                  justifyContent: 'center',
                  backdropFilter: 'blur(10px)',
                  transition: 'all 0.2s ease'
                }}
                onMouseEnter={(e) => {
                  e.target.style.background = 'rgba(255, 255, 255, 0.2)';
                }}
                onMouseLeave={(e) => {
                  e.target.style.background = 'rgba(255, 255, 255, 0.1)';
                }}
                title="Sonraki fotoğraf (→)"
              >
                ›
              </button>
            )}

            <img
              src={lightboxImage}
              alt="Büyük görünüm"
              style={{
                maxWidth: '100%',
                maxHeight: '100%',
                objectFit: 'contain',
                borderRadius: '8px',
                boxShadow: '0 20px 40px rgba(0, 0, 0, 0.5)'
              }}
            />

            {/* Kapatma butonu */}
            <button
              onClick={(e) => { 
                e.preventDefault();
                e.stopPropagation();
                if (e.stopImmediatePropagation) {
                  e.stopImmediatePropagation();
                }
                closeLightbox(); 
              }}
              onMouseDown={(e) => {
                e.preventDefault();
                e.stopPropagation();
                if (e.stopImmediatePropagation) {
                  e.stopImmediatePropagation();
                }
              }}
              style={{
                position: 'absolute',
                top: '-40px',
                right: '0',
                background: 'rgba(255, 255, 255, 0.1)',
                border: '1px solid rgba(255, 255, 255, 0.2)',
                borderRadius: '50%',
                width: '32px',
                height: '32px',
                color: 'white',
                fontSize: '18px',
                cursor: 'pointer',
                display: 'flex',
                alignItems: 'center',
                justifyContent: 'center',
                backdropFilter: 'blur(10px)',
                transition: 'all 0.2s ease'
              }}
              onMouseEnter={(e) => {
                e.target.style.background = 'rgba(255, 0, 0, 0.3)';
              }}
              onMouseLeave={(e) => {
                e.target.style.background = 'rgba(255, 255, 255, 0.1)';
              }}
              title="Kapat (ESC)"
            >
              ×
            </button>

            {/* Fotoğraf sayacı */}
            {photos.length > 1 && (
              <div
                style={{
                  position: 'absolute',
                  bottom: '-40px',
                  left: '50%',
                  transform: 'translateX(-50%)',
                  background: 'rgba(0, 0, 0, 0.7)',
                  color: 'white',
                  padding: '6px 12px',
                  borderRadius: '20px',
                  fontSize: '14px',
                  backdropFilter: 'blur(10px)'
                }}
              >
                {lightboxIndex + 1} / {photos.length}
              </div>
            )}
          </div>
        </div>
      )}

      {/* Toast */}
      {toast && <div className="toast">{toast}</div>}
    </>
  );
}
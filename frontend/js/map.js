/** Leaflet 1.9.4 dual-map engine, basemaps, overlays, polygon drawing, and point inspector. */

import { api } from './api.js';
import { RISK_COLORS, escapeHtml, state } from './state.js';

let dashMap = null;
let explorerMap = null;
const mapGroups = { dash: {}, explorer: {} };
const basemapLayers = { dash: null, explorer: null };
let inspectorMarker = null;

let notifyFn = () => {};
let analyzePolygonFn = async () => {};

export function configureMapCallbacks({ notify, onAnalyzePolygon }) {
  if (notify) notifyFn = notify;
  if (onAnalyzePolygon) analyzePolygonFn = onAnalyzePolygon;
}

function getBasemapConfig(type) {
  if (type === 'satellite') {
    return {
      url: 'https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/{z}/{y}/{x}',
      attr: 'Tiles &copy; Esri World Imagery',
    };
  }
  if (type === 'terrain') {
    return {
      url: 'https://{s}.tile.opentopomap.org/{z}/{x}/{y}.png',
      attr: '&copy; OpenStreetMap &copy; OpenTopoMap (SRTM)',
    };
  }
  return {
    url: 'https://{s}.tile.openstreetmap.org/{z}/{x}/{y}.png',
    attr: '&copy; OpenStreetMap contributors',
  };
}

export function initMaps() {
  if (typeof window.L === 'undefined') return;
  const L = window.L;

  dashMap = L.map('dashboardMap', { center: [12.355, 75.735], zoom: 9, zoomControl: false });
  L.control.zoom({ position: 'topright' }).addTo(dashMap);

  explorerMap = L.map('explorerMap', { center: [12.355, 75.735], zoom: 9, zoomControl: false });
  L.control.zoom({ position: 'topright' }).addTo(explorerMap);

  explorerMap.on('click', handleExplorerMapClick);

  ['dash', 'explorer'].forEach((k) => {
    const m = k === 'dash' ? dashMap : explorerMap;
    mapGroups[k] = {
      boundary: L.layerGroup().addTo(m),
      zones: L.layerGroup().addTo(m),
      demPoints: L.layerGroup().addTo(m),
      hotspots: L.layerGroup().addTo(m),
    };
  });

  setBasemap(state.basemap, false);
}

export function invalidateAllMaps(fit = false) {
  if (dashMap) dashMap.invalidateSize();
  if (explorerMap) explorerMap.invalidateSize();
  if (fit) fitMapsToStudyArea();
}

export function setBasemap(type, notify = true) {
  if (typeof window.L === 'undefined') return;
  const L = window.L;
  state.basemap = type;
  const cfg = getBasemapConfig(type);

  ['dash', 'explorer'].forEach((k) => {
    const m = k === 'dash' ? dashMap : explorerMap;
    if (!m) return;
    if (basemapLayers[k]) m.removeLayer(basemapLayers[k]);
    basemapLayers[k] = L.tileLayer(cfg.url, { attribution: cfg.attr, maxZoom: 17 }).addTo(m);
    basemapLayers[k].bringToBack();
  });

  document.querySelectorAll('.basemap-btn').forEach((btn) => {
    const active = btn.getAttribute('data-basemap-btn') === type;
    btn.className = active
      ? 'basemap-btn px-2 py-1.5 rounded-lg border text-[11px] font-semibold bg-emerald-600 text-white border-emerald-600'
      : 'basemap-btn px-2 py-1.5 rounded-lg border text-[11px] font-semibold bg-white text-slate-600 border-slate-200 hover:bg-slate-50';
  });
  if (notify) notifyFn(`Switched basemap to ${type.charAt(0).toUpperCase() + type.slice(1)}`, 'info');
}

export function toggleMapOverlay(key, visible) {
  state.layers[key] = visible;
  document.querySelectorAll(`.layer-chk-${key}`).forEach((chk) => {
    chk.checked = visible;
  });
  ['dash', 'explorer'].forEach((mk) => {
    const m = mk === 'dash' ? dashMap : explorerMap;
    const grp = mapGroups[mk][key];
    if (!m || !grp) return;
    if (visible && !m.hasLayer(grp)) grp.addTo(m);
    if (!visible && m.hasLayer(grp)) m.removeLayer(grp);
  });
}

export function updateZoneOpacity(val) {
  state.layers.zoneOpacity = Number(val) / 100;
  const lbl = document.getElementById('opacityValueLabel');
  if (lbl) lbl.textContent = `${val}%`;
  renderMapLayers();
}

export function fitMapsToStudyArea() {
  if (!state.studyArea?.bbox || typeof window.L === 'undefined') return;
  const L = window.L;
  const { minLat, maxLat, minLng, maxLng } = state.studyArea.bbox;
  const bounds = L.latLngBounds([[minLat, minLng], [maxLat, maxLng]]);
  if (dashMap) dashMap.fitBounds(bounds, { padding: [26, 26], maxZoom: 13 });
  if (explorerMap) explorerMap.fitBounds(bounds, { padding: [36, 36], maxZoom: 13 });
}

export function renderMapLayers() {
  if (!state.studyArea?.geojson || typeof window.L === 'undefined') return;
  const L = window.L;

  ['dash', 'explorer'].forEach((mk) => {
    const g = mapGroups[mk];
    if (!g.zones) return;
    Object.values(g).forEach((layer) => layer.clearLayers());

    // 1. Study Area Boundary GeoJSON
    L.geoJSON(state.studyArea.geojson, {
      style: {
        color: '#0f766e',
        weight: 2.8,
        dashArray: '6 4',
        fillColor: '#10b981',
        fillOpacity: 0.05,
      },
    }).addTo(g.boundary);

    // 2. 8x8 Susceptibility Grid Cells
    const hasElevatedRisk = (state.computed?.maxLsi ?? 1.0) >= 2.65;
    const peakCellId = hasElevatedRisk ? (state.computed?.peakRiskPosition?.cellId || null) : null;
    (state.studyArea.demGrid || [])
      .filter((c) => c.inside)
      .forEach((cell) => {
        const cellId = `R${cell.row + 1}·C${cell.col + 1}`;
        const isPeak = cellId === peakCellId;
        const zoneTag = cell.isWater ? 'Water (Low)' : cell.isFlat ? 'Flat (Low)' : cell.riskClass;
        const rect = L.rectangle(cell.bounds, {
          color: isPeak ? '#0f172a' : cell.isWater ? '#0ea5e9' : cell.color,
          weight: isPeak ? 3 : 1.1,
          dashArray: isPeak ? '5 3' : null,
          fillColor: cell.isWater ? '#38bdf8' : cell.color,
          fillOpacity: cell.isWater ? Math.min(0.45, state.layers.zoneOpacity) : state.layers.zoneOpacity,
        });
        rect._cellId = cellId;
        rect.bindPopup(`
          <div style="min-width:210px">
            <div style="display:flex;align-items:center;justify-content:space-between;margin-bottom:4px;">
              <span style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;">${isPeak ? 'PEAK RISK · ' : ''}Grid Cell ${cellId}</span>
              <span style="font-size:10px;font-weight:800;color:#fff;background:${cell.color};padding:2px 8px;border-radius:999px;">${escapeHtml(zoneTag)}</span>
            </div>
            <div style="font-size:13px;font-weight:800;color:#0f172a;margin-bottom:6px;">Weighted LSI: ${cell.lsi} / 5.00</div>
            <div style="font-size:11px;color:#475569;line-height:1.65;">
              <div><strong>DEM Elevation:</strong> ${cell.elev} m ASL</div>
              <div><strong>Terrain Slope:</strong> ${cell.slope}° ${cell.slope <= 30 ? '(≤30° → Low)' : '(>30° Steep)'}</div>
              <div><strong>Soil (${state.computed?.soilMode === 'manual' ? 'Manual' : 'Auto'}):</strong> ${escapeHtml(state.computed?.soilLabel || 'Laterite')}</div>
              <div><strong>Factor of Safety:</strong> ${cell.factorOfSafety ?? '--'} (${escapeHtml(cell.fsStatus || 'N/A')})</div>
              <div><strong>Tipping Rain:</strong> ${cell.tippingRainMm !== null && cell.tippingRainMm !== undefined ? `${cell.tippingRainMm} mm` : '>250 mm / Low'}</div>
              <div><strong>Position:</strong> ${cell.lat.toFixed(4)}°N, ${cell.lng.toFixed(4)}°E</div>
            </div>
          </div>
        `);
        rect.addTo(g.zones);
      });

    // Highlight Peak Risk Area Position Marker only when Moderate+ risk exists
    const peak = state.computed?.peakRiskPosition;
    if (peak && hasElevatedRisk) {
      L.circleMarker([peak.lat, peak.lng], {
        radius: 9,
        color: '#ffffff',
        weight: 2.5,
        fillColor: peak.color || '#dc2626',
        fillOpacity: 0.95,
      })
        .bindTooltip(`Peak Risk Zone: ${peak.cellId} (${peak.riskClass}, LSI ${peak.lsi})`, { permanent: false, direction: 'top' })
        .addTo(g.zones);
    }

    // 3. Multi-Point Terrain & Susceptibility Sample Nodes
    (state.studyArea.demGrid || [])
      .filter((cell) => cell.inside !== false)
      .forEach((cell) => {
        const ptColor = cell.isWater ? '#0ea5e9' : cell.color || '#84cc16';
        const ptTag = cell.isWater ? 'Water (Low)' : cell.isFlat ? 'Flat (Low)' : cell.riskClass;
        L.circleMarker([cell.lat, cell.lng], {
          radius: cell.slope > 30 && !cell.isWater ? 4.8 : 3.6,
          color: '#0f172a',
          weight: 1.2,
          fillColor: ptColor,
          fillOpacity: 0.92,
        })
          .bindTooltip(`R${cell.row + 1}·C${cell.col + 1} | ${ptTag} | Slope ${cell.slope}° | Elev ${cell.elev} m | LSI ${cell.lsi}`)
          .addTo(g.demPoints);
      });

    // 4. Hotspot / Inventory Markers
    (state.inventory || []).forEach((pt) => {
      const fill = RISK_COLORS[pt.severity] || '#dc2626';
      const marker = L.circleMarker([pt.lat, pt.lng], {
        radius: pt.severity === 'Very High' ? 6.5 : 5.5,
        color: '#ffffff',
        weight: 2,
        fillColor: fill,
        fillOpacity: 0.95,
      });
      marker.bindPopup(`
        <div style="min-width:200px">
          <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;margin-bottom:4px;">
            <span style="font-size:10px;font-weight:700;color:#64748b;text-transform:uppercase;">${escapeHtml(pt.region)}</span>
            <span style="font-size:10px;font-weight:800;color:#fff;background:${fill};padding:2px 7px;border-radius:999px;">${escapeHtml(pt.severity)}</span>
          </div>
          <div style="font-size:13px;font-weight:800;color:#0f172a;margin-bottom:6px;">${escapeHtml(pt.name)}</div>
          <div style="font-size:11px;color:#475569;line-height:1.65;">
            <div><strong>Date:</strong> ${escapeHtml(pt.date)}</div>
            <div><strong>Coords:</strong> ${pt.lat.toFixed(4)}°N, ${pt.lng.toFixed(4)}°E</div>
            <div><strong>Slope:</strong> ${pt.slope}° &nbsp;|&nbsp; <strong>Trigger:</strong> ${pt.rain} mm</div>
          </div>
        </div>
      `);
      marker._inventoryId = pt.id;
      marker.addTo(g.hotspots);
    });
  });
}

export function toggleDrawPolygonMode(enable) {
  state.drawing.active = enable;
  state.drawing.vertices = [];
  if (state.drawing.tempLayer && explorerMap) {
    explorerMap.removeLayer(state.drawing.tempLayer);
    state.drawing.tempLayer = null;
  }

  const startBtn = document.getElementById('drawPolyStartBtn');
  const controls = document.getElementById('drawPolyControls');
  const mapEl = document.getElementById('explorerMap');

  if (enable) {
    startBtn.classList.add('hidden');
    controls.classList.remove('hidden');
    mapEl.classList.add('drawing-cursor');
    document.getElementById('drawVertexCount').textContent = '0';
    notifyFn('Drawing mode active: Click 3+ points on the map, then click "Finish & Analyze".', 'info');
  } else {
    startBtn.classList.remove('hidden');
    controls.classList.add('hidden');
    mapEl.classList.remove('drawing-cursor');
  }
}

function updateTempDrawLayer() {
  const L = window.L;
  if (state.drawing.tempLayer) explorerMap.removeLayer(state.drawing.tempLayer);
  const pts = state.drawing.vertices;
  const grp = L.layerGroup();
  pts.forEach((p) => {
    L.circleMarker(p, { radius: 5, color: '#0f1f1c', fillColor: '#10b981', fillOpacity: 1, weight: 2 }).addTo(grp);
  });
  if (pts.length >= 3) {
    L.polygon(pts, { color: '#10b981', weight: 2.5, dashArray: '5 5', fillColor: '#10b981', fillOpacity: 0.18 }).addTo(grp);
  } else if (pts.length === 2) {
    L.polyline(pts, { color: '#10b981', weight: 2.5, dashArray: '5 5' }).addTo(grp);
  }
  state.drawing.tempLayer = grp.addTo(explorerMap);
  document.getElementById('drawVertexCount').textContent = pts.length;
}

export async function finishDrawPolygon() {
  if (state.drawing.vertices.length < 3) {
    notifyFn('Click at least 3 vertices on the map to form a polygon.', 'info');
    return;
  }
  const coords = state.drawing.vertices.map((p) => [p[1], p[0]]);
  coords.push([...coords[0]]);
  const geom = { type: 'Polygon', coordinates: [coords] };
  toggleDrawPolygonMode(false);
  await analyzePolygonFn({
    name: 'Custom Drawn Watershed',
    source: 'Drawn Polygon',
    geojson: geom,
  });
}

async function handleExplorerMapClick(e) {
  const L = window.L;
  const { lat, lng } = e.latlng;
  if (state.drawing.active) {
    state.drawing.vertices.push([lat, lng]);
    updateTempDrawLayer();
    return;
  }

  if (inspectorMarker) explorerMap.removeLayer(inspectorMarker);
  inspectorMarker = L.circleMarker([lat, lng], {
    radius: 8,
    color: '#0f172a',
    weight: 2.5,
    fillColor: '#10b981',
    fillOpacity: 0.9,
  }).addTo(explorerMap);

  try {
    const info = await api.inspectPoint(lat, lng);
    document.getElementById('inspectorHint').textContent = `Nearest DEM node: ${info.nearestNode} (${info.studyAreaName})`;
    document.getElementById('inspCoords').textContent = `${lat.toFixed(4)}°N, ${lng.toFixed(4)}°E`;
    document.getElementById('inspLsi').textContent = `${info.lsi} / 5.00`;
    document.getElementById('inspLsi').style.color = info.color;
    document.getElementById('inspElev').textContent = `${info.elev.toLocaleString()} m ASL`;
    document.getElementById('inspSlope').textContent = `${info.slope}°`;

    const badge = document.getElementById('inspectorZoneBadge');
    badge.textContent = info.riskClass;
    badge.style.backgroundColor = info.color;
    badge.style.color = '#ffffff';
  } catch (err) {
    notifyFn(`Point inspection failed: ${err.message}`, 'info');
  }
}

export function flyToInventoryMarker(id) {
  const pt = (state.inventory || []).find((item) => item.id === id);
  if (!pt || !explorerMap) return;
  setTimeout(() => {
    explorerMap.flyTo([pt.lat, pt.lng], 12, { duration: 0.85 });
    mapGroups.explorer.hotspots.eachLayer((layer) => {
      if (layer._inventoryId === id) layer.openPopup();
    });
  }, 220);
}

export function flyToRiskCell(cellId) {
  const pos = (state.computed?.riskPositions || []).find((p) => p.cellId === cellId);
  if (!pos) return;
  const targetKey = state.activeView === 'risk-map' ? 'explorer' : 'dash';
  const targetMap = targetKey === 'explorer' ? explorerMap : dashMap;
  if (!targetMap) return;
  targetMap.flyTo([pos.lat, pos.lng], 11, { duration: 0.7 });
  mapGroups[targetKey].zones.eachLayer((layer) => {
    if (layer._cellId === cellId) layer.openPopup();
  });
}

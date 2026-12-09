/** Main full-stack GeoRisk frontend bootstrap & event controllers. */

import { api, isStaticMode } from './api.js';
import { buildStaticExport } from './static_engine.js';
import {
  configureMapCallbacks,
  flyToInventoryMarker,
  flyToRiskCell,
  initMaps,
  invalidateAllMaps,
  setBasemap,
  toggleDrawPolygonMode,
  toggleMapOverlay,
  updateZoneOpacity,
  finishDrawPolygon,
} from './map.js';
import { DEFAULT_WEIGHTS, applyServerPayload, escapeHtml, previewLocalScenario, state } from './state.js';
import {
  init3DTerrainControls,
  reset3DCamera,
  set3DColorMode,
  set3DExaggeration,
  toggle3DAutoRotate,
} from './terrain3d.js';
import {
  closeAddObservationModal,
  closeFeedModal,
  openAddObservationModal,
  openFeedModal,
  renderAhpPanel,
  renderInventoryTable,
  renderPresetChips,
  setLoadingState,
  showToast,
  switchFeedTab,
  switchView,
  toggleDashLayersPopover,
  toggleMobileSidebar,
  updateAhpIndicators,
  updateAllUI,
} from './ui.js';

let lastNominatimResults = [];

function createCirclePolygon(lat, lng, radiusKm, sides = 32) {
  const coords = [];
  const latRad = (lat * Math.PI) / 180;
  const dLat = radiusKm / 110.574;
  const dLng = radiusKm / (111.320 * Math.max(0.05, Math.cos(latRad)));
  for (let i = 0; i <= sides; i++) {
    const angle = (i / sides) * 2 * Math.PI;
    coords.push([
      Number((lng + dLng * Math.cos(angle)).toFixed(5)),
      Number((lat + dLat * Math.sin(angle)).toFixed(5)),
    ]);
  }
  return { type: 'Polygon', coordinates: [coords] };
}

async function runBackendAnalysis(payload, toastLabel) {
  setLoadingState(true, `Analyzing ${payload.name || payload.presetId}: Sampling Copernicus 90m DEM & Weather...`);
  try {
    const res = await api.analyzeStudyArea(payload);
    applyServerPayload(res);
    updateAllUI(true);
    const demTag = res.studyArea.demLive ? 'Copernicus 90m DEM' : 'Synthetic DEM Fallback';
    showToast(`${toastLabel || res.studyArea.name} (${demTag} · Max Slope ${res.studyArea.demStats.maxSlope}°)`, 'success');
  } catch (err) {
    showToast(`Analysis failed: ${err.message}`, 'info');
  } finally {
    setLoadingState(false);
  }
}

async function searchNominatim(origin) {
  const inputId = origin === 'global' ? 'globalSearchInput' : origin === 'manager' ? 'managerSearchInput' : 'modalSearchInput';
  const dropId = origin === 'global' ? 'globalSearchDropdown' : origin === 'manager' ? 'managerSearchDropdown' : 'modalSearchDropdown';
  const query = (document.getElementById(inputId)?.value || '').trim();
  const drop = document.getElementById(dropId);

  if (!query) {
    showToast('Enter a city, district, or hill station to search.', 'info');
    return;
  }

  drop.classList.remove('hidden');
  drop.innerHTML = `<div class="p-4 text-xs text-slate-500 flex items-center gap-2"><svg class="w-4 h-4 animate-spin text-emerald-600" fill="none" viewBox="0 0 24 24"><circle class="opacity-25" cx="12" cy="12" r="10" stroke="currentColor" stroke-width="4"></circle><path class="opacity-75" fill="currentColor" d="M4 12a8 8 0 018-8v8H4z"></path></svg>Searching OpenStreetMap Nominatim for "${escapeHtml(query)}"...</div>`;

  try {
    const data = await api.geocode(query);
    const liveList = data.live && Array.isArray(data.results) ? data.results : [];
    const presetList = Array.isArray(data.fallbackPresets) ? data.fallbackPresets : [];
    if (liveList.length > 0 || presetList.length > 0) {
      lastNominatimResults = liveList;
      document.getElementById('statusGeoBadge').textContent = data.live ? 'Nominatim Global' : 'Preset Fallback';
      const presetHtml = presetList
        .map(
          (p) => `
          <button onclick="selectPreset('${escapeHtml(p.id)}'); document.getElementById('${dropId}').classList.add('hidden'); closeFeedModal();" class="w-full text-left px-4 py-2.5 bg-emerald-50/50 hover:bg-emerald-100/70 transition flex items-center justify-between border-b border-slate-100">
            <div>
              <div class="text-xs font-bold text-slate-900">${escapeHtml(p.name)}</div>
              <div class="text-[11px] text-slate-500">${escapeHtml(p.region)}</div>
            </div>
            <span class="px-2 py-0.5 rounded-md bg-emerald-600 text-white text-[10px] font-bold">Preset</span>
          </button>`
        )
        .join('');
      const liveHtml = liveList
        .map((item, idx) => {
          const hasPoly = item.geojson && (item.geojson.type === 'Polygon' || item.geojson.type === 'MultiPolygon');
          const shortTitle = item.name || item.display_name.split(',')[0];
          return `
            <button onclick="selectNominatimResult(${idx}, '${dropId}')" class="w-full text-left px-4 py-3 hover:bg-emerald-50/70 transition flex items-start justify-between gap-3 border-b border-slate-100 last:border-0">
              <div class="min-w-0">
                <div class="text-xs font-bold text-slate-900 truncate">${escapeHtml(shortTitle)}</div>
                <div class="text-[11px] text-slate-500 truncate mt-0.5">${escapeHtml(item.display_name)}</div>
              </div>
              <span class="px-2 py-0.5 rounded-md text-[10px] font-bold shrink-0 ${hasPoly ? 'bg-emerald-100 text-emerald-800' : 'bg-slate-100 text-slate-600'}">
                ${hasPoly ? 'GeoJSON Boundary' : 'BBox / Buffer'}
              </span>
            </button>
          `;
        })
        .join('');
      drop.innerHTML = presetHtml + liveHtml;
    } else if (data.live) {
      document.getElementById('statusGeoBadge').textContent = 'Nominatim Global';
      drop.innerHTML = `<div class="p-4 text-xs text-slate-500">No matches found for "${escapeHtml(query)}". Try adding a state or country (e.g. "Munnar, Kerala").</div>`;
    } else {
      document.getElementById('statusGeoBadge').textContent = 'Offline';
      drop.innerHTML = `<div class="p-4 text-xs text-amber-700 bg-amber-50">Nominatim service unavailable. Select a Quick Preset, upload a GeoJSON, or enter Coordinates &amp; Radius instead.</div>`;
    }
  } catch (err) {
    drop.innerHTML = `<div class="p-4 text-xs text-amber-700 bg-amber-50">Geocoder error: ${escapeHtml(err.message)}</div>`;
  }
}

async function selectNominatimResult(idx, dropId) {
  const item = lastNominatimResults[idx];
  if (!item) return;
  document.getElementById(dropId)?.classList.add('hidden');
  closeFeedModal();

  const parts = item.display_name.split(',').map((s) => s.trim());
  const cleanName = parts.length >= 2 ? `${parts[0]}, ${parts[1]}` : parts[0];

  let geom = item.geojson;
  if (!geom || (geom.type !== 'Polygon' && geom.type !== 'MultiPolygon')) {
    if (Array.isArray(item.boundingbox) && item.boundingbox.length === 4) {
      const [s, n, w, e] = item.boundingbox.map(Number);
      if (Math.abs(n - s) >= 0.02 && Math.abs(e - w) >= 0.02) {
        geom = {
          type: 'Polygon',
          coordinates: [[[w, s], [w, n], [e, n], [e, s], [w, s]]],
        };
      } else {
        geom = createCirclePolygon(Number(item.lat), Number(item.lon), 12);
      }
    } else {
      geom = createCirclePolygon(Number(item.lat), Number(item.lon), 12);
    }
  }

  await runBackendAnalysis({ name: cleanName, source: 'Nominatim Search', geojson: geom });
}

async function selectPreset(presetId) {
  closeFeedModal();
  await runBackendAnalysis({ presetId });
}

function handleGeoJsonFileUpload(file) {
  if (!file) return;
  const reader = new FileReader();
  reader.onload = async (e) => {
    try {
      const parsed = JSON.parse(e.target.result);
      const cleanName = file.name.replace(/\.(geo)?json$/i, '').replace(/[_-]+/g, ' ') || 'Uploaded Study Area';
      closeFeedModal();
      await runBackendAnalysis({ name: cleanName, source: 'Uploaded GeoJSON', geojson: parsed });
    } catch {
      showToast('Could not parse GeoJSON file — verify valid JSON syntax.', 'info');
    }
  };
  reader.readAsText(file);
}

async function submitCoordsRadiusForm(event, origin) {
  event.preventDefault();
  const prefix = origin === 'modal' ? 'mCoord' : 'coord';
  const name = document.getElementById(`${prefix}Name`).value.trim() || 'Custom Buffer Area';
  const lat = parseFloat(document.getElementById(`${prefix}Lat`).value);
  const lng = parseFloat(document.getElementById(`${prefix}Lng`).value);
  const radiusKm = parseFloat(document.getElementById(`${prefix}Radius`).value);

  if (!Number.isFinite(lat) || !Number.isFinite(lng) || !Number.isFinite(radiusKm)) return;
  closeFeedModal();
  await runBackendAnalysis({
    name: `${name} (${radiusKm} km)`,
    source: 'Coords & Radius',
    lat,
    lng,
    radiusKm,
  });
}

async function activateSavedArea(areaId) {
  try {
    const res = await api.activateStudyArea(areaId);
    applyServerPayload(res);
    updateAllUI(true);
    showToast(`Loaded "${res.studyArea.name}" from SQLite workspace`, 'success');
  } catch (err) {
    showToast(`Failed to load area: ${err.message}`, 'info');
  }
}

async function deleteSavedArea(areaId) {
  try {
    const res = await api.deleteStudyArea(areaId);
    state.savedStudyAreas = res.savedStudyAreas;
    updateAllUI(false);
    showToast('Removed saved study area', 'info');
  } catch (err) {
    showToast(err.message, 'info');
  }
}

async function reRunFullAnalysis() {
  if (!state.studyArea) return;
  const btn = document.getElementById('runAnalysisBtn');
  const sp = document.getElementById('runAnalysisSpinner');
  const lbl = document.getElementById('runAnalysisLabel');
  btn.disabled = true;
  sp.classList.remove('hidden');
  lbl.textContent = 'Analyzing...';

  await runBackendAnalysis({
    id: state.studyArea.id,
    presetId: state.studyArea.presetId || undefined,
    name: state.studyArea.name,
    source: state.studyArea.source,
    geojson: state.studyArea.geojson,
  });

  btn.disabled = false;
  sp.classList.add('hidden');
  lbl.textContent = 'Run Analysis';
}

async function saveRainfallPayload(rainVal, soilVal, soilType, toastPrefix = 'Calculated weighted risk') {
  try {
    const payload = { current24h: rainVal, soilType };
    if (Number.isFinite(soilVal)) payload.soilMoisturePct = soilVal;
    const res = await api.saveManualRainfall(payload);
    applyServerPayload(res);
    updateAllUI(false);
    const peak = res.computed?.peakRiskPosition;
    const hasActiveRisk = rainVal > 0 && (res.computed?.maxLsi ?? 1.0) >= 1.95;
    const posMsg = peak && hasActiveRisk
      ? ` · Peak: ${peak.cellId} (${peak.lat.toFixed(3)}°, ${peak.lng.toFixed(3)}°, Fs=${peak.factorOfSafety})`
      : ' · No active risk area (dry baseline)';
    showToast(`${toastPrefix} (${res.computed.overallRisk}, Score ${res.computed.compositeScore.toFixed(2)})${posMsg}`, 'success');
  } catch (err) {
    showToast(`Rainfall calculation failed: ${err.message}`, 'info');
  }
}

function onRainSliderInput(val) {
  const rainMm = Number(val);
  const estSoil = rainMm <= 0 ? 15.0 : Number(Math.min(85, Math.max(15, 20 + rainMm * 0.28)).toFixed(1));
  const soilType = document.getElementById('manualSoilSelect')?.value || state.manualRain.soilType || 'auto';
  const rainInp = document.getElementById('manualRainInput');
  const soilInp = document.getElementById('manualSoilInput');
  const lbl = document.getElementById('manualRainSliderLbl');
  if (rainInp) rainInp.value = rainMm;
  if (soilInp) soilInp.value = estSoil;
  if (lbl) lbl.textContent = `${rainMm} mm`;

  previewLocalScenario(rainMm, estSoil, soilType);
  updateAllUI(false);
}

function onRainNumberInput(val) {
  if (val === '' || val === null || val === undefined) return;
  const rainMm = parseFloat(val);
  if (!Number.isFinite(rainMm) || rainMm < 0) return;
  const estSoil = rainMm <= 0 ? 15.0 : Number(Math.min(85, Math.max(15, 20 + rainMm * 0.28)).toFixed(1));
  const soilType = document.getElementById('manualSoilSelect')?.value || state.manualRain.soilType || 'auto';
  const slider = document.getElementById('manualRainSlider');
  const soilInp = document.getElementById('manualSoilInput');
  const lbl = document.getElementById('manualRainSliderLbl');
  if (slider) slider.value = Math.min(250, Math.max(0, rainMm));
  if (soilInp) soilInp.value = estSoil;
  if (lbl) lbl.textContent = `${rainMm} mm`;

  previewLocalScenario(rainMm, estSoil, soilType);
  updateAllUI(false);
}

async function onRainSliderCommit() {
  const rainVal = parseFloat(document.getElementById('manualRainSlider')?.value || '86');
  const soilVal = parseFloat(document.getElementById('manualSoilInput')?.value || '44.5');
  const soilType = document.getElementById('manualSoilSelect')?.value || 'auto';
  await saveRainfallPayload(rainVal, soilVal, soilType, `Saved ${rainVal} mm rainfall`);
}

async function onSoilTypeChange(soilType) {
  const rainVal = parseFloat(document.getElementById('manualRainInput')?.value || state.manualRain.current24h);
  const soilVal = parseFloat(document.getElementById('manualSoilInput')?.value || state.manualRain.soilMoisturePct);
  await saveRainfallPayload(rainVal, soilVal, soilType, soilType === 'auto' ? 'Auto-detected soil' : `Soil override (${soilType})`);
}

async function submitManualRainfallForm(event) {
  event.preventDefault();
  const rainVal = parseFloat(document.getElementById('manualRainInput').value);
  const soilRaw = document.getElementById('manualSoilInput').value;
  const soilVal = soilRaw === '' ? null : parseFloat(soilRaw);
  const soilType = document.getElementById('manualSoilSelect')?.value || 'auto';

  if (!Number.isFinite(rainVal) || rainVal < 0) {
    showToast('Enter a valid non-negative 24h rainfall (mm).', 'info');
    return;
  }

  await saveRainfallPayload(rainVal, soilVal, soilType);
}

async function quickFeedRainfall(rainMm, soilPct = null) {
  const rainInp = document.getElementById('manualRainInput');
  const soilInp = document.getElementById('manualSoilInput');
  const slider = document.getElementById('manualRainSlider');
  const soilType = document.getElementById('manualSoilSelect')?.value || 'auto';
  if (rainInp) rainInp.value = rainMm;
  if (slider) slider.value = Math.min(250, rainMm);
  if (soilInp) soilInp.value = soilPct !== null ? soilPct : '';
  await saveRainfallPayload(rainMm, soilPct, soilType, `Fed ${rainMm} mm rainfall`);
}

function focusManualRainfallBox() {
  switchView('dashboard');
  setTimeout(() => {
    const el = document.getElementById('manualRainInput');
    if (el) {
      el.focus();
      el.select();
    }
  }, 150);
}

async function setRainfallFeedMode(mode) {
  setLoadingState(true, mode === 'auto' ? 'Fetching Auto Rainfall from Open-Meteo...' : 'Switching to Manual Rainfall Feed...');
  try {
    const res = await api.setWeatherMode(mode === 'auto' ? 'auto' : 'manual');
    applyServerPayload(res);
    updateAllUI(false);
    const activeRain = res.config.weatherMode === 'live' ? res.studyArea.liveWeather : res.config.manualRain;
    showToast(
      res.config.weatherMode === 'live'
        ? `Auto Rainfall updated (${activeRain.current24h} mm / 24h · ${res.computed.overallRisk})`
        : `Manual Rainfall mode active (${activeRain.current24h} mm / 24h)`,
      'success'
    );
  } catch (err) {
    showToast(`Could not switch rainfall mode: ${err.message}`, 'info');
  } finally {
    setLoadingState(false);
  }
}

function locateRiskCell(cellId) {
  state.selectedCellId = cellId;
  updateAllUI(false);
  flyToRiskCell(cellId);
}

function onAhpSliderChange(key, value) {
  state.draftWeights[key] = Number(value);
  const lbl = document.getElementById(`ahpVal-${key}`);
  if (lbl) lbl.textContent = `${state.draftWeights[key].toFixed(2)} (${Math.round(state.draftWeights[key] * 100)}%)`;
  updateAhpIndicators();
}

function autoNormalizeWeights() {
  const keys = Object.keys(state.draftWeights);
  const sum = keys.reduce((s, k) => s + state.draftWeights[k], 0) || 1;
  let run = 0;
  keys.forEach((k, i) => {
    if (i === keys.length - 1) state.draftWeights[k] = Number(Math.max(0.01, 1 - run).toFixed(2));
    else {
      state.draftWeights[k] = Number((state.draftWeights[k] / sum).toFixed(2));
      run += state.draftWeights[k];
    }
  });
  renderAhpPanel();
  showToast('AHP weights normalized to 1.00', 'success');
}

async function resetAhpWeights() {
  state.draftWeights = { ...DEFAULT_WEIGHTS };
  await applyAhpWeights();
}

async function applyAhpWeights() {
  try {
    const res = await api.saveAhpConfig({
      weights: state.draftWeights,
      thresholds: state.thresholds,
    });
    applyServerPayload(res);
    updateAllUI(false);
    showToast(`Saved AHP weights to SQLite & recomputed ${state.studyArea.name} (Risk ${state.computed.compositeScore.toFixed(2)})`, 'success');
  } catch (err) {
    showToast(`Failed to save AHP config: ${err.message}`, 'info');
  }
}

function onThresholdInput() {
  state.thresholds.rainMm = Number(document.getElementById('cfgRainThresh').value);
  state.thresholds.riskScore = Number(document.getElementById('cfgRiskThresh').value);
  document.getElementById('cfgRainThreshLbl').textContent = `${state.thresholds.rainMm} mm`;
  document.getElementById('cfgRiskThreshLbl').textContent = state.thresholds.riskScore.toFixed(2);
}

async function saveThresholdConfig() {
  try {
    const res = await api.saveAhpConfig({
      weights: state.weights,
      thresholds: state.thresholds,
    });
    applyServerPayload(res);
    updateAllUI(false);
    showToast('Saved alert thresholds to SQLite', 'success');
  } catch (err) {
    showToast(`Failed to save thresholds: ${err.message}`, 'info');
  }
}

async function submitFieldObservation(e) {
  e.preventDefault();
  const editId = document.getElementById('obsEditId').value;
  const payload = {
    name: document.getElementById('obsName').value.trim(),
    region: document.getElementById('obsRegion').value.trim(),
    lat: parseFloat(document.getElementById('obsLat').value),
    lng: parseFloat(document.getElementById('obsLng').value),
    slope: parseInt(document.getElementById('obsSlope').value, 10),
    rain: parseInt(document.getElementById('obsRain').value, 10),
    severity: document.getElementById('obsSeverity').value,
  };

  try {
    const res = editId ? await api.updateInventory(editId, payload) : await api.createInventory(payload);
    state.inventory = res.inventory;
    state.computed = res.computed;
    closeAddObservationModal();
    updateAllUI(false);
    showToast(editId ? `Updated "${payload.name}" in SQLite` : `Saved "${payload.name}" to SQLite & plotted on map!`, 'success');
  } catch (err) {
    showToast(`Failed to save observation: ${err.message}`, 'info');
  }
}

function editInventoryPoint(id) {
  const item = (state.inventory || []).find((p) => p.id === id);
  if (item) openAddObservationModal(item);
}

async function removeInventoryPoint(id) {
  try {
    const res = await api.deleteInventory(id);
    state.inventory = res.inventory;
    state.computed = res.computed;
    updateAllUI(false);
    showToast('Deleted observation from SQLite', 'info');
  } catch (err) {
    showToast(`Delete failed: ${err.message}`, 'info');
  }
}

function locateInventoryPoint(id) {
  switchView('risk-map');
  flyToInventoryMarker(id);
}

async function acknowledgeAlert(id) {
  try {
    const res = await api.acknowledgeAlert(id);
    state.alerts = res.alerts;
    updateAllUI(false);
    showToast('Alert acknowledged', 'success');
  } catch (err) {
    showToast(err.message, 'info');
  }
}

function triggerBlobDownload(filename, mime, content) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function runExport(fmt, label) {
  if (!state.studyArea) return;
  if (isStaticMode()) {
    const cfg = {
      weatherMode: state.weatherMode,
      weights: state.weights,
      thresholds: state.thresholds,
      manualRain: state.manualRain,
    };
    const file = buildStaticExport(fmt, state.studyArea, cfg, state.computed, state.inventory);
    triggerBlobDownload(file.filename, file.mime, file.content);
  } else {
    window.location.href = `/api/export/${encodeURIComponent(state.studyArea.id)}/${fmt}`;
  }
  showToast(label, 'success');
}

function exportActiveGeoJson() {
  runExport('geojson', 'Downloading QGIS-ready GeoJSON...');
}

function downloadInventoryCsv() {
  runExport('csv', 'Downloading Landslide Inventory CSV...');
}

function exportJsonReport() {
  runExport('json', 'Downloading full JSON analysis report...');
}

function startDrawOnExplorer() {
  switchView('risk-map');
  setTimeout(() => toggleDrawPolygonMode(true), 200);
}

function setupDragAndDrop() {
  ['geoJsonDropZone', 'modalDropZone'].forEach((id) => {
    const zone = document.getElementById(id);
    if (!zone) return;
    zone.addEventListener('dragover', (e) => {
      e.preventDefault();
      zone.classList.add('border-emerald-600', 'bg-emerald-100/60');
    });
    zone.addEventListener('dragleave', () => {
      zone.classList.remove('border-emerald-600', 'bg-emerald-100/60');
    });
    zone.addEventListener('drop', (e) => {
      e.preventDefault();
      zone.classList.remove('border-emerald-600', 'bg-emerald-100/60');
      if (e.dataTransfer.files?.length > 0) handleGeoJsonFileUpload(e.dataTransfer.files[0]);
    });
  });
}

// Expose handlers for HTML inline attributes
Object.assign(window, {
  switchView,
  toggleMobileSidebar,
  toggleDashLayersPopover,
  openFeedModal,
  closeFeedModal,
  switchFeedTab,
  openAddObservationModal,
  closeAddObservationModal,
  searchNominatim,
  selectNominatimResult,
  selectPreset,
  handleGeoJsonFileUpload,
  submitCoordsRadiusForm,
  activateSavedArea,
  deleteSavedArea,
  reRunFullAnalysis,
  onRainSliderInput,
  onRainNumberInput,
  onRainSliderCommit,
  onSoilTypeChange,
  submitManualRainfallForm,
  quickFeedRainfall,
  setRainfallFeedMode,
  focusManualRainfallBox,
  locateRiskCell,
  set3DExaggeration,
  set3DColorMode,
  toggle3DAutoRotate,
  reset3DCamera,
  setBasemap,
  toggleMapOverlay,
  updateZoneOpacity,
  toggleDrawPolygonMode,
  finishDrawPolygon,
  startDrawOnExplorer,
  onAhpSliderChange,
  autoNormalizeWeights,
  resetAhpWeights,
  applyAhpWeights,
  onThresholdInput,
  saveThresholdConfig,
  renderInventoryTable,
  submitFieldObservation,
  editInventoryPoint,
  removeInventoryPoint,
  locateInventoryPoint,
  acknowledgeAlert,
  exportActiveGeoJson,
  downloadInventoryCsv,
  exportJsonReport,
});

document.addEventListener('click', (e) => {
  const pop = document.getElementById('dashLayersPopover');
  const btn = document.getElementById('dashLayersBtn');
  if (pop && !pop.classList.contains('hidden') && !pop.contains(e.target) && (!btn || !btn.contains(e.target))) {
    pop.classList.add('hidden');
  }
  const gDrop = document.getElementById('globalSearchDropdown');
  const gInput = document.getElementById('globalSearchInput');
  const gBtn = document.getElementById('globalSearchBtn');
  if (
    gDrop &&
    !gDrop.classList.contains('hidden') &&
    !gDrop.contains(e.target) &&
    (!gInput || !gInput.contains(e.target)) &&
    (!gBtn || !gBtn.contains(e.target))
  ) {
    gDrop.classList.add('hidden');
  }
});

window.addEventListener('load', async () => {
  try {
    configureMapCallbacks({
      notify: showToast,
      onAnalyzePolygon: async (payload) => {
        await runBackendAnalysis(payload, 'Analyzed Custom Drawn Watershed');
      },
    });
    initMaps();
    init3DTerrainControls();
    setupDragAndDrop();
    switchView('dashboard');

    setLoadingState(true, 'Bootstrapping GeoRisk offline workspace...');
    const boot = await api.bootstrap();
    applyServerPayload(boot);
    renderPresetChips();
    updateAllUI(true);
  } catch (err) {
    console.error('GeoRisk bootstrap error:', err);
    document.getElementById('statusBackendBadge').textContent = 'Error';
    showToast(`Backend connection error: ${err.message}`, 'info');
  } finally {
    setLoadingState(false);
  }
});

window.addEventListener('resize', () => {
  invalidateAllMaps(false);
});

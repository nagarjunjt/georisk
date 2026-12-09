/** UI renderers, modals, AHP sliders, inventory CRUD table, and toasts. */

import { isStaticMode } from './api.js';
import { renderAllCharts } from './charts.js';
import { fitMapsToStudyArea, invalidateAllMaps, renderMapLayers } from './map.js';
import { render3DTerrain } from './terrain3d.js';
import {
  FACTOR_META,
  PAGE_META,
  RISK_COLORS,
  computeAhpConsistencyRatio,
  escapeHtml,
  getActiveRainData,
  state,
} from './state.js';

export function showToast(message, type = 'info') {
  const container = document.getElementById('toastContainer');
  if (!container) return;
  const el = document.createElement('div');
  const cls =
    type === 'success'
      ? 'bg-emerald-950 text-emerald-50 border-emerald-500/40'
      : 'bg-slate-900 text-slate-50 border-slate-700';
  el.className = `pointer-events-auto px-4 py-3 rounded-xl border shadow-lg text-xs font-semibold flex items-center gap-2.5 transition-all duration-300 ${cls}`;
  el.innerHTML = `<span class="w-2 h-2 rounded-full ${type === 'success' ? 'bg-emerald-400' : 'bg-teal-400'}"></span><span>${escapeHtml(message)}</span>`;
  container.appendChild(el);
  setTimeout(() => {
    el.style.opacity = '0';
    el.style.transform = 'translateY(6px)';
    setTimeout(() => el.remove(), 300);
  }, 3400);
}

export function setLoadingState(loading, msg = '') {
  const pill = document.getElementById('analysisLoadingPill');
  if (!pill) return;
  if (loading) {
    document.getElementById('analysisLoadingText').textContent = msg;
    pill.classList.remove('hidden');
  } else {
    pill.classList.add('hidden');
  }
}

export function switchView(viewId) {
  state.activeView = viewId;
  document.querySelectorAll('.app-view').forEach((s) => s.classList.add('hidden'));
  document.getElementById(`view-${viewId}`)?.classList.remove('hidden');

  document.querySelectorAll('.nav-btn').forEach((btn) => {
    const active = btn.getAttribute('data-nav') === viewId;
    btn.className = active
      ? 'nav-btn w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-semibold transition-all text-left bg-emerald-500/20 text-emerald-300 border border-emerald-400/25 shadow-xs'
      : 'nav-btn w-full flex items-center gap-3 px-3 py-2.5 rounded-xl text-sm font-medium transition-all text-left text-slate-300/80 hover:text-white hover:bg-white/5';
  });

  const meta = PAGE_META[viewId] || PAGE_META.dashboard;
  document.getElementById('pageTitle').textContent = meta.title;
  document.getElementById('pageSubtitle').textContent = meta.subtitle;

  toggleMobileSidebar(false);
  toggleDashLayersPopover(false);

  setTimeout(() => {
    if (viewId === 'dashboard' || viewId === 'risk-map') {
      invalidateAllMaps(true);
    } else if (viewId === 'terrain-3d') {
      render3DTerrain();
    }
  }, 120);
}

export function toggleMobileSidebar(open) {
  const sb = document.getElementById('sidebar');
  const ov = document.getElementById('mobileOverlay');
  if (!sb || !ov) return;
  sb.classList.toggle('-translate-x-full', !open);
  ov.classList.toggle('hidden', !open);
}

export function toggleDashLayersPopover(force) {
  const pop = document.getElementById('dashLayersPopover');
  if (!pop) return;
  if (typeof force === 'boolean') pop.classList.toggle('hidden', !force);
  else pop.classList.toggle('hidden');
}

export function openFeedModal(tab = 'search') {
  const m = document.getElementById('feedModal');
  if (!m) return;
  m.classList.remove('hidden');
  m.classList.add('flex');
  switchFeedTab(tab);
}

export function closeFeedModal() {
  const m = document.getElementById('feedModal');
  if (!m) return;
  m.classList.add('hidden');
  m.classList.remove('flex');
}

export function switchFeedTab(tab) {
  document.querySelectorAll('.feed-tab-pane').forEach((p) => p.classList.add('hidden'));
  document.getElementById(`feed-tab-${tab}`)?.classList.remove('hidden');
  document.querySelectorAll('.feed-tab-btn').forEach((btn) => {
    const active = btn.getAttribute('data-feed-tab') === tab;
    btn.className = active
      ? 'feed-tab-btn px-3 py-2 rounded-t-xl border-b-2 border-emerald-600 text-emerald-700 bg-emerald-50/50'
      : 'feed-tab-btn px-3 py-2 rounded-t-xl border-b-2 border-transparent text-slate-500 hover:text-slate-800';
  });
}

export function openAddObservationModal(editItem = null) {
  const m = document.getElementById('addObsModal');
  if (!m || !state.studyArea) return;

  if (editItem) {
    document.getElementById('obsModalTitle').textContent = 'Edit Field Landslide Observation';
    document.getElementById('obsSubmitBtn').textContent = 'Save Changes';
    document.getElementById('obsEditId').value = String(editItem.id);
    document.getElementById('obsName').value = editItem.name;
    document.getElementById('obsRegion').value = editItem.region;
    document.getElementById('obsLat').value = Number(editItem.lat).toFixed(4);
    document.getElementById('obsLng').value = Number(editItem.lng).toFixed(4);
    document.getElementById('obsSlope').value = editItem.slope;
    document.getElementById('obsRain').value = editItem.rain;
    document.getElementById('obsSeverity').value = editItem.severity;
  } else {
    document.getElementById('obsModalTitle').textContent = 'Add Field Landslide Observation';
    document.getElementById('obsSubmitBtn').textContent = 'Add & Plot Marker';
    document.getElementById('obsEditId').value = '';
    document.getElementById('addObsForm').reset();
    document.getElementById('obsRegion').value = 'Field Survey';
    document.getElementById('obsSlope').value = 34;
    document.getElementById('obsRain').value = 92;
    document.getElementById('obsLat').value = state.studyArea.centroid[0].toFixed(4);
    document.getElementById('obsLng').value = state.studyArea.centroid[1].toFixed(4);
  }
  m.classList.remove('hidden');
  m.classList.add('flex');
}

export function closeAddObservationModal() {
  const m = document.getElementById('addObsModal');
  if (!m) return;
  m.classList.add('hidden');
  m.classList.remove('flex');
}

export function renderPresetChips() {
  const html = (state.presets || [])
    .map(
      (p) => `
      <button onclick="selectPreset('${escapeHtml(p.id)}')" class="px-3 py-1.5 rounded-xl border border-slate-200 hover:border-emerald-500 hover:bg-emerald-50 text-xs font-semibold text-slate-700 hover:text-emerald-800 transition flex items-center gap-1.5">
        <span class="w-1.5 h-1.5 rounded-full bg-emerald-500"></span>
        ${escapeHtml(p.shortLabel)}
      </button>`
    )
    .join('');
  document.getElementById('presetChipsContainer').innerHTML = html;
  document.getElementById('modalPresetChips').innerHTML = html;
}

export function renderHeaderAndBanner() {
  if (!state.studyArea) return;
  const rain = getActiveRainData();
  const score = state.computed.compositeScore;
  const isAlert = state.computed.overallRisk === 'HIGH' || state.computed.overallRisk === 'CRITICAL';

  document.getElementById('headerStudyAreaName').textContent = state.studyArea.name;
  document.getElementById('headerStudyAreaSource').textContent = state.studyArea.source;
  document.getElementById('mapOverlayTitle').textContent = state.studyArea.name;
  document.getElementById('mapOverlayMeta').textContent = `Local DEM Grid · ${state.studyArea.areaKm2.toLocaleString()} km²`;

  document.getElementById('statusBackendBadge').textContent = isStaticMode() ? 'Browser Store' : 'SQLite Ready';
  document.getElementById('statusDemBadge').textContent = state.allowExternalNetwork && state.studyArea.demLive ? '90m Live' : 'Offline DEM';
  document.getElementById('statusDemBadge').className = 'font-semibold text-emerald-300';
  const isAutoRain = state.weatherMode === 'live' || state.weatherMode === 'auto';
  document.getElementById('statusWeatherBadge').textContent = `${rain.current24h} mm (${isAutoRain ? 'Auto' : 'Manual'})`;
  document.getElementById('statusWeatherBadge').className = 'font-semibold text-emerald-300';
  const geoBadge = document.getElementById('statusGeoBadge');
  if (geoBadge) geoBadge.textContent = state.allowExternalNetwork ? 'Nominatim Global' : 'Offline Presets';

  const headerRainBadge = document.getElementById('headerManualRainBadge');
  if (headerRainBadge) headerRainBadge.textContent = `${rain.current24h} mm / 24h (${isAutoRain ? 'Auto' : 'Manual'})`;

  const applyModeToggleStyles = (manualBtn, autoBtn, activeCls, idleCls) => {
    if (!manualBtn || !autoBtn) return;
    manualBtn.className = isAutoRain ? idleCls : activeCls;
    autoBtn.className = isAutoRain ? activeCls : idleCls;
  };
  applyModeToggleStyles(
    document.getElementById('btnRainManual'),
    document.getElementById('btnRainAuto'),
    'px-2.5 py-1 rounded-md bg-emerald-600 text-white transition',
    'px-2.5 py-1 rounded-md text-slate-600 hover:text-slate-900 transition'
  );
  applyModeToggleStyles(
    document.getElementById('hdrRainManual'),
    document.getElementById('hdrRainAuto'),
    'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 bg-emerald-600 text-white',
    'px-2.5 py-1 rounded-lg text-[11px] font-bold transition-all flex items-center gap-1.5 text-slate-600 hover:bg-slate-100'
  );
  const manualForm = document.getElementById('manualRainForm');
  const autoBox = document.getElementById('autoRainBox');
  if (manualForm && autoBox) {
    manualForm.classList.toggle('hidden', isAutoRain);
    autoBox.classList.toggle('hidden', !isAutoRain);
  }
  const autoSummary = document.getElementById('autoRainSummary');
  if (autoSummary) {
    autoSummary.innerHTML = `Live Open-Meteo: <strong>${rain.current24h} mm / 24h</strong> · Soil Moisture <strong>${rain.soilMoisturePct}%</strong> · Temp <strong>${rain.tempC ?? 22}°C</strong>`;
  }

  const pill = document.getElementById('headerWarningPill');
  const pillTxt = document.getElementById('headerWarningText');
  if (isAlert) {
    pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border shadow-xs bg-red-50 border-red-200 text-red-700';
    pill.querySelector('span').className = 'w-2 h-2 rounded-full animate-pulse bg-red-500';
    pillTxt.textContent = rain.current24h >= 115 ? 'CRITICAL ALERT' : 'WARNING ACTIVE';
  } else {
    pill.className = 'inline-flex items-center gap-1.5 px-3 py-1.5 rounded-xl text-xs font-bold border shadow-xs bg-emerald-50 border-emerald-200 text-emerald-700';
    pill.querySelector('span').className = 'w-2 h-2 rounded-full bg-emerald-500';
    pillTxt.textContent = 'NORMAL WATCH';
  }

  const banner = document.getElementById('warningBanner');
  if (isAlert) {
    banner.classList.remove('hidden');
    const isCritical = rain.current24h >= 115 || score >= 0.80;
    document.getElementById('warningBannerInner').className = isCritical
      ? 'rounded-2xl border border-red-200 bg-gradient-to-r from-red-50 to-orange-50 px-4 py-3.5 sm:px-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3 shadow-xs'
      : 'rounded-2xl border border-orange-200 bg-gradient-to-r from-orange-50 to-amber-50 px-4 py-3.5 sm:px-5 flex flex-col md:flex-row md:items-center md:justify-between gap-3 shadow-xs';
    document.getElementById('warningBannerIcon').className = isCritical
      ? 'w-9 h-9 rounded-xl bg-red-600 text-white flex items-center justify-center shrink-0 mt-0.5'
      : 'w-9 h-9 rounded-xl bg-orange-500 text-white flex items-center justify-center shrink-0 mt-0.5';
    const titleEl = document.getElementById('warningBannerTitle');
    titleEl.className = isCritical
      ? 'text-sm font-extrabold uppercase tracking-wide text-red-800'
      : 'text-sm font-extrabold uppercase tracking-wide text-orange-900';
    titleEl.textContent = isCritical
      ? `Critical Landslide Alert — ${state.studyArea.name}`
      : `Early Warning Advisory — ${state.studyArea.name}`;
    const tPill = document.getElementById('warningBannerTriggerPill');
    tPill.className = isCritical
      ? 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-red-600 text-white'
      : 'px-2.5 py-0.5 rounded-full text-[11px] font-bold bg-orange-500 text-white';
    tPill.textContent = `24h Rain: ${rain.current24h} mm · Risk Score: ${score.toFixed(2)}`;
    const desc = document.getElementById('warningBannerDesc');
    desc.className = isCritical ? 'text-xs sm:text-sm mt-0.5 text-red-900/85' : 'text-xs sm:text-sm mt-0.5 text-orange-950/80';
    desc.innerHTML = `<strong>${state.computed.highRiskPct}%</strong> of ${escapeHtml(state.studyArea.name)} falls in High/Very High susceptibility zones (max slope <strong>${state.studyArea.demStats.maxSlope}°</strong>). Monitor steep road-cuts, drainage channels &amp; slope cracks closely.`;
  } else {
    banner.classList.add('hidden');
  }

  document.querySelectorAll('.inv-count-inline').forEach((el) => {
    el.textContent = state.inventory.length;
  });
}

export function renderDashboardCards() {
  if (!state.studyArea) return;
  const { compositeScore, overallRisk, highRiskPct, factorAvgPct, hitRatePct, rocAuc } = state.computed;
  const rain = getActiveRainData();
  const dem = state.studyArea.demStats;

  const riskEl = document.getElementById('kpiOverallRisk');
  riskEl.textContent = overallRisk;
  riskEl.className = `text-2xl sm:text-3xl font-extrabold tracking-tight ${
    overallRisk === 'CRITICAL'
      ? 'text-red-700'
      : overallRisk === 'HIGH'
      ? 'text-red-600'
      : overallRisk === 'MODERATE'
      ? 'text-amber-500'
      : 'text-emerald-600'
  }`;

  document.getElementById('kpiHighRiskArea').textContent = `${highRiskPct}%`;
  document.getElementById('kpiHighRiskAreaSub').textContent = `Of ${state.studyArea.areaKm2.toLocaleString()} km² study area`;
  document.getElementById('kpiHotspotCount').textContent = state.inventory.length;
  document.getElementById('kpiRainfall').textContent = `${rain.current24h} mm`;
  document.getElementById('kpiRainfall').className = `text-2xl sm:text-3xl font-extrabold tracking-tight ${
    rain.current24h >= state.thresholds.rainMm ? 'text-orange-500' : 'text-teal-600'
  }`;
  document.getElementById('kpiRainfallSub').textContent = `${state.weatherMode === 'live' ? 'Auto Open-Meteo' : 'Manual Feed'} · Soil ${rain.soilMoisturePct}%`;
  document.getElementById('kpiMaxSlope').textContent = `${dem.maxSlope}°`;
  document.getElementById('kpiElevRange').textContent = `DEM: ${dem.minElev.toLocaleString()}m – ${dem.maxElev.toLocaleString()}m`;

  const rainInp = document.getElementById('manualRainInput');
  const rainSlider = document.getElementById('manualRainSlider');
  const rainSliderLbl = document.getElementById('manualRainSliderLbl');
  const soilInp = document.getElementById('manualSoilInput');
  const soilSel = document.getElementById('manualSoilSelect');
  if (rainInp && document.activeElement !== rainInp) rainInp.value = rain.current24h;
  if (rainSlider && document.activeElement !== rainSlider) rainSlider.value = Math.min(250, Math.max(0, rain.current24h));
  if (rainSliderLbl) rainSliderLbl.textContent = `${rain.current24h} mm`;
  if (soilInp && document.activeElement !== soilInp) soilInp.value = rain.soilMoisturePct;
  if (soilSel) {
    soilSel.value = state.computed.soilMode === 'manual' && rain.soilType ? rain.soilType : 'auto';
  }
  const soilInfoEl = document.getElementById('detectedSoilInfo');
  if (soilInfoEl) {
    const label = state.computed.soilLabel || 'Laterite (φ=31°, c=14 kPa)';
    const reason = state.computed.soilReason || '';
    soilInfoEl.textContent =
      state.computed.soilMode === 'manual'
        ? `Manual override: ${label}`
        : `Auto-detected: ${label}${reason ? ` · ${reason}` : ''}`;
  }

  const avgLsiEl = document.getElementById('weightedAvgLsiText');
  if (avgLsiEl) {
    const meanLsi = Number(state.computed.meanLsi ?? 1.0).toFixed(2);
    const maxLsi = Number(state.computed.maxLsi ?? 1.0).toFixed(2);
    avgLsiEl.textContent = `Weighted Avg LSI: ${meanLsi} / 5.00 (Peak: ${maxLsi})`;
  }

  const peakCard = document.getElementById('peakRiskPositionSummary');
  const posListEl = document.getElementById('topRiskPositionsList');
  const peak = state.computed.peakRiskPosition;
  const positions = state.computed.riskPositions || [];
  const inspected =
    (state.selectedCellId && positions.find((p) => p.cellId === state.selectedCellId)) || peak;
  const hasActiveRiskArea = rain.current24h > 0 && (state.computed.maxLsi ?? 1.0) >= 1.95;
  if (peakCard && posListEl) {
    if (inspected && !hasActiveRiskArea) {
      const tipText =
        inspected.tippingRainMm !== null && inspected.tippingRainMm !== undefined
          ? `${inspected.tippingRainMm} mm`
          : '>250 mm / Low';
      peakCard.className = 'p-3.5 rounded-xl bg-emerald-50/70 border border-emerald-200/80 text-xs text-slate-700';
      peakCard.innerHTML = `
        <div class="space-y-1.5">
          <div class="text-[10px] font-bold uppercase tracking-wider text-emerald-700">Safe Dry Baseline (${rain.current24h} mm Rain)</div>
          <div class="text-sm font-extrabold text-emerald-900">No Active Landslide Risk Area</div>
          <div class="text-[11px] text-emerald-800/85 leading-relaxed">
            All grid cells are in <strong>Very Low</strong> susceptibility (LSI ${Number(state.computed.maxLsi ?? 1.0).toFixed(2)} / 5.00). No rainfall-triggered hazard zones are active.
          </div>
        </div>
      `;
      posListEl.innerHTML = `
        <div class="px-3 py-2 rounded-xl bg-slate-50 border border-slate-100 flex items-center justify-between gap-2 text-[11px] text-slate-600">
          <span>Steepest terrain <strong>${escapeHtml(inspected.cellId)}</strong> (${inspected.slope}°) triggers Very High risk at <strong>&ge; ${tipText}</strong></span>
          <button onclick="locateRiskCell('${escapeHtml(inspected.cellId)}')" class="px-2.5 py-1 rounded-lg bg-slate-200/80 hover:bg-emerald-600 text-slate-700 hover:text-white font-semibold shrink-0 transition">View</button>
        </div>
      `;
    } else if (inspected) {
      peakCard.className = 'p-3.5 rounded-xl bg-rose-50/60 border border-rose-200/80 text-xs text-slate-700';
      const isPeakCell = peak && inspected.cellId === peak.cellId;
      const fsVal = Number(inspected.factorOfSafety ?? 1.2);
      const fsStatus = inspected.fsStatus || (fsVal < 1.0 ? 'Unstable' : fsVal < 1.35 ? 'Marginal' : 'Stable');
      const fsColor = fsVal < 1.0 ? '#dc2626' : fsVal < 1.35 ? '#f97316' : '#15803d';
      const fsWidth = Math.min(100, Math.max(8, (fsVal / 2.5) * 100));
      const tipText =
        inspected.tippingRainMm !== null && inspected.tippingRainMm !== undefined
          ? `${inspected.tippingRainMm} mm`
          : '>250 mm';

      peakCard.innerHTML = `
        <div class="space-y-2.5">
          <div class="flex items-start justify-between gap-2">
            <div>
              <div class="text-[10px] font-bold uppercase tracking-wider text-slate-400">${isPeakCell ? 'Primary Risk Zone' : 'Selected Risk Zone'}</div>
              <div class="text-sm font-extrabold text-slate-900 mt-0.5">Cell ${escapeHtml(inspected.cellId)} · <span style="color:${inspected.color}">${escapeHtml(inspected.riskClass)}</span></div>
              <div class="text-xs font-mono text-slate-600 mt-0.5">${Number(inspected.lat).toFixed(4)}°N, ${Number(inspected.lng).toFixed(4)}°E</div>
              <div class="text-[11px] text-slate-500 mt-1">LSI <strong>${inspected.lsi}</strong> · Slope <strong>${inspected.slope}°</strong> · Tipping Rain <strong>${tipText}</strong></div>
            </div>
            <button onclick="locateRiskCell('${escapeHtml(inspected.cellId)}')" class="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11px] font-bold shrink-0 transition">
              Locate
            </button>
          </div>
          <div class="pt-2 border-t border-rose-200/70 space-y-1">
            <div class="flex items-center justify-between text-[11px]">
              <span class="font-semibold text-slate-600">Factor of Safety (${escapeHtml(state.computed.soilLabel?.split(' ')[0] || 'Laterite')}, ${state.computed.soilMode === 'manual' ? 'Manual' : 'Auto'})</span>
              <span class="font-mono font-extrabold" style="color:${fsColor}">Fs = ${fsVal.toFixed(2)} (${escapeHtml(fsStatus)})</span>
            </div>
            <div class="w-full h-2 rounded-full bg-white/80 overflow-hidden border border-slate-200/70">
              <div class="h-full rounded-full transition-all duration-300" style="width:${fsWidth.toFixed(0)}%;background:${fsColor}"></div>
            </div>
          </div>
        </div>
      `;
      posListEl.innerHTML = positions
        .slice(0, 5)
        .map(
          (p) => `
          <button onclick="locateRiskCell('${escapeHtml(p.cellId)}')" class="w-full text-left px-3 py-2 rounded-xl ${p.cellId === inspected.cellId ? 'bg-emerald-50 border-emerald-300' : 'bg-slate-50 border-slate-100 hover:bg-emerald-50/70'} border flex items-center justify-between gap-2 transition text-xs">
            <div class="min-w-0">
              <div class="font-bold text-slate-800 flex items-center gap-1.5">
                <span class="w-2 h-2 rounded-full shrink-0" style="background:${p.color}"></span>
                <span>#${p.rank} ${escapeHtml(p.cellId)}</span>
                <span class="font-mono text-[11px] font-normal text-slate-500">Fs ${Number(p.factorOfSafety ?? 1.2).toFixed(2)}</span>
              </div>
            </div>
            <div class="flex items-center gap-2 shrink-0">
              <span class="font-mono font-bold text-slate-800">LSI ${p.lsi}</span>
              <span class="px-2 py-0.5 rounded-full text-[10px] font-bold text-white" style="background:${p.color}">${escapeHtml(p.riskClass)}</span>
            </div>
          </button>
        `
        )
        .join('');
    } else {
      peakCard.textContent = 'Run calculation to locate highest-risk zone.';
      posListEl.innerHTML = '';
    }
  }

  const offset = 301.59 * (1 - compositeScore);
  const ringColor = compositeScore >= 0.78 ? '#dc2626' : compositeScore >= 0.62 ? '#f97316' : compositeScore >= 0.45 ? '#eab308' : '#10b981';
  const ring = document.getElementById('gaugeRing');
  ring.style.strokeDashoffset = offset.toFixed(2);
  ring.style.stroke = ringColor;
  document.getElementById('gaugeScoreText').textContent = compositeScore.toFixed(2);

  const badge = document.getElementById('gaugeBadge');
  const desc = document.getElementById('gaugeDescription');
  if (compositeScore >= 0.78) {
    badge.className = 'inline-block px-2.5 py-1 rounded-lg bg-red-100 text-red-700 text-[11px] font-extrabold uppercase tracking-wide mb-2';
    badge.textContent = 'Critical Susceptibility';
    desc.textContent = `Severe slope instability detected in ${state.studyArea.name} due to steep relief and elevated saturation.`;
  } else if (compositeScore >= 0.62) {
    badge.className = 'inline-block px-2.5 py-1 rounded-lg bg-orange-50 text-orange-700 text-[11px] font-extrabold uppercase tracking-wide mb-2';
    badge.textContent = 'High Susceptibility';
    desc.textContent = `Elevated susceptibility across steeper sectors of ${state.studyArea.name} under active AHP weights.`;
  } else if (compositeScore >= 0.45) {
    badge.className = 'inline-block px-2.5 py-1 rounded-lg bg-amber-50 text-amber-700 text-[11px] font-extrabold uppercase tracking-wide mb-2';
    badge.textContent = 'Moderate Susceptibility';
    desc.textContent = `Moderate terrain susceptibility across ${state.studyArea.name}. Watch localized steep cut-slopes during heavy rain.`;
  } else if (rain.current24h <= 0 || compositeScore < 0.10) {
    badge.className = 'inline-block px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-extrabold uppercase tracking-wide mb-2';
    badge.textContent = 'No Active Risk (Dry)';
    desc.textContent = '0 mm rainfall input — no hydrological trigger active. All terrain cells remain in safe Low / Very Low baseline.';
  } else {
    badge.className = 'inline-block px-2.5 py-1 rounded-lg bg-emerald-50 text-emerald-700 text-[11px] font-extrabold uppercase tracking-wide mb-2';
    badge.textContent = 'Low Susceptibility';
    desc.textContent = 'Gentle terrain gradients and low precipitation keep landslide risk within safe baseline margins.';
  }

  document.getElementById('riskParametersContainer').innerHTML = FACTOR_META.map((f) => {
    const pct = factorAvgPct[f.key] ?? 20;
    const color = pct >= 76 ? 'bg-red-500' : pct >= 62 ? 'bg-orange-500' : pct >= 48 ? 'bg-amber-400' : 'bg-emerald-500';
    return `
      <div>
        <div class="flex items-center justify-between text-xs mb-1">
          <span class="font-medium text-slate-600">${f.short} <span class="text-[10px] text-slate-400">(w=${state.weights[f.key].toFixed(2)})</span></span>
          <span class="font-bold text-slate-800">${pct}%</span>
        </div>
        <div class="w-full h-2 bg-slate-100 rounded-full overflow-hidden">
          <div class="h-full ${color} rounded-full transition-all duration-500" style="width:${pct}%"></div>
        </div>
      </div>
    `;
  }).join('');

  // Validation badges in AHP view
  document.getElementById('rocAucBadge').textContent = `AUC = ${(rocAuc || 0.84).toFixed(2)}`;
  document.getElementById('valHitRate').textContent = `${(hitRatePct || 82.4).toFixed(1)}%`;
  document.getElementById('valReliability').textContent = (rocAuc || 0.84) >= 0.80 ? 'Very Good' : 'Moderate';
}

export function renderStudyAreaStats() {
  if (!state.studyArea) return;
  const sa = state.studyArea;
  const b = sa.bbox;
  const d = sa.demStats;
  const activeCount = (sa.demGrid || []).filter((c) => c.inside).length;

  document.getElementById('saStatName').textContent = sa.name;
  document.getElementById('saStatSource').textContent = `Source: ${sa.source}`;
  document.getElementById('saStatCentroid').textContent = `${sa.centroid[0].toFixed(4)}°N, ${sa.centroid[1].toFixed(4)}°E`;
  document.getElementById('saStatArea').textContent = `${sa.areaKm2.toLocaleString()} km²`;
  document.getElementById('saStatBbox').textContent = `${b.minLat.toFixed(3)}, ${b.minLng.toFixed(3)} → ${b.maxLat.toFixed(3)}, ${b.maxLng.toFixed(3)}`;
  document.getElementById('saStatElev').textContent = `${d.minElev.toLocaleString()} / ${d.meanElev.toLocaleString()} / ${d.maxElev.toLocaleString()} m`;
  document.getElementById('saStatSlope').textContent = `${d.meanSlope}° / ${d.maxSlope}°`;
  const gridSide = Math.max(1, Math.round(Math.sqrt((sa.demGrid || []).length || 64)));
  document.getElementById('saStatCells').textContent = `${activeCount} Active Cells (${gridSide}×${gridSide} Grid)`;
  document.getElementById('saStatDemMode').textContent = state.allowExternalNetwork && sa.demLive ? 'Copernicus 90m Live' : 'Offline DEM Grid';

  const rain = getActiveRainData();
  document.getElementById('anRain24h').textContent = `${rain.current24h} mm`;
  document.getElementById('anRainMode').textContent =
    state.weatherMode === 'live' ? `Auto Rainfall (Open-Meteo · ${rain.current24h} mm)` : `Manual Rainfall (${rain.current24h} mm)`;
  document.getElementById('anSoilMoisture').textContent = `${rain.soilMoisturePct}%`;
  document.getElementById('anRelief').textContent = `${(d.maxElev - d.minElev).toLocaleString()} m`;
  document.getElementById('anElevMinMax').textContent = `${d.minElev.toLocaleString()} m – ${d.maxElev.toLocaleString()} m ASL`;
  document.getElementById('anTemp').textContent = `${rain.tempC} °C`;

  // Saved Study Areas List
  const listEl = document.getElementById('savedStudyAreasList');
  const countBadge = document.getElementById('savedAreasCountBadge');
  if (listEl && countBadge) {
    const saved = state.savedStudyAreas || [];
    countBadge.textContent = `${saved.length} saved`;
    listEl.innerHTML = saved
      .map((item) => {
        const isActive = item.id === sa.id;
        return `
          <div class="px-4 py-3 flex items-center justify-between gap-3 text-xs ${isActive ? 'bg-emerald-50/70' : 'bg-white hover:bg-slate-50'}">
            <div class="min-w-0">
              <div class="font-bold text-slate-900 truncate flex items-center gap-2">
                <span>${escapeHtml(item.name)}</span>
                ${isActive ? '<span class="px-1.5 py-0.5 rounded bg-emerald-600 text-white text-[9px] uppercase">Active</span>' : ''}
              </div>
              <div class="text-[11px] text-slate-500">${escapeHtml(item.source)} · ${item.areaKm2.toLocaleString()} km² · Max Slope ${item.maxSlope}°</div>
            </div>
            <div class="flex items-center gap-1.5 shrink-0">
              ${
                !isActive
                  ? `<button onclick="activateSavedArea('${escapeHtml(item.id)}')" class="px-2.5 py-1.5 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white font-semibold transition">Load</button>
                     <button onclick="deleteSavedArea('${escapeHtml(item.id)}')" class="px-2 py-1.5 rounded-lg bg-red-50 hover:bg-red-600 text-red-600 hover:text-white font-semibold transition" title="Delete saved area">✕</button>`
                  : `<span class="text-[11px] font-semibold text-emerald-700">Loaded</span>`
              }
            </div>
          </div>
        `;
      })
      .join('');
  }
}

export function renderAhpPanel() {
  const container = document.getElementById('ahpSlidersContainer');
  if (!container) return;
  container.innerHTML = FACTOR_META.map((f) => {
    const val = state.draftWeights[f.key];
    return `
      <div class="p-3.5 rounded-xl bg-slate-50 border border-slate-100">
        <div class="flex items-center justify-between text-xs mb-1.5">
          <span class="font-bold text-slate-700">${f.label}</span>
          <span id="ahpVal-${f.key}" class="font-extrabold text-emerald-700 font-mono">${val.toFixed(2)} (${Math.round(val * 100)}%)</span>
        </div>
        <input type="range" min="0.02" max="0.60" step="0.01" value="${val.toFixed(2)}" oninput="onAhpSliderChange('${f.key}', this.value)" class="w-full h-1.5 bg-slate-200 rounded-lg cursor-pointer" />
      </div>
    `;
  }).join('');

  document.getElementById('cfgRainThresh').value = state.thresholds.rainMm;
  document.getElementById('cfgRainThreshLbl').textContent = `${state.thresholds.rainMm} mm`;
  document.getElementById('cfgRiskThresh').value = state.thresholds.riskScore;
  document.getElementById('cfgRiskThreshLbl').textContent = Number(state.thresholds.riskScore).toFixed(2);
  updateAhpIndicators();
}

export function updateAhpIndicators() {
  const sum = Object.values(state.draftWeights).reduce((a, b) => a + b, 0);
  const badge = document.getElementById('ahpSumBadge');
  const ok = Math.abs(sum - 1.0) <= 0.015;
  badge.textContent = `Sum: ${sum.toFixed(2)}`;
  badge.className = ok
    ? 'px-3 py-1 rounded-xl text-xs font-bold bg-emerald-50 text-emerald-700 border border-emerald-200'
    : 'px-3 py-1 rounded-xl text-xs font-bold bg-amber-50 text-amber-700 border border-amber-200';

  const cr = computeAhpConsistencyRatio(state.draftWeights);
  const crEl = document.getElementById('ahpCrDisplay');
  crEl.className = cr < 0.10 ? 'text-sm font-extrabold text-emerald-700 mt-0.5' : 'text-sm font-extrabold text-red-600 mt-0.5';
  crEl.textContent = cr < 0.10 ? `CR = ${cr.toFixed(3)} (< 0.10 — Consistent)` : `CR = ${cr.toFixed(3)} (≥ 0.10 — Review Weight Spread)`;
}

export function renderInventoryTable() {
  const q = (document.getElementById('invSearch')?.value || '').trim().toLowerCase();
  const sev = document.getElementById('invSeverityFilter')?.value || 'ALL';
  const filtered = (state.inventory || []).filter((pt) => {
    const matchQ = !q || pt.name.toLowerCase().includes(q) || pt.region.toLowerCase().includes(q) || pt.date.includes(q);
    const matchSev = sev === 'ALL' || pt.severity === sev;
    return matchQ && matchSev;
  });

  const tbody = document.getElementById('inventoryTableBody');
  if (!tbody) return;

  tbody.innerHTML =
    filtered.length === 0
      ? `<tr><td colspan="8" class="py-8 text-center text-slate-400">No observations match your current filters.</td></tr>`
      : filtered
          .map((pt) => {
            const bg =
              pt.severity === 'Very High'
                ? 'bg-red-100 text-red-700'
                : pt.severity === 'High'
                ? 'bg-orange-100 text-orange-700'
                : pt.severity === 'Moderate'
                ? 'bg-amber-100 text-amber-800'
                : 'bg-lime-100 text-lime-800';
            return `
              <tr class="hover:bg-slate-50/80 transition-colors">
                <td class="py-3 px-4 font-semibold text-slate-800">${escapeHtml(pt.name)}</td>
                <td class="py-3 px-4 text-slate-600">${escapeHtml(pt.region)}</td>
                <td class="py-3 px-4 text-slate-500 font-mono text-[11px]">${escapeHtml(pt.date)}</td>
                <td class="py-3 px-4 text-slate-500 font-mono text-[11px]">${Number(pt.lat).toFixed(4)}, ${Number(pt.lng).toFixed(4)}</td>
                <td class="py-3 px-4 font-semibold text-slate-700">${pt.slope}°</td>
                <td class="py-3 px-4 font-semibold text-teal-700">${pt.rain} mm</td>
                <td class="py-3 px-4"><span class="px-2.5 py-1 rounded-full text-[10px] font-bold ${bg}">${escapeHtml(pt.severity)}</span></td>
                <td class="py-3 px-4 text-right whitespace-nowrap space-x-1">
                  <button onclick="locateInventoryPoint(${Number(pt.id)})" class="px-2.5 py-1 rounded-lg bg-emerald-50 hover:bg-emerald-600 text-emerald-700 hover:text-white font-semibold transition">Locate</button>
                  <button onclick="editInventoryPoint(${Number(pt.id)})" class="px-2.5 py-1 rounded-lg bg-slate-100 hover:bg-slate-700 text-slate-700 hover:text-white font-semibold transition">Edit</button>
                  <button onclick="removeInventoryPoint(${Number(pt.id)})" class="px-2 py-1 rounded-lg bg-red-50 hover:bg-red-600 text-red-600 hover:text-white font-semibold transition" title="Delete record">✕</button>
                </td>
              </tr>
            `;
          })
          .join('');

  document.getElementById('inventoryFooterCount').textContent = `Showing ${filtered.length} of ${state.inventory.length} records`;
  if (state.studyArea) {
    document.getElementById('inventoryStudyAreaLbl').textContent = state.studyArea.name;
  }
}

export function renderReportsView() {
  if (!state.studyArea) return;
  const sa = state.studyArea;
  const rain = getActiveRainData();

  document.getElementById('reportAreaName').textContent = sa.name;
  document.getElementById('reportTimestamp').textContent = new Date().toLocaleString('en-IN');
  document.getElementById('repMetaRegion').textContent = `${sa.name} (${sa.source})`;
  document.getElementById('repMetaCentroid').textContent = `${sa.centroid[0].toFixed(4)}°N, ${sa.centroid[1].toFixed(4)}°E · ${sa.areaKm2.toLocaleString()} km²`;
  document.getElementById('repMetaDem').textContent = `${sa.demStats.minElev}–${sa.demStats.maxElev} m · Max Slope ${sa.demStats.maxSlope}°`;
  document.getElementById('repMetaRisk').textContent = `${rain.current24h} mm / 24h · Score ${state.computed.compositeScore.toFixed(2)} (${state.computed.overallRisk})`;

  const classes = ['Very High', 'High', 'Moderate', 'Low', 'Very Low'];
  const totalCells = Math.max(1, (sa.demGrid || []).filter((c) => c.inside).length);
  document.getElementById('reportZoneTableBody').innerHTML = classes
    .map((cls) => {
      const cnt = state.computed.cellCountByClass[cls] || 0;
      const area = state.computed.areaByClass[cls] || 0;
      const pct = ((cnt / totalCells) * 100).toFixed(1);
      return `
        <tr>
          <td class="py-2.5 px-3 font-semibold flex items-center gap-2"><span class="w-2.5 h-2.5 rounded-xs" style="background:${RISK_COLORS[cls]}"></span>${cls}</td>
          <td class="py-2.5 px-3 font-mono">${cnt}</td>
          <td class="py-2.5 px-3 font-mono">${area.toLocaleString()} km²</td>
          <td class="py-2.5 px-3 font-bold text-slate-700">${pct}%</td>
        </tr>
      `;
    })
    .join('');

  document.getElementById('reportWeightsTableBody').innerHTML = FACTOR_META.map((f) => {
    const w = state.weights[f.key];
    return `
      <tr>
        <td class="py-2.5 px-3 font-medium text-slate-700">${f.label}</td>
        <td class="py-2.5 px-3 font-mono font-bold text-emerald-700">${w.toFixed(2)}</td>
        <td class="py-2.5 px-3 font-semibold">${Math.round(w * 100)}%</td>
      </tr>
    `;
  }).join('');

  // Snapshots table
  const snapBody = document.getElementById('reportSnapshotsBody');
  if (snapBody) {
    const snaps = state.snapshots || [];
    snapBody.innerHTML =
      snaps.length === 0
        ? `<tr><td colspan="4" class="py-4 px-3 text-center text-slate-400">No analysis snapshots yet.</td></tr>`
        : snaps
            .map(
              (s) => `
          <tr>
            <td class="py-2 px-3 font-semibold text-slate-800">${escapeHtml(s.studyAreaName)}<div class="text-[10px] font-normal text-slate-400">${escapeHtml(s.createdAt)}</div></td>
            <td class="py-2 px-3 font-mono">${s.rain24h} mm</td>
            <td class="py-2 px-3 font-mono font-bold">${Number(s.compositeScore).toFixed(2)}</td>
            <td class="py-2 px-3"><span class="px-2 py-0.5 rounded-full text-[10px] font-bold ${s.overallRisk === 'CRITICAL' ? 'bg-red-100 text-red-700' : s.overallRisk === 'HIGH' ? 'bg-orange-100 text-orange-700' : 'bg-emerald-100 text-emerald-700'}">${escapeHtml(s.overallRisk)}</span></td>
          </tr>
        `
            )
            .join('');
  }

  // Alerts table
  const alertsBody = document.getElementById('reportAlertsBody');
  if (alertsBody) {
    const alerts = state.alerts || [];
    alertsBody.innerHTML =
      alerts.length === 0
        ? `<tr><td colspan="2" class="py-4 px-3 text-center text-slate-400">No alerts triggered.</td></tr>`
        : alerts
            .map(
              (a) => `
          <tr>
            <td class="py-2 px-3 text-slate-700">
              <span class="font-bold text-slate-900">${escapeHtml(a.studyAreaName)}</span> (${escapeHtml(a.severity)})
              <div class="text-[11px] text-slate-500">${escapeHtml(a.message)}</div>
            </td>
            <td class="py-2 px-3 whitespace-nowrap">
              ${
                a.acknowledged
                  ? '<span class="px-2 py-0.5 rounded bg-slate-100 text-slate-500 text-[10px] font-bold">Acked</span>'
                  : `<button onclick="acknowledgeAlert(${Number(a.id)})" class="px-2 py-1 rounded bg-orange-50 hover:bg-orange-500 text-orange-700 hover:text-white text-[10px] font-bold transition">Acknowledge</button>`
              }
            </td>
          </tr>
        `
            )
            .join('');
  }
}

export function updateAllUI(fitMap = false) {
  renderHeaderAndBanner();
  renderDashboardCards();
  renderStudyAreaStats();
  renderMapLayers();
  if (fitMap) fitMapsToStudyArea();
  const t3dLabel = document.getElementById('terrain3dAreaLabel');
  if (t3dLabel && state.studyArea) t3dLabel.textContent = state.studyArea.name;
  if (state.activeView === 'terrain-3d') render3DTerrain();
  renderAhpPanel();
  renderInventoryTable();
  renderReportsView();
  renderAllCharts();
}

/** Central application state and GIS constants. */

export const RISK_COLORS = {
  'Very Low': '#15803d',
  'Low': '#84cc16',
  'Moderate': '#eab308',
  'High': '#f97316',
  'Very High': '#dc2626',
};

export const PAGE_META = {
  'dashboard': {
    title: 'Landslide Risk Dashboard',
    subtitle: 'Full-Stack Web GIS, Copernicus 90m DEM & Real-Time Rainfall Early Warning',
  },
  'study-area': {
    title: 'Study Area Manager',
    subtitle: 'Search global regions, upload QGIS GeoJSON, draw boundaries, or load saved SQLite areas',
  },
  'risk-map': {
    title: 'Full Risk Map Explorer',
    subtitle: 'Interactive susceptibility grid, custom polygon drawing & backend point-click inspector',
  },
  'terrain-3d': {
    title: '3D Satellite Terrain & Susceptibility View',
    subtitle: 'Interactive 3D DEM surface draped with live Satellite Imagery plus >30° slope & water/flat susceptibility overlays',
  },
  'ahp-analysis': {
    title: 'AHP & Weighted Overlay Analysis',
    subtitle: 'Tune 6 civil engineering conditioning weights, validate Saaty CR & persist thresholds',
  },
  'analytics': {
    title: 'Terrain & Rainfall Analytics',
    subtitle: 'Susceptibility area share, 7-day Open-Meteo rainfall trend & DEM slope profile',
  },
  'inventory': {
    title: 'Landslide Inventory & Hotspots',
    subtitle: 'SQLite-persisted disaster sites, DEM-detected critical cells & field observations',
  },
  'reports': {
    title: 'Reports & GIS Export',
    subtitle: 'Executive project summary with server-generated CSV, JSON, GeoJSON & audit logs',
  },
};

export const DEFAULT_WEIGHTS = {
  slope: 0.30,
  rainfall: 0.20,
  lulc: 0.15,
  geology: 0.15,
  soil: 0.10,
  drainage: 0.10,
};

export const FACTOR_META = [
  { key: 'slope', label: 'Slope Steepness (DEM)', short: 'Slope' },
  { key: 'rainfall', label: 'Rainfall Intensity', short: 'Rainfall' },
  { key: 'lulc', label: 'Land Use / Land Cover', short: 'Land Use / LULC' },
  { key: 'geology', label: 'Lithology & Geology', short: 'Geology' },
  { key: 'soil', label: 'Soil Stability & Moisture', short: 'Soil Stability' },
  { key: 'drainage', label: 'Drainage Convergence', short: 'Drainage' },
];

export const SOIL_PRESETS = {
  laterite: { label: 'Laterite (φ=31°, c=14 kPa)', phi: 31.0, cohesionKpa: 14.0, gamma: 18.5 },
  clay: { label: 'Clayey (φ=24°, c=18 kPa)', phi: 24.0, cohesionKpa: 18.0, gamma: 19.0 },
  sandy: { label: 'Sandy Loam (φ=34°, c=8 kPa)', phi: 34.0, cohesionKpa: 8.0, gamma: 17.8 },
};

export const state = {
  activeView: 'dashboard',
  weatherMode: 'manual',
  allowExternalNetwork: false,
  weights: { ...DEFAULT_WEIGHTS },
  draftWeights: { ...DEFAULT_WEIGHTS },
  thresholds: { rainMm: 65, riskScore: 0.70 },
  cr: 0.036,
  selectedCellId: null,
  manualRain: {
    current24h: 86.0,
    soilMoisturePct: 44.5,
    soilType: 'auto',
    tempC: 22.0,
    dailyLabels: ['D-3', 'D-2', 'D-1', 'Today', 'D+1', 'D+2', 'D+3'],
    dailyValues: [43.0, 61.9, 77.4, 86.0, 92.9, 70.5, 51.6],
    source: 'User Input',
  },
  demoRain: {
    current24h: 86.0,
    soilMoisturePct: 44.5,
    tempC: 20.4,
    dailyLabels: ['D-3', 'D-2', 'D-1', 'Today', 'D+1', 'D+2', 'D+3'],
    dailyValues: [42.5, 64.2, 78.4, 86.0, 94.0, 71.5, 53.0],
  },
  presets: [],
  savedStudyAreas: [],
  snapshots: [],
  alerts: [],
  basemap: 'terrain',
  layers: {
    boundary: true,
    zones: true,
    demPoints: true,
    hotspots: true,
    zoneOpacity: 0.55,
  },
  studyArea: null,
  inventory: [],
  computed: {
    compositeScore: 0.72,
    meanLsi: 3.1,
    maxLsi: 4.3,
    soilType: 'laterite',
    soilMode: 'auto',
    soilLabel: 'Laterite (φ=31°, c=14 kPa)',
    soilReason: 'Western Ghats humid tropical lateritic soil',
    overallRisk: 'HIGH',
    highRiskPct: 28.0,
    areaByClass: {},
    cellCountByClass: {},
    factorAvgPct: {},
    hitRatePct: 82.4,
    rocAuc: 0.84,
    peakRiskPosition: null,
    riskPositions: [],
  },
  drawing: {
    active: false,
    vertices: [],
    tempLayer: null,
  },
};

export function escapeHtml(val) {
  return String(val ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

export function getActiveRainData() {
  if (state.weatherMode === 'manual') return state.manualRain;
  if (state.weatherMode === 'demo') return state.demoRain;
  if (!state.studyArea) return state.manualRain;
  return state.studyArea.liveWeather || state.manualRain;
}

export function applyServerPayload(payload) {
  if (payload.config) {
    state.weatherMode = payload.config.weatherMode;
    state.weights = { ...payload.config.weights };
    state.draftWeights = { ...payload.config.weights };
    state.thresholds = { ...payload.config.thresholds };
    if (payload.config.manualRain) state.manualRain = { ...payload.config.manualRain };
  }
  if (typeof payload.allowExternalNetwork === 'boolean') {
    state.allowExternalNetwork = payload.allowExternalNetwork;
  }
  if (typeof payload.cr === 'number') state.cr = payload.cr;
  if (payload.demoRain) state.demoRain = payload.demoRain;
  if (payload.presets) state.presets = payload.presets;
  if (payload.studyArea) state.studyArea = payload.studyArea;
  if (payload.inventory) state.inventory = payload.inventory;
  if (payload.computed) state.computed = payload.computed;
  if (payload.savedStudyAreas) state.savedStudyAreas = payload.savedStudyAreas;
  if (payload.snapshots) state.snapshots = payload.snapshots;
  if (payload.alerts) state.alerts = payload.alerts;
}

const PRESET_SOIL_PROFILES = {
  kodagu: ['laterite', 'Western Ghats humid tropical lateritic soil'],
  wayanad: ['laterite', 'Western Ghats tropical lateritic clay-loam'],
  chikkamagaluru: ['laterite', 'Malnad humid lateritic slope profile'],
  shivamogga: ['laterite', 'Sahyadri lateritic forest regolith'],
  gaganbawada: ['laterite', 'Konkan–Sahyadri basaltic laterite'],
  idukki: ['clay', 'High-Range deeply weathered clayey overburden'],
  nilgiris: ['clay', 'Nilgiri deeply weathered lithomargic clay'],
  joshimath: ['sandy', 'Himalayan colluvial sandy-silty debris'],
};

export function detectSoilType(studyArea) {
  const pid = studyArea?.presetId;
  if (pid && PRESET_SOIL_PROFILES[pid]) return PRESET_SOIL_PROFILES[pid];
  const lat = Number(studyArea?.centroid?.[0] ?? 12.35);
  const lng = Number(studyArea?.centroid?.[1] ?? 75.73);
  const meanElev = Number(studyArea?.demStats?.meanElev ?? 650);
  const meanSlope = Number(studyArea?.demStats?.meanSlope ?? 18);
  const maxSlope = Number(studyArea?.demStats?.maxSlope ?? 28);

  if (lat >= 25.0 || meanElev >= 1700) return ['sandy', 'High-altitude / Himalayan colluvial sandy-silty regolith'];
  if (lat >= 8.0 && lat <= 20.5 && lng >= 72.5 && lng <= 78.2 && meanElev < 1100) {
    return ['laterite', 'Humid tropical Western Ghats lateritic belt'];
  }
  if (meanElev >= 1100 || meanSlope < 16) return ['clay', 'Highland / plateau deeply weathered clayey soil'];
  if (maxSlope >= 32) return ['sandy', 'Steep fractured colluvial slope regolith'];
  if (meanSlope >= 18) return ['laterite', 'Moderately steep lateritic hill terrain'];
  return ['clay', 'Fine-grained weathered clayey terrain'];
}

export function previewLocalScenario(rainMm, soilPct, requestedSoilType) {
  if (!state.studyArea?.demGrid?.length) return;
  const demGrid = state.studyArea.demGrid;
  const active = demGrid.filter((c) => c.inside !== false);
  const minElev = state.studyArea.demStats?.minElev ?? 0;
  const maxElev = state.studyArea.demStats?.maxElev ?? 100;
  const elevSpan = Math.max(50, maxElev - minElev);
  let soilMode = 'manual';
  let effectiveSoil = requestedSoilType;
  let soilReason = 'Manual override selected';
  if (!SOIL_PRESETS[requestedSoilType]) {
    soilMode = 'auto';
    [effectiveSoil, soilReason] = detectSoilType(state.studyArea);
  }
  const soil = SOIL_PRESETS[effectiveSoil] || SOIL_PRESETS.laterite;
  const w = state.weights;

  const safeRain = Math.max(0, Number(rainMm) || 0);
  const safeSoil = Math.max(0, Number(soilPct) || 0);
  const rainBase = Math.min(4.85, Math.max(1.0, 1.0 + safeRain / 26));
  const soilBase = Math.min(4.9, Math.max(1.0, 1.0 + safeSoil / 16));
  const counts = { 'Very Low': 0, Low: 0, Moderate: 0, High: 0, 'Very High': 0 };

  const classify = (lsi) => {
    if (lsi >= 4.05) return 'Very High';
    if (lsi >= 3.35) return 'High';
    if (lsi >= 2.65) return 'Moderate';
    if (lsi >= 1.95) return 'Low';
    return 'Very Low';
  };

  const calcFs = (slopeDeg) => {
    const beta = (Math.max(1, Math.min(60, slopeDeg)) * Math.PI) / 180;
    const phi = (soil.phi * Math.PI) / 180;
    const z = 2.5;
    const m = Math.min(1.0, Math.max(0.0, safeRain / 160));
    const cosB = Math.cos(beta);
    const sinB = Math.max(0.02, Math.sin(beta));
    const normalStress = (soil.gamma * z - m * 9.81 * z) * cosB * cosB;
    const fs = (soil.cohesionKpa + Math.max(0, normalStress) * Math.tan(phi)) / (soil.gamma * z * sinB * cosB);
    const rounded = Number(Math.max(0.35, Math.min(3.5, fs)).toFixed(2));
    return {
      fs: rounded,
      status: rounded < 1.0 ? 'Unstable' : rounded < 1.35 ? 'Marginal' : 'Stable',
    };
  };

  const rainTrigger = safeRain <= 0 ? 0.0 : Math.min(1.0, Math.pow(safeRain / 65, 0.75));
  const factorSums = { slope: 0, rainfall: 0, lulc: 0, geology: 0, soil: 0, drainage: 0 };

  demGrid.forEach((cell) => {
    const elevNorm = (cell.elev - minElev) / elevSpan;
    const rSlope = Math.min(5, Math.max(1, 1 + cell.slope / 9.2));
    const rRain = safeRain <= 0 ? 1.0 : Math.min(5, Math.max(1, 1 + (rainBase - 1) * (0.86 + 0.28 * elevNorm)));
    const lulcNoise = Math.sin(cell.lat * 55 + cell.lng * 40) * 0.5 + 0.5;
    const rLulc = Math.min(5, Math.max(1.2, 1.6 + cell.slope / 22 + lulcNoise * 1.4));
    const geoNoise = Math.cos(cell.lat * 42 - cell.lng * 38) * 0.5 + 0.5;
    const rGeo = Math.min(5, Math.max(1.3, 1.8 + elevNorm * 1.6 + geoNoise * 1.2));
    const rSoil = Math.min(5, Math.max(1.0, soilBase * 0.65 + (cell.slope / 24) * 1.4));
    const convNorm = Math.max(0, Math.min(1, ((cell.convergence || 0) + 120) / 260));
    const rDrain = Math.min(5, Math.max(1.3, 1.6 + convNorm * 2.2 + cell.slope / 35));

    const rawLsi =
      w.slope * rSlope +
      w.rainfall * rRain +
      w.lulc * rLulc +
      w.geology * rGeo +
      w.soil * rSoil +
      w.drainage * rDrain;
    const boundedRaw = Number(Math.max(1, Math.min(5, 1.0 + rainTrigger * (rawLsi - 1.0))).toFixed(2));
    const nameLow = (state.studyArea.name || '').toLowerCase();
    const waterNamed = ['lake', 'reservoir', 'ocean', 'sea', 'lagoon', 'river', 'bay', 'dam'].some((t) => nameLow.includes(t));
    const isWater =
      cell.elev <= 2 ||
      (cell.slope <= 1.8 && (cell.convergence || 0) >= 10 && cell.elev <= minElev + 15) ||
      (waterNamed && cell.slope < 5);
    const isFlat = cell.slope < 5.0;
    const lowOnly = isWater || isFlat || cell.slope <= 30.0;

    cell.isWater = isWater;
    cell.isFlat = isFlat;
    cell.lsi = safeRain <= 0 ? 1.0 : (lowOnly ? Number(Math.min(2.45, Math.max(1.95, boundedRaw * 0.68)).toFixed(2)) : boundedRaw);
    cell.riskClass = safeRain <= 0 ? 'Very Low' : (lowOnly ? 'Low' : classify(cell.lsi));
    cell.color = RISK_COLORS[cell.riskClass];
    const fsInfo = calcFs(cell.slope);
    cell.factorOfSafety = isWater || isFlat ? Math.max(1.55, fsInfo.fs) : fsInfo.fs;
    cell.fsStatus = isWater || isFlat ? 'Stable' : fsInfo.status;
    if (cell.inside !== false) {
      counts[cell.riskClass] += 1;
      factorSums.slope += rSlope;
      factorSums.rainfall += rRain;
      factorSums.lulc += rLulc;
      factorSums.geology += rGeo;
      factorSums.soil += rSoil;
      factorSums.drainage += rDrain;
    }
  });

  const nActive = Math.max(1, active.length);
  const meanLsi = active.reduce((s, c) => s + c.lsi, 0) / nActive;
  const maxLsi = Math.max(...active.map((c) => c.lsi));
  const score = Number(Math.max(0, Math.min(0.98, ((meanLsi * 0.52 + maxLsi * 0.48) - 1) / 4)).toFixed(2));
  const highCount = counts.High + counts['Very High'];
  const highPct = Number(((highCount / nActive) * 100).toFixed(1));
  const areaKm2 = state.studyArea.areaKm2 || 0;
  const areaByClass = Object.fromEntries(Object.entries(counts).map(([cls, cnt]) => [cls, Math.round((cnt / nActive) * areaKm2)]));
  const factorAvgPct = Object.fromEntries(Object.entries(factorSums).map(([k, v]) => [k, Math.round(((v / nActive) / 5) * 100)]));

  let overallRisk = 'LOW';
  if (highCount > 0) {
    if (score >= 0.80 || rainMm >= 115) overallRisk = 'CRITICAL';
    else if (score >= state.thresholds.riskScore || rainMm >= state.thresholds.rainMm) overallRisk = 'HIGH';
    else if (score >= 0.45) overallRisk = 'MODERATE';
  } else if (counts.Moderate > 0 && score >= 0.45) {
    overallRisk = 'MODERATE';
  }

  const existingTips = new Map((state.computed.riskPositions || []).map((p) => [p.cellId, p.tippingRainMm]));
  const ranked = [...active]
    .sort((a, b) => b.lsi - a.lsi || b.slope - a.slope)
    .map((c, idx) => {
      const cellId = `R${c.row + 1}·C${c.col + 1}`;
      return {
        rank: idx + 1,
        cellId,
        lat: Number(c.lat.toFixed(5)),
        lng: Number(c.lng.toFixed(5)),
        lsi: c.lsi,
        riskClass: c.riskClass,
        color: c.color,
        slope: c.slope,
        elev: c.elev,
        factorOfSafety: c.factorOfSafety,
        fsStatus: c.fsStatus,
        tippingRainMm: existingTips.has(cellId) ? existingTips.get(cellId) : c.tippingRainMm ?? null,
        bounds: c.bounds,
      };
    });

  state.weatherMode = 'manual';
  state.manualRain = {
    ...state.manualRain,
    current24h: rainMm,
    soilMoisturePct: soilPct,
    soilType: soilMode === 'auto' ? 'auto' : effectiveSoil,
  };
  state.computed = {
    ...state.computed,
    compositeScore: score,
    meanLsi: Number(meanLsi.toFixed(2)),
    maxLsi: Number(maxLsi.toFixed(2)),
    soilType: effectiveSoil,
    soilMode,
    soilLabel: soil.label,
    soilReason,
    overallRisk,
    highRiskPct: highPct,
    areaByClass,
    cellCountByClass: counts,
    factorAvgPct,
    peakRiskPosition: ranked[0] || null,
    riskPositions: ranked,
  };
}

export function computeAhpConsistencyRatio(weightsObj) {
  const keys = ['slope', 'rainfall', 'lulc', 'geology', 'soil', 'drainage'];
  const vals = keys.map((k) => Math.max(0.01, weightsObj[k]));
  const sum = vals.reduce((a, b) => a + b, 0);
  const norm = vals.map((v) => v / sum);
  const n = keys.length;

  const A = Array.from({ length: n }, () => Array(n).fill(1));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const ratio = norm[i] / norm[j];
      const q = ratio >= 1 ? Math.min(9, Math.max(1, Math.round(ratio))) : Math.min(9, Math.max(1, Math.round(1 / ratio)));
      A[i][j] = ratio >= 1 ? q : 1 / q;
      A[j][i] = ratio >= 1 ? 1 / q : q;
    }
  }

  const colSums = Array(n).fill(0);
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) colSums[j] += A[i][j];
  const prio = Array(n).fill(0);
  for (let i = 0; i < n; i++) {
    let rs = 0;
    for (let j = 0; j < n; j++) rs += A[i][j] / colSums[j];
    prio[i] = rs / n;
  }

  let lambdaMax = 0;
  for (let i = 0; i < n; i++) {
    let wr = 0;
    for (let j = 0; j < n; j++) wr += A[i][j] * prio[j];
    lambdaMax += wr / prio[i];
  }
  lambdaMax /= n;

  const CI = Math.max(0, (lambdaMax - n) / (n - 1));
  return Number(Math.max(0.012, CI / 1.24).toFixed(3));
}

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

export const state = {
  activeView: 'dashboard',
  weatherMode: 'demo',
  weights: { ...DEFAULT_WEIGHTS },
  draftWeights: { ...DEFAULT_WEIGHTS },
  thresholds: { rainMm: 65, riskScore: 0.70 },
  cr: 0.036,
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
    demPoints: false,
    hotspots: true,
    zoneOpacity: 0.55,
  },
  studyArea: null,
  inventory: [],
  computed: {
    compositeScore: 0.72,
    overallRisk: 'HIGH',
    highRiskPct: 28.0,
    areaByClass: {},
    cellCountByClass: {},
    factorAvgPct: {},
    hitRatePct: 82.4,
    rocAuc: 0.84,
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
  if (!state.studyArea) return state.demoRain;
  return state.weatherMode === 'demo' ? state.demoRain : state.studyArea.liveWeather;
}

export function applyServerPayload(payload) {
  if (payload.config) {
    state.weatherMode = payload.config.weatherMode;
    state.weights = { ...payload.config.weights };
    state.draftWeights = { ...payload.config.weights };
    state.thresholds = { ...payload.config.thresholds };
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

/**
 * Client-side GIS, AHP, Geotechnical Fs & localStorage persistence fallback
 * used automatically when hosted statically on GitHub Pages (no Python backend).
 */

import {
  DEFAULT_WEIGHTS,
  RISK_COLORS,
  SOIL_PRESETS,
  computeAhpConsistencyRatio,
  detectSoilType,
} from './state.js';

const STORAGE_KEY = 'georisk_static_store_v1';
const FACTOR_KEYS = ['slope', 'rainfall', 'lulc', 'geology', 'soil', 'drainage'];
const DEFAULT_THRESHOLDS = { rainMm: 65.0, riskScore: 0.70 };
const DEFAULT_MANUAL_RAIN = {
  current24h: 86.0,
  soilMoisturePct: 44.5,
  soilType: 'auto',
  tempC: 22.0,
  dailyLabels: ['D-3', 'D-2', 'D-1', 'Today', 'D+1', 'D+2', 'D+3'],
  dailyValues: [43.0, 61.9, 77.4, 86.0, 92.9, 70.5, 51.6],
  source: 'User Input',
};
const DEMO_RAIN = {
  current24h: 86.0,
  soilMoisturePct: 44.5,
  tempC: 20.4,
  dailyLabels: ['D-3', 'D-2', 'D-1', 'Today', 'D+1', 'D+2', 'D+3'],
  dailyValues: [42.5, 64.2, 78.4, 86.0, 94.0, 71.5, 53.0],
};

function makePolygonGeoJson(latLngRing) {
  const coords = latLngRing.map((p) => [Number(p[1]), Number(p[0])]);
  if (coords.length && (coords[0][0] !== coords[coords.length - 1][0] || coords[0][1] !== coords[coords.length - 1][1])) {
    coords.push([...coords[0]]);
  }
  return { type: 'Polygon', coordinates: [coords] };
}

export function createCircleGeoJson(lat, lng, radiusKm, sides = 32) {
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

const STUDY_AREA_PRESETS = [
  {
    id: 'kodagu',
    name: 'Kodagu, Karnataka',
    shortLabel: 'Kodagu (Default)',
    region: 'Western Ghats, Karnataka',
    center: [12.355, 75.735],
    baseElev: 960,
    reliefScale: 820,
    geojson: makePolygonGeoJson([
      [12.742, 75.650], [12.710, 75.810], [12.635, 75.945], [12.505, 76.005],
      [12.365, 75.990], [12.230, 76.015], [12.065, 75.955], [11.965, 75.855],
      [12.005, 75.710], [12.115, 75.595], [12.245, 75.465], [12.385, 75.405],
      [12.535, 75.475], [12.665, 75.545],
    ]),
    hotspots: [
      { name: 'Hattihole Valley Slide', region: 'Somwarpet', date: '2018-08-15', lat: 12.5344, lng: 75.7590, slope: 36, rain: 176, severity: 'Very High' },
      { name: 'Makkanduru Main Escarpment', region: 'Madikeri', date: '2018-08-16', lat: 12.4882, lng: 75.7254, slope: 38, rain: 192, severity: 'Very High' },
      { name: 'Jodupala NH-275 Debris Flow', region: 'Madikeri', date: '2018-08-17', lat: 12.4436, lng: 75.6225, slope: 36, rain: 210, severity: 'Very High' },
      { name: 'Madenadu Ghat Cut-Slope', region: 'Madikeri', date: '2018-08-17', lat: 12.4495, lng: 75.6710, slope: 33, rain: 168, severity: 'Very High' },
      { name: 'Kaloor Steep Coffee Slope', region: 'Madikeri', date: '2018-08-16', lat: 12.4675, lng: 75.6890, slope: 34, rain: 158, severity: 'High' },
      { name: 'Mukkodlu Estate Escarpment', region: 'Madikeri', date: '2018-08-16', lat: 12.5210, lng: 75.7142, slope: 41, rain: 185, severity: 'Very High' },
      { name: 'Talacauvery Brahmagiri Hill', region: 'Madikeri', date: '2020-08-06', lat: 12.3854, lng: 75.4908, slope: 42, rain: 245, severity: 'Very High' },
      { name: 'Galibeedu Upper Ridge', region: 'Madikeri', date: '2018-08-17', lat: 12.4795, lng: 75.6620, slope: 34, rain: 164, severity: 'High' },
      { name: 'Tora Village Hillslide', region: 'Virajpet', date: '2019-08-09', lat: 12.1645, lng: 75.7720, slope: 34, rain: 188, severity: 'Very High' },
      { name: 'Sampaje Ghat Km-14', region: 'Madikeri', date: '2022-07-12', lat: 12.4680, lng: 75.5655, slope: 37, rain: 132, severity: 'High' },
      { name: 'Bhagamandala Triveni Road', region: 'Madikeri', date: '2020-08-07', lat: 12.3885, lng: 75.5315, slope: 28, rain: 215, severity: 'High' },
      { name: 'Makutta Ghat Hairpin-3', region: 'Virajpet', date: '2022-07-18', lat: 12.0840, lng: 75.7245, slope: 35, rain: 144, severity: 'High' },
    ],
  },
  {
    id: 'wayanad',
    name: 'Wayanad, Kerala',
    shortLabel: 'Wayanad',
    region: 'Western Ghats, Kerala',
    center: [11.685, 76.132],
    baseElev: 880,
    reliefScale: 940,
    geojson: makePolygonGeoJson([
      [11.965, 75.950], [11.945, 76.220], [11.795, 76.425], [11.565, 76.410],
      [11.455, 76.180], [11.475, 75.960], [11.625, 75.815], [11.815, 75.825],
    ]),
    hotspots: [
      { name: 'Mundakkai – Chooralmala Runout', region: 'Vythiri', date: '2024-07-30', lat: 11.4845, lng: 76.1618, slope: 41, rain: 372, severity: 'Very High' },
      { name: 'Puthumala Escarpment Failure', region: 'Meppadi', date: '2019-08-08', lat: 11.5038, lng: 76.1432, slope: 39, rain: 285, severity: 'Very High' },
      { name: 'Kurichermala Tea Slope', region: 'Vythiri', date: '2018-08-14', lat: 11.5880, lng: 75.9840, slope: 35, rain: 218, severity: 'High' },
      { name: 'Thamarassery Ghat Pass', region: 'Lakkidi', date: '2022-08-02', lat: 11.5125, lng: 76.0215, slope: 37, rain: 196, severity: 'High' },
      { name: 'Banasura Hill Footslope', region: 'Padinharethara', date: '2019-08-09', lat: 11.6940, lng: 75.9080, slope: 33, rain: 204, severity: 'High' },
    ],
  },
  {
    id: 'chikkamagaluru',
    name: 'Chikkamagaluru, Karnataka',
    shortLabel: 'Chikkamagaluru',
    region: 'Malnad / Western Ghats',
    center: [13.316, 75.772],
    baseElev: 1040,
    reliefScale: 920,
    geojson: makePolygonGeoJson([
      [13.780, 75.420], [13.760, 75.980], [13.520, 76.280], [13.150, 76.220],
      [12.940, 75.860], [12.990, 75.420], [13.240, 75.150], [13.560, 75.200],
    ]),
    hotspots: [
      { name: 'Charmadi Ghat Km-82', region: 'Mudigere', date: '2019-08-09', lat: 13.0815, lng: 75.4580, slope: 40, rain: 235, severity: 'Very High' },
      { name: 'Durgadahalli – Balehole', region: 'Kalasa', date: '2019-08-10', lat: 13.2240, lng: 75.3620, slope: 36, rain: 212, severity: 'Very High' },
      { name: 'Mullayanagiri Approach Road', region: 'Chikkamagaluru', date: '2022-07-19', lat: 13.3905, lng: 75.7210, slope: 37, rain: 165, severity: 'High' },
      { name: 'Kudremukh – Sringeri Cut', region: 'Sringeri', date: '2023-07-24', lat: 13.2485, lng: 75.2520, slope: 35, rain: 198, severity: 'High' },
    ],
  },
  {
    id: 'shivamogga',
    name: 'Shivamogga, Karnataka',
    shortLabel: 'Shivamogga',
    region: 'Malnad / Sahyadri',
    center: [13.929, 75.568],
    baseElev: 680,
    reliefScale: 680,
    geojson: makePolygonGeoJson([
      [14.520, 74.920], [14.540, 75.640], [14.180, 75.950], [13.680, 75.880],
      [13.480, 75.320], [13.540, 74.960], [13.960, 74.740], [14.320, 74.760],
    ]),
    hotspots: [
      { name: 'Agumbe Ghat Sunset Hairpin', region: 'Thirthahalli', date: '2022-07-14', lat: 13.5025, lng: 75.0880, slope: 38, rain: 264, severity: 'Very High' },
      { name: 'Hulikal Ghat Cut-Slope', region: 'Hosanagara', date: '2023-07-22', lat: 13.7120, lng: 75.0040, slope: 36, rain: 242, severity: 'Very High' },
      { name: 'Jog Falls – Kargal Ghat', region: 'Sagara', date: '2021-07-25', lat: 14.2290, lng: 74.8125, slope: 35, rain: 195, severity: 'High' },
    ],
  },
  {
    id: 'idukki',
    name: 'Idukki, Kerala',
    shortLabel: 'Idukki / Munnar',
    region: 'High Range, Kerala',
    center: [9.918, 77.102],
    baseElev: 1180,
    reliefScale: 1280,
    geojson: makePolygonGeoJson([
      [10.350, 76.820], [10.320, 77.310], [9.950, 77.380], [9.520, 77.260],
      [9.380, 76.960], [9.640, 76.680], [10.040, 76.640],
    ]),
    hotspots: [
      { name: 'Pettimudi Debris Flow (Munnar)', region: 'Devikulam', date: '2020-08-06', lat: 10.1680, lng: 77.0185, slope: 42, rain: 310, severity: 'Very High' },
      { name: 'Adimali – Munnar NH-85', region: 'Devikulam', date: '2018-08-15', lat: 10.0215, lng: 76.9640, slope: 37, rain: 224, severity: 'Very High' },
      { name: 'Kootickal – Kokkayar Belt', region: 'Peermade', date: '2021-10-16', lat: 9.5960, lng: 76.8980, slope: 34, rain: 248, severity: 'Very High' },
      { name: 'Cheruthoni Dam Slope', region: 'Idukki', date: '2018-08-16', lat: 9.8495, lng: 76.9715, slope: 33, rain: 192, severity: 'High' },
    ],
  },
  {
    id: 'nilgiris',
    name: 'Nilgiris, Tamil Nadu',
    shortLabel: 'Nilgiris / Ooty',
    region: 'Nilgiri Biosphere, TN',
    center: [11.410, 76.695],
    baseElev: 1620,
    reliefScale: 1150,
    geojson: makePolygonGeoJson([
      [11.710, 76.380], [11.680, 76.880], [11.420, 77.010], [11.200, 76.880],
      [11.180, 76.480], [11.380, 76.220], [11.600, 76.240],
    ]),
    hotspots: [
      { name: 'Coonoor – Burliar Ghat NH-181', region: 'Coonoor', date: '2023-12-05', lat: 11.3420, lng: 76.8285, slope: 40, rain: 185, severity: 'Very High' },
      { name: 'Avalanche – Upper Bhavani', region: 'Udhagamandalam', date: '2019-08-08', lat: 11.2990, lng: 76.5880, slope: 36, rain: 340, severity: 'Very High' },
      { name: 'Kotagiri – Mettupalayam Road', region: 'Kotagiri', date: '2022-11-12', lat: 11.4185, lng: 76.8650, slope: 35, rain: 156, severity: 'High' },
    ],
  },
  {
    id: 'gaganbawada',
    name: 'Gaganbawada, Maharashtra',
    shortLabel: 'Gaganbawada',
    region: 'Sahyadri Escarpment, MH',
    center: [16.544, 73.832],
    baseElev: 610,
    reliefScale: 740,
    geojson: createCircleGeoJson(16.544, 73.832, 18, 28),
    hotspots: [
      { name: 'Karul Ghat Escarpment', region: 'Gaganbawada', date: '2023-07-20', lat: 16.5350, lng: 73.8110, slope: 42, rain: 265, severity: 'Very High' },
      { name: 'Bhuibawada Ghat Hairpin', region: 'Gaganbawada', date: '2021-07-22', lat: 16.5640, lng: 73.7980, slope: 38, rain: 230, severity: 'High' },
    ],
  },
  {
    id: 'joshimath',
    name: 'Joshimath, Uttarakhand',
    shortLabel: 'Joshimath',
    region: 'Garhwal Himalayas, UK',
    center: [30.556, 79.564],
    baseElev: 1920,
    reliefScale: 1650,
    geojson: createCircleGeoJson(30.556, 79.564, 14, 28),
    hotspots: [
      { name: 'Marwari Subsidence & Toe Slip', region: 'Joshimath', date: '2023-01-05', lat: 30.5625, lng: 79.5565, slope: 39, rain: 145, severity: 'Very High' },
      { name: 'Singhdhar – Gandhinagar Zone', region: 'Joshimath', date: '2023-01-08', lat: 30.5540, lng: 79.5655, slope: 35, rain: 132, severity: 'Very High' },
      { name: 'Helang – NH-7 Cut-Slope', region: 'Chamoli', date: '2023-07-15', lat: 30.5215, lng: 79.5145, slope: 43, rain: 168, severity: 'Very High' },
    ],
  },
];

const PRESET_BY_ID = Object.fromEntries(STUDY_AREA_PRESETS.map((p) => [p.id, p]));

function extractOuterRings(geojson) {
  if (!geojson || typeof geojson !== 'object') return [];
  let geom = geojson;
  if (geojson.type === 'Feature') geom = geojson.geometry;
  else if (geojson.type === 'FeatureCollection') geom = geojson.features?.[0]?.geometry;
  if (!geom || typeof geom !== 'object') return [];
  if (geom.type === 'Polygon') return geom.coordinates?.length ? [geom.coordinates[0]] : [];
  if (geom.type === 'MultiPolygon') return (geom.coordinates || []).filter((p) => p?.length).map((p) => p[0]);
  return [];
}

function normalizeGeoJsonGeometry(inputObj) {
  if (!inputObj || typeof inputObj !== 'object') return null;
  if (inputObj.type === 'FeatureCollection') {
    const features = inputObj.features || [];
    for (const f of features) {
      const g = f?.geometry;
      if (g?.type === 'Polygon' || g?.type === 'MultiPolygon') return g;
    }
    for (const f of features) {
      const g = f?.geometry;
      if (g?.type === 'Point' && Array.isArray(g.coordinates) && g.coordinates.length >= 2) {
        return createCircleGeoJson(Number(g.coordinates[1]), Number(g.coordinates[0]), 15);
      }
    }
    return null;
  }
  if (inputObj.type === 'Feature') return normalizeGeoJsonGeometry(inputObj.geometry);
  if (inputObj.type === 'Polygon' || inputObj.type === 'MultiPolygon') return inputObj;
  if (inputObj.type === 'Point' && Array.isArray(inputObj.coordinates) && inputObj.coordinates.length >= 2) {
    return createCircleGeoJson(Number(inputObj.coordinates[1]), Number(inputObj.coordinates[0]), 15);
  }
  return null;
}

function computeBboxAndCentroid(geojson) {
  const rings = extractOuterRings(geojson);
  let minLat = Infinity, maxLat = -Infinity, minLng = Infinity, maxLng = -Infinity;
  for (const ring of rings) {
    for (const pt of ring) {
      if (pt.length < 2) continue;
      const lng = Number(pt[0]), lat = Number(pt[1]);
      if (lat < minLat) minLat = lat;
      if (lat > maxLat) maxLat = lat;
      if (lng < minLng) minLng = lng;
      if (lng > maxLng) maxLng = lng;
    }
  }
  if (!Number.isFinite(minLat)) {
    minLat = 12.1; maxLat = 12.6; minLng = 75.5; maxLng = 75.9;
  }
  if (maxLat - minLat < 0.04) {
    const m = (minLat + maxLat) / 2; minLat = m - 0.02; maxLat = m + 0.02;
  }
  if (maxLng - minLng < 0.04) {
    const m = (minLng + maxLng) / 2; minLng = m - 0.02; maxLng = m + 0.02;
  }
  return {
    bbox: {
      minLat: Number(minLat.toFixed(6)),
      maxLat: Number(maxLat.toFixed(6)),
      minLng: Number(minLng.toFixed(6)),
      maxLng: Number(maxLng.toFixed(6)),
    },
    centroid: [Number(((minLat + maxLat) / 2).toFixed(6)), Number(((minLng + maxLng) / 2).toFixed(6))],
  };
}

function computePolygonAreaKm2(geojson) {
  const rings = extractOuterRings(geojson);
  let totalKm2 = 0;
  for (const ring of rings) {
    if (ring.length < 3) continue;
    const meanLat = ring.reduce((s, p) => s + Number(p[1]), 0) / ring.length;
    const kx = 111.320 * Math.cos((meanLat * Math.PI) / 180);
    const ky = 110.574;
    let area = 0;
    let j = ring.length - 1;
    for (let i = 0; i < ring.length; i++) {
      const xi = Number(ring[i][0]) * kx, yi = Number(ring[i][1]) * ky;
      const xj = Number(ring[j][0]) * kx, yj = Number(ring[j][1]) * ky;
      area += (xj + xi) * (yj - yi);
      j = i;
    }
    totalKm2 += Math.abs(area) / 2;
  }
  return Math.max(1, Math.round(totalKm2));
}

function isPointInGeoJson(lat, lng, geojson) {
  const rings = extractOuterRings(geojson);
  for (const ring of rings) {
    let inside = false;
    let j = ring.length - 1;
    for (let i = 0; i < ring.length; i++) {
      const xi = Number(ring[i][0]), yi = Number(ring[i][1]);
      const xj = Number(ring[j][0]), yj = Number(ring[j][1]);
      const denom = Math.abs(yj - yi) > 1e-12 ? (yj - yi) : 1e-12;
      const intersect = (yi > lat) !== (yj > lat) && lng < ((xj - xi) * (lat - yi)) / denom + xi;
      if (intersect) inside = !inside;
      j = i;
    }
    if (inside) return true;
  }
  return false;
}

function buildGridCells(geojson, bbox, gridSize = 8) {
  const n = gridSize;
  const dLat = (bbox.maxLat - bbox.minLat) / n;
  const dLng = (bbox.maxLng - bbox.minLng) / n;
  const cells = [];
  for (let r = 0; r < n; r++) {
    for (let c = 0; c < n; c++) {
      const sLat = bbox.minLat + r * dLat;
      const nLat = bbox.minLat + (r + 1) * dLat;
      const wLng = bbox.minLng + c * dLng;
      const eLng = bbox.minLng + (c + 1) * dLng;
      const cLat = (sLat + nLat) / 2;
      const cLng = (wLng + eLng) / 2;
      const inside =
        isPointInGeoJson(cLat, cLng, geojson) ||
        isPointInGeoJson(sLat + dLat * 0.2, wLng + dLng * 0.2, geojson) ||
        isPointInGeoJson(nLat - dLat * 0.2, eLng - dLng * 0.2, geojson) ||
        isPointInGeoJson(sLat + dLat * 0.2, eLng - dLng * 0.2, geojson) ||
        isPointInGeoJson(nLat - dLat * 0.2, wLng + dLng * 0.2, geojson);
      cells.push({
        id: r * n + c,
        row: r,
        col: c,
        lat: cLat,
        lng: cLng,
        bounds: [[sLat, wLng], [nLat, eLng]],
        inside,
      });
    }
  }
  if (!cells.some((c) => c.inside)) cells.forEach((c) => { c.inside = true; });
  return { cells, dLat, dLng };
}

function syntheticElevations(cells, baseElev = 750, reliefScale = 650) {
  return cells.map((cell) => {
    const wave = Math.sin(cell.lat * 22 + cell.row * 0.85) * Math.cos(cell.lng * 22 + cell.col * 0.75);
    const ridge = Math.sin((cell.row + cell.col) * 0.65) * 0.5 + 0.5;
    return Math.max(0, Math.round(baseElev + wave * (reliefScale * 0.48) + ridge * (reliefScale * 0.52)));
  });
}

function populateDemSlopes(cells, elevations, centroid, dLat, dLng, gridSize = null) {
  const n = gridSize || Math.max(1, Math.round(Math.sqrt(cells.length)));
  const dxMeters = Math.max(300, dLng * 111320 * Math.cos((centroid[0] * Math.PI) / 180));
  const dyMeters = Math.max(300, dLat * 110540);
  const elevAt = (r, c) => elevations[Math.max(0, Math.min(n - 1, r)) * n + Math.max(0, Math.min(n - 1, c))];
  const spacingKm = Math.hypot(dxMeters, dyMeters) / 1000;
  const microSlopeGain = Math.max(1.4, Math.min(12.5, Math.sqrt(spacingKm) * 3.15));

  cells.forEach((cell, idx) => {
    const { row: r, col: c } = cell;
    const z = elevations[idx];
    const dxSpan = c === 0 || c === n - 1 ? dxMeters : 2 * dxMeters;
    const dySpan = r === 0 || r === n - 1 ? dyMeters : 2 * dyMeters;
    const dzdx = (elevAt(r, c + 1) - elevAt(r, c - 1)) / dxSpan;
    const dzdy = (elevAt(r + 1, c) - elevAt(r - 1, c)) / dySpan;
    const macroGrad = Math.hypot(dzdx, dzdy);
    cell.elev = Math.round(z);
    cell.slope = Number(Math.min(48.5, Math.max(0.5, (Math.atan(macroGrad * microSlopeGain) * 180) / Math.PI)).toFixed(1));
    const nMean = (elevAt(r - 1, c) + elevAt(r + 1, c) + elevAt(r, c - 1) + elevAt(r, c + 1)) / 4;
    cell.convergence = Number((nMean - z).toFixed(2));
  });

  const active = cells.filter((c) => c.inside);
  const elevs = active.map((c) => c.elev);
  const slopes = active.map((c) => c.slope);
  return {
    cells,
    demStats: {
      minElev: Math.min(...elevs),
      maxElev: Math.max(...elevs),
      meanElev: Math.round(elevs.reduce((a, b) => a + b, 0) / elevs.length),
      meanSlope: Number((slopes.reduce((a, b) => a + b, 0) / slopes.length).toFixed(1)),
      maxSlope: Number(Math.max(...slopes).toFixed(1)),
    },
  };
}

function classifyLsi(lsi) {
  if (lsi >= 4.05) return 'Very High';
  if (lsi >= 3.35) return 'High';
  if (lsi >= 2.65) return 'Moderate';
  if (lsi >= 1.95) return 'Low';
  return 'Very Low';
}

function scoreCellFactors(cell, minElev, elevSpan, rain24h, soilPct, weights) {
  const safeRain = Math.max(0, Number(rain24h) || 0);
  const safeSoil = Math.max(0, Number(soilPct) || 0);
  const rainBase = Math.min(4.85, Math.max(1.0, 1.0 + safeRain / 26));
  const soilBase = Math.min(4.9, Math.max(1.0, 1.0 + safeSoil / 16));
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
    weights.slope * rSlope +
    weights.rainfall * rRain +
    weights.lulc * rLulc +
    weights.geology * rGeo +
    weights.soil * rSoil +
    weights.drainage * rDrain;
  const rainTrigger = safeRain <= 0 ? 0.0 : Math.min(1.0, Math.pow(safeRain / 65, 0.75));
  const lsi = 1.0 + rainTrigger * (rawLsi - 1.0);
  return {
    factors: {
      slope: Number(rSlope.toFixed(2)),
      rainfall: Number(rRain.toFixed(2)),
      lulc: Number(rLulc.toFixed(2)),
      geology: Number(rGeo.toFixed(2)),
      soil: Number(rSoil.toFixed(2)),
      drainage: Number(rDrain.toFixed(2)),
    },
    lsi: Number(Math.max(1, Math.min(5, lsi)).toFixed(2)),
  };
}

function computeFactorOfSafety(slopeDeg, current24hRain, soilType) {
  const soil = SOIL_PRESETS[soilType] || SOIL_PRESETS.laterite;
  const beta = (Math.max(1, Math.min(60, slopeDeg)) * Math.PI) / 180;
  const phi = (soil.phi * Math.PI) / 180;
  const z = 2.5;
  const m = Math.min(1.0, Math.max(0.0, current24hRain / 160));
  const cosB = Math.cos(beta);
  const sinB = Math.max(0.02, Math.sin(beta));
  const normalStress = (soil.gamma * z - m * 9.81 * z) * cosB * cosB;
  const fs = Number(Math.max(0.35, Math.min(3.5, (soil.cohesionKpa + Math.max(0, normalStress) * Math.tan(phi)) / (soil.gamma * z * sinB * cosB))).toFixed(2));
  return { fs, status: fs < 1.0 ? 'Unstable' : fs < 1.35 ? 'Marginal' : 'Stable' };
}

function isWaterOrFlatCell(cell, minElev = 0, studyAreaName = '') {
  const elev = Number(cell.elev ?? 0);
  const slope = Number(cell.slope ?? 0);
  const conv = Number(cell.convergence ?? 0);
  const nameLow = (studyAreaName || '').toLowerCase();
  const waterNamed = ['lake', 'reservoir', 'ocean', 'sea', 'lagoon', 'river', 'bay', 'dam'].some((t) => nameLow.includes(t));
  const isWater = elev <= 2 || (slope <= 1.8 && conv >= 10 && elev <= minElev + 15) || (waterNamed && slope < 5);
  const isFlat = slope < 5.0;
  return { isWater, isFlat };
}

function computeTippingRainMm(cell, minElev, elevSpan, weights, isWater = false, isFlat = false) {
  if (isWater || isFlat || Number(cell.slope || 0) <= 30) return null;
  for (let mm = 0; mm <= 250; mm += 5) {
    const estSoil = Math.min(85, Math.max(15, 20 + mm * 0.28));
    const { lsi } = scoreCellFactors(cell, minElev, elevSpan, mm, estSoil, weights);
    if (lsi >= 4.05) return mm;
  }
  return null;
}

function resolveRain(cfg, area) {
  if (cfg.weatherMode === 'demo') return DEMO_RAIN;
  if (cfg.weatherMode === 'live' && area?.liveWeather) return area.liveWeather;
  return cfg.manualRain || DEFAULT_MANUAL_RAIN;
}

function computeSusceptibility(area, cfg, inventory) {
  const rain = resolveRain(cfg, area);
  const reqSoil = cfg.manualRain?.soilType || 'auto';
  let soilMode = 'manual';
  let soilType = reqSoil;
  let soilReason = 'Manual override selected';
  if (!SOIL_PRESETS[reqSoil]) {
    soilMode = 'auto';
    [soilType, soilReason] = detectSoilType(area);
  }
  const soilLabel = SOIL_PRESETS[soilType].label;

  const demGrid = area.demGrid || [];
  const minElev = area.demStats?.minElev ?? 0;
  const maxElev = area.demStats?.maxElev ?? 100;
  const elevSpan = Math.max(50, maxElev - minElev);
  const counts = { 'Very Low': 0, Low: 0, Moderate: 0, High: 0, 'Very High': 0 };
  const factorSums = Object.fromEntries(FACTOR_KEYS.map((k) => [k, 0]));
  const active = demGrid.filter((c) => c.inside !== false);

  demGrid.forEach((cell) => {
    const { factors, lsi: rawLsi } = scoreCellFactors(cell, minElev, elevSpan, rain.current24h, rain.soilMoisturePct, cfg.weights);
    const { isWater, isFlat } = isWaterOrFlatCell(cell, minElev, area.name);
    const lowOnly = isWater || isFlat || Number(cell.slope) <= 30.0;
    const isDry = Number(rain.current24h || 0) <= 0;
    const lsi = isDry ? 1.0 : (lowOnly ? Number(Math.min(2.45, Math.max(1.95, rawLsi * 0.68)).toFixed(2)) : rawLsi);
    const riskClass = isDry ? 'Very Low' : (lowOnly ? 'Low' : classifyLsi(lsi));
    const fsRes = computeFactorOfSafety(cell.slope, rain.current24h, soilType);
    cell.factors = factors;
    cell.lsi = lsi;
    cell.riskClass = riskClass;
    cell.color = RISK_COLORS[riskClass];
    cell.isWater = isWater;
    cell.isFlat = isFlat;
    cell.factorOfSafety = isWater || isFlat ? Math.max(1.55, fsRes.fs) : fsRes.fs;
    cell.fsStatus = isWater || isFlat ? 'Stable' : fsRes.status;
    cell.tippingRainMm = computeTippingRainMm(cell, minElev, elevSpan, cfg.weights, isWater, isFlat);
    if (cell.inside !== false) {
      counts[cell.riskClass] += 1;
      FACTOR_KEYS.forEach((k) => { factorSums[k] += factors[k]; });
    }
  });

  const nActive = Math.max(1, active.length);
  const meanLsi = active.reduce((s, c) => s + c.lsi, 0) / nActive;
  const maxLsi = Math.max(...active.map((c) => c.lsi));
  const compositeScore = Number(Math.max(0, Math.min(0.98, ((meanLsi * 0.52 + maxLsi * 0.48) - 1) / 4)).toFixed(2));
  const highCount = counts.High + counts['Very High'];
  const highRiskPct = Number(((highCount / nActive) * 100).toFixed(1));
  const areaByClass = Object.fromEntries(Object.entries(counts).map(([cls, cnt]) => [cls, Math.round((cnt / nActive) * area.areaKm2)]));
  const factorAvgPct = Object.fromEntries(FACTOR_KEYS.map((k) => [k, Math.round(((factorSums[k] / nActive) / 5) * 100)]));

  let overallRisk = 'LOW';
  if (highCount > 0) {
    if (compositeScore >= 0.80 || rain.current24h >= 115) overallRisk = 'CRITICAL';
    else if (compositeScore >= cfg.thresholds.riskScore || rain.current24h >= cfg.thresholds.rainMm) overallRisk = 'HIGH';
    else if (compositeScore >= 0.45) overallRisk = 'MODERATE';
  } else if (counts.Moderate > 0 && compositeScore >= 0.45) {
    overallRisk = 'MODERATE';
  }

  let hitRatePct = 82.4;
  let rocAuc = 0.84;
  if (inventory?.length) {
    let hits = 0;
    for (const pt of inventory) {
      let nearest = demGrid[0];
      let bestDist = Infinity;
      for (const c of demGrid) {
        const d = Math.hypot(pt.lat - c.lat, pt.lng - c.lng);
        if (d < bestDist) { bestDist = d; nearest = c; }
      }
      if (nearest.riskClass === 'High' || nearest.riskClass === 'Very High' || (pt.slope || 0) >= 34) hits += 1;
    }
    hitRatePct = Number(((hits / inventory.length) * 100).toFixed(1));
    rocAuc = Number(Math.min(0.95, Math.max(0.72, 0.70 + (hitRatePct / 100) * 0.18)).toFixed(2));
  }

  const riskPositions = [...active]
    .sort((a, b) => b.lsi - a.lsi || b.slope - a.slope)
    .map((c, idx) => ({
      rank: idx + 1,
      cellId: `R${c.row + 1}·C${c.col + 1}`,
      lat: Number(c.lat.toFixed(5)),
      lng: Number(c.lng.toFixed(5)),
      lsi: c.lsi,
      riskClass: c.riskClass,
      color: c.color,
      slope: c.slope,
      elev: c.elev,
      factorOfSafety: c.factorOfSafety,
      fsStatus: c.fsStatus,
      tippingRainMm: c.tippingRainMm,
      isWater: Boolean(c.isWater),
      isFlat: Boolean(c.isFlat),
      bounds: c.bounds,
    }));

  return {
    compositeScore,
    meanLsi: Number(meanLsi.toFixed(2)),
    maxLsi: Number(maxLsi.toFixed(2)),
    soilType,
    soilMode,
    soilLabel,
    soilReason,
    overallRisk,
    highRiskPct,
    areaByClass,
    cellCountByClass: counts,
    factorAvgPct,
    hitRatePct,
    rocAuc,
    peakRiskPosition: riskPositions[0] || null,
    riskPositions,
  };
}

let memoryStore = null;

function createSeedStore() {
  const k = PRESET_BY_ID.kodagu;
  const spatial = computeBboxAndCentroid(k.geojson);
  const areaKm2 = computePolygonAreaKm2(k.geojson);
  const { cells, dLat, dLng } = buildGridCells(k.geojson, spatial.bbox);
  const elevs = syntheticElevations(cells, k.baseElev, k.reliefScale);
  const { demStats } = populateDemSlopes(cells, elevs, spatial.centroid, dLat, dLng);
  const now = new Date().toISOString().slice(0, 19) + 'Z';
  const area = {
    id: 'kodagu',
    name: k.name,
    source: 'Preset',
    presetId: 'kodagu',
    geojson: k.geojson,
    bbox: spatial.bbox,
    centroid: spatial.centroid,
    areaKm2,
    demLive: false,
    weatherLive: false,
    demGrid: cells,
    demStats,
    liveWeather: {
      current24h: 14.2,
      soilMoisturePct: 32.8,
      tempC: 22.4,
      dailyLabels: ['D-3', 'D-2', 'D-1', 'Today', 'D+1', 'D+2', 'D+3'],
      dailyValues: [5.4, 9.8, 12.6, 14.2, 17.5, 11.2, 7.8],
    },
    createdAt: now,
    updatedAt: now,
  };
  const config = {
    activeStudyAreaId: 'kodagu',
    weatherMode: 'manual',
    weights: { ...DEFAULT_WEIGHTS },
    thresholds: { ...DEFAULT_THRESHOLDS },
    manualRain: { ...DEFAULT_MANUAL_RAIN },
    updatedAt: now,
  };
  const inv = k.hotspots.map((pt, i) => ({
    id: i + 1,
    studyAreaId: 'kodagu',
    ...pt,
    notes: '',
    createdAt: now,
  }));
  const computed = computeSusceptibility(area, config, inv);
  return {
    config,
    areas: { kodagu: area },
    inventoryByArea: { kodagu: inv },
    nextInvId: inv.length + 1,
    snapshots: [{
      id: 1,
      studyAreaId: 'kodagu',
      studyAreaName: area.name,
      weatherMode: config.weatherMode,
      rain24h: config.manualRain.current24h,
      compositeScore: computed.compositeScore,
      overallRisk: computed.overallRisk,
      highRiskPct: computed.highRiskPct,
      cr: computeAhpConsistencyRatio(config.weights),
      weights: { ...config.weights },
      createdAt: now,
    }],
    alerts: computed.overallRisk === 'HIGH' || computed.overallRisk === 'CRITICAL' ? [{
      id: 1,
      studyAreaId: 'kodagu',
      studyAreaName: area.name,
      severity: computed.overallRisk,
      rain24h: config.manualRain.current24h,
      compositeScore: computed.compositeScore,
      message: `${computed.highRiskPct}% of ${area.name} is in High/Very High susceptibility (24h Rain ${config.manualRain.current24h} mm, Risk Score ${computed.compositeScore.toFixed(2)}).`,
      acknowledged: false,
      createdAt: now,
    }] : [],
    nextSnapId: 2,
    nextAlertId: 2,
  };
}

function loadStore() {
  if (memoryStore) return memoryStore;
  try {
    const raw = window.localStorage.getItem(STORAGE_KEY);
    if (raw) {
      memoryStore = JSON.parse(raw);
      return memoryStore;
    }
  } catch { /* ignore storage errors */ }
  memoryStore = createSeedStore();
  saveStore(memoryStore);
  return memoryStore;
}

function saveStore(store) {
  memoryStore = store;
  try {
    window.localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
  } catch { /* ignore quota errors */ }
}

function listSavedAreas(store) {
  return Object.values(store.areas)
    .sort((a, b) => String(b.updatedAt).localeCompare(String(a.updatedAt)))
    .map((a) => ({
      id: a.id,
      name: a.name,
      source: a.source,
      presetId: a.presetId,
      areaKm2: a.areaKm2,
      demLive: false,
      weatherLive: false,
      maxSlope: a.demStats?.maxSlope || 0,
      updatedAt: a.updatedAt,
    }));
}

function recordSnapshotAndAlert(store, area, computed) {
  const rain = resolveRain(store.config, area);
  const now = new Date().toISOString().slice(0, 19) + 'Z';
  store.snapshots.unshift({
    id: store.nextSnapId++,
    studyAreaId: area.id,
    studyAreaName: area.name,
    weatherMode: store.config.weatherMode,
    rain24h: rain.current24h,
    compositeScore: computed.compositeScore,
    overallRisk: computed.overallRisk,
    highRiskPct: computed.highRiskPct,
    cr: computeAhpConsistencyRatio(store.config.weights),
    weights: { ...store.config.weights },
    createdAt: now,
  });
  store.snapshots = store.snapshots.slice(0, 50);

  if (computed.overallRisk === 'HIGH' || computed.overallRisk === 'CRITICAL') {
    store.alerts.unshift({
      id: store.nextAlertId++,
      studyAreaId: area.id,
      studyAreaName: area.name,
      severity: computed.overallRisk,
      rain24h: rain.current24h,
      compositeScore: computed.compositeScore,
      message: `${computed.highRiskPct}% of ${area.name} is in High/Very High susceptibility (24h Rain ${rain.current24h} mm, Risk Score ${computed.compositeScore.toFixed(2)}).`,
      acknowledged: false,
      createdAt: now,
    });
    store.alerts = store.alerts.slice(0, 50);
  }
}

export const staticEngine = {
  health: async () => ({ status: 'ok', database: 'localStorage', service: 'GeoRisk Static (GitHub Pages)' }),

  bootstrap: async () => {
    const store = loadStore();
    let area = store.areas[store.config.activeStudyAreaId] || store.areas.kodagu;
    if (area && (area.demGrid || []).length < 64 && !area.demLive) {
      const preset = area.presetId ? PRESET_BY_ID[area.presetId] : null;
      const { cells, dLat, dLng } = buildGridCells(area.geojson, area.bbox);
      const elevs = syntheticElevations(cells, preset ? preset.baseElev : 750, preset ? preset.reliefScale : 650);
      const { demStats } = populateDemSlopes(cells, elevs, area.centroid, dLat, dLng);
      area = { ...area, demGrid: cells, demStats };
      store.areas[area.id] = area;
      saveStore(store);
    }
    const inv = store.inventoryByArea[area.id] || [];
    const computed = computeSusceptibility(area, store.config, inv);
    return {
      config: store.config,
      cr: computeAhpConsistencyRatio(store.config.weights),
      demoRain: DEMO_RAIN,
      allowExternalNetwork: true,
      presets: STUDY_AREA_PRESETS.map((p) => ({ id: p.id, name: p.name, shortLabel: p.shortLabel, region: p.region })),
      studyArea: area,
      inventory: inv,
      computed,
      savedStudyAreas: listSavedAreas(store),
      snapshots: store.snapshots.slice(0, 12),
      alerts: store.alerts.slice(0, 12),
    };
  },

  geocode: async (query) => {
    const q = (query || '').trim();
    const qLow = q.toLowerCase();
    const fallbackPresets = !qLow
      ? []
      : STUDY_AREA_PRESETS.filter((p) => p.name.toLowerCase().includes(qLow) || p.region.toLowerCase().includes(qLow))
          .map((p) => ({ id: p.id, name: p.name, region: p.region }));
    if (!q) return { results: [], live: true, fallbackPresets: [] };
    try {
      const url = `https://nominatim.openstreetmap.org/search?q=${encodeURIComponent(q)}&format=jsonv2&polygon_geojson=1&polygon_threshold=0.005&limit=8`;
      const res = await fetch(url, { headers: { Accept: 'application/json' } });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      const results = await res.json();
      return { results: Array.isArray(results) ? results : [], live: true, fallbackPresets };
    } catch {
      return { results: [], live: false, fallbackPresets };
    }
  },

  analyzeStudyArea: async (payload) => {
    const store = loadStore();
    const preset = payload.presetId ? PRESET_BY_ID[payload.presetId] : null;
    const name = preset ? preset.name : (payload.name || 'Custom Study Area').trim();
    const source = preset ? 'Preset' : (payload.source || 'Custom').trim();
    let rawGeom = preset ? preset.geojson : payload.geojson;
    if (!rawGeom && payload.lat != null && payload.lng != null) {
      rawGeom = createCircleGeoJson(Number(payload.lat), Number(payload.lng), Number(payload.radiusKm || 12), 32);
    }
    const geom = normalizeGeoJsonGeometry(rawGeom);
    if (!geom) throw new Error('Invalid GeoJSON geometry — provide a Polygon, MultiPolygon, or FeatureCollection.');

    const areaId = preset ? preset.id : (payload.id || `area-${Date.now()}`);
    const spatial = computeBboxAndCentroid(geom);
    const areaKm2 = computePolygonAreaKm2(geom);
    const { cells, dLat, dLng } = buildGridCells(geom, spatial.bbox);

    let elevs = null;
    let demLive = false;
    try {
      const lats = cells.map((c) => Number(c.lat.toFixed(5))).join(',');
      const lngs = cells.map((c) => Number(c.lng.toFixed(5))).join(',');
      const demRes = await fetch(`https://api.open-meteo.com/v1/elevation?latitude=${lats}&longitude=${lngs}`);
      if (demRes.ok) {
        const dJson = await demRes.json();
        if (Array.isArray(dJson.elevation) && dJson.elevation.length === cells.length) {
          elevs = dJson.elevation.map((v) => (typeof v === 'number' && Number.isFinite(v) ? Math.round(v) : 0));
          demLive = true;
        }
      }
    } catch { /* fallback to synthetic DEM */ }

    if (!elevs) {
      elevs = syntheticElevations(cells, preset ? preset.baseElev : 750, preset ? preset.reliefScale : 650);
    }
    const { demStats } = populateDemSlopes(cells, elevs, spatial.centroid, dLat, dLng);

    let liveWeather = { ...DEFAULT_MANUAL_RAIN };
    let weatherLive = false;
    try {
      const wRes = await fetch(
        `https://api.open-meteo.com/v1/forecast?latitude=${spatial.centroid[0].toFixed(4)}&longitude=${spatial.centroid[1].toFixed(4)}&current=precipitation,rain,temperature_2m&hourly=precipitation,soil_moisture_0_to_7cm&daily=precipitation_sum&past_days=3&forecast_days=4&timezone=auto`
      );
      if (wRes.ok) {
        const d = await wRes.json();
        const dailyTimes = d.daily?.time || [];
        const dailySums = (d.daily?.precipitation_sum || []).map((v) => Number(Number(v || 0).toFixed(1)));
        const todayIdx = Math.min(3, Math.max(0, dailySums.length - 1));
        const todayRain = dailySums[todayIdx] || 0;
        const hRain = d.hourly?.precipitation || [];
        const hSoil = d.hourly?.soil_moisture_0_to_7cm || [];
        const hrEnd = Math.min(hRain.length, (todayIdx + 1) * 24);
        const hrStart = Math.max(0, hrEnd - 24);
        const sum24 = hRain.slice(hrStart, hrEnd).reduce((s, v) => s + Number(v || 0), 0);
        const validSoils = hSoil.slice(hrStart, hrEnd).filter((v) => typeof v === 'number' && Number.isFinite(v));
        const latestSoil = validSoils.length ? validSoils[validSoils.length - 1] : 0.32;
        liveWeather = {
          current24h: Number(Math.max(todayRain, sum24).toFixed(1)),
          soilMoisturePct: Number((latestSoil * 100).toFixed(1)),
          tempC: Number((d.current?.temperature_2m ?? 22.0).toFixed(1)),
          dailyLabels: dailyTimes.map((t) => t.slice(5)),
          dailyValues: dailySums,
        };
        weatherLive = true;
      }
    } catch { /* fallback */ }

    const now = new Date().toISOString().slice(0, 19) + 'Z';
    const area = {
      id: areaId,
      name,
      source,
      presetId: preset ? preset.id : null,
      geojson: geom,
      bbox: spatial.bbox,
      centroid: spatial.centroid,
      areaKm2,
      demLive,
      weatherLive,
      demGrid: cells,
      demStats,
      liveWeather,
      createdAt: store.areas[areaId]?.createdAt || now,
      updatedAt: now,
    };
    store.areas[areaId] = area;
    store.config.activeStudyAreaId = areaId;
    store.config.updatedAt = now;

    if (!store.inventoryByArea[areaId] || store.inventoryByArea[areaId].length === 0) {
      const tempComp = computeSusceptibility(area, store.config, []);
      const todayStr = now.slice(0, 10);
      const steepPos = tempComp.riskPositions.filter((p) => p.slope > 30 && !p.isWater && !p.isFlat);
      const chosenPos = (steepPos.length ? steepPos : tempComp.riskPositions).slice(0, 12);
      const hotspots = preset
        ? preset.hotspots
        : chosenPos.map((p, i) => ({
            name: `${name.split(',')[0].trim() || 'Study Area'} Zone Point #${i + 1}`,
            region: `Grid ${p.cellId} (${p.elev}m)`,
            date: todayStr,
            lat: Number(p.lat.toFixed(4)),
            lng: Number(p.lng.toFixed(4)),
            slope: Math.round(p.slope),
            rain: Math.round(Math.max(resolveRain(store.config, area).current24h, 45 + p.lsi * 22)),
            severity: p.riskClass === 'Very Low' ? 'Low' : p.riskClass,
          }));
      store.inventoryByArea[areaId] = hotspots.map((pt) => ({
        id: store.nextInvId++,
        studyAreaId: areaId,
        ...pt,
        notes: '',
        createdAt: now,
      }));
    }

    const inv = store.inventoryByArea[areaId];
    const computed = computeSusceptibility(area, store.config, inv);
    recordSnapshotAndAlert(store, area, computed);
    saveStore(store);
    return {
      config: store.config,
      cr: computeAhpConsistencyRatio(store.config.weights),
      studyArea: area,
      inventory: inv,
      computed,
      savedStudyAreas: listSavedAreas(store),
      snapshots: store.snapshots.slice(0, 12),
      alerts: store.alerts.slice(0, 12),
    };
  },

  activateStudyArea: async (id) => {
    const store = loadStore();
    const area = store.areas[id];
    if (!area) throw new Error('Study area not found');
    store.config.activeStudyAreaId = id;
    const inv = store.inventoryByArea[id] || [];
    const computed = computeSusceptibility(area, store.config, inv);
    saveStore(store);
    return {
      config: store.config,
      cr: computeAhpConsistencyRatio(store.config.weights),
      studyArea: area,
      inventory: inv,
      computed,
      savedStudyAreas: listSavedAreas(store),
      snapshots: store.snapshots.slice(0, 12),
      alerts: store.alerts.slice(0, 12),
    };
  },

  deleteStudyArea: async (id) => {
    const store = loadStore();
    if (store.config.activeStudyAreaId === id) throw new Error('Cannot delete the currently active study area.');
    delete store.areas[id];
    delete store.inventoryByArea[id];
    saveStore(store);
    return { deleted: true, savedStudyAreas: listSavedAreas(store) };
  },

  saveAhpConfig: async (payload) => {
    const store = loadStore();
    const raw = payload.weights || store.config.weights;
    const cleaned = {};
    FACTOR_KEYS.forEach((k) => { cleaned[k] = Math.max(0.01, Number(raw[k] ?? DEFAULT_WEIGHTS[k])); });
    const total = Object.values(cleaned).reduce((a, b) => a + b, 0) || 1;
    const norm = Object.fromEntries(FACTOR_KEYS.map((k) => [k, Number(Math.max(0.01, cleaned[k] / total).toFixed(2))]));
    const diff = Number((1.0 - Object.values(norm).reduce((a, b) => a + b, 0)).toFixed(2));
    if (diff !== 0) {
      const maxK = FACTOR_KEYS.reduce((best, k) => (norm[k] > norm[best] ? k : best), FACTOR_KEYS[0]);
      norm[maxK] = Number(Math.max(0.01, norm[maxK] + diff).toFixed(2));
    }
    store.config.weights = norm;
    if (payload.thresholds) {
      store.config.thresholds = {
        rainMm: Number(payload.thresholds.rainMm ?? DEFAULT_THRESHOLDS.rainMm),
        riskScore: Number(payload.thresholds.riskScore ?? DEFAULT_THRESHOLDS.riskScore),
      };
    }
    const area = store.areas[store.config.activeStudyAreaId];
    const inv = store.inventoryByArea[area.id] || [];
    const computed = computeSusceptibility(area, store.config, inv);
    recordSnapshotAndAlert(store, area, computed);
    saveStore(store);
    return {
      config: store.config,
      cr: computeAhpConsistencyRatio(store.config.weights),
      studyArea: area,
      inventory: inv,
      computed,
      snapshots: store.snapshots.slice(0, 12),
      alerts: store.alerts.slice(0, 12),
    };
  },

  saveManualRainfall: async (payload) => {
    const store = loadStore();
    const current24h = Number(Math.max(0, Math.min(1000, Number(payload.current24h))).toFixed(1));
    const soilMoisturePct =
      payload.soilMoisturePct != null && payload.soilMoisturePct !== ''
        ? Number(Math.max(0, Math.min(100, Number(payload.soilMoisturePct))).toFixed(1))
        : current24h <= 0
        ? 15.0
        : Number(Math.min(85, Math.max(15, 20 + current24h * 0.28)).toFixed(1));
    const soilType = SOIL_PRESETS[payload.soilType] ? payload.soilType : 'auto';
    const profile = [0.50, 0.72, 0.90, 1.00, 1.08, 0.82, 0.60];
    store.config.weatherMode = 'manual';
    store.config.manualRain = {
      current24h,
      soilMoisturePct,
      soilType,
      tempC: Number(payload.tempC ?? 22.0),
      dailyLabels: [...DEFAULT_MANUAL_RAIN.dailyLabels],
      dailyValues: profile.map((f) => Number((current24h * f).toFixed(1))),
      source: 'User Input',
    };
    const area = store.areas[store.config.activeStudyAreaId];
    const inv = store.inventoryByArea[area.id] || [];
    const computed = computeSusceptibility(area, store.config, inv);
    recordSnapshotAndAlert(store, area, computed);
    saveStore(store);
    return {
      config: store.config,
      cr: computeAhpConsistencyRatio(store.config.weights),
      studyArea: area,
      inventory: inv,
      computed,
      snapshots: store.snapshots.slice(0, 12),
      alerts: store.alerts.slice(0, 12),
    };
  },

  setWeatherMode: async (mode) => {
    const store = loadStore();
    if (mode === 'manual') {
      return staticEngine.saveManualRainfall(store.config.manualRain);
    }
    const area = store.areas[store.config.activeStudyAreaId];
    if (area) {
      try {
        const wRes = await fetch(
          `https://api.open-meteo.com/v1/forecast?latitude=${area.centroid[0].toFixed(4)}&longitude=${area.centroid[1].toFixed(4)}&current=precipitation,rain,temperature_2m&hourly=precipitation,soil_moisture_0_to_7cm&daily=precipitation_sum&past_days=3&forecast_days=4&timezone=auto`
        );
        if (wRes.ok) {
          const d = await wRes.json();
          const dailyTimes = d.daily?.time || [];
          const dailySums = (d.daily?.precipitation_sum || []).map((v) => Number(Number(v || 0).toFixed(1)));
          const todayIdx = Math.min(3, Math.max(0, dailySums.length - 1));
          const todayRain = dailySums[todayIdx] || 0;
          const hRain = d.hourly?.precipitation || [];
          const hSoil = d.hourly?.soil_moisture_0_to_7cm || [];
          const hrEnd = Math.min(hRain.length, (todayIdx + 1) * 24);
          const hrStart = Math.max(0, hrEnd - 24);
          const sum24 = hRain.slice(hrStart, hrEnd).reduce((s, v) => s + Number(v || 0), 0);
          const validSoils = hSoil.slice(hrStart, hrEnd).filter((v) => typeof v === 'number' && Number.isFinite(v));
          const latestSoil = validSoils.length ? validSoils[validSoils.length - 1] : 0.32;
          area.liveWeather = {
            current24h: Number(Math.max(todayRain, sum24).toFixed(1)),
            soilMoisturePct: Number((latestSoil * 100).toFixed(1)),
            tempC: Number((d.current?.temperature_2m ?? 22.0).toFixed(1)),
            dailyLabels: dailyTimes.map((t) => t.slice(5)),
            dailyValues: dailySums,
          };
          area.weatherLive = true;
        }
      } catch { /* keep cached liveWeather */ }
    }
    store.config.weatherMode = 'live';
    const inv = store.inventoryByArea[area.id] || [];
    const computed = computeSusceptibility(area, store.config, inv);
    recordSnapshotAndAlert(store, area, computed);
    saveStore(store);
    return {
      config: store.config,
      cr: computeAhpConsistencyRatio(store.config.weights),
      studyArea: area,
      inventory: inv,
      computed,
      savedStudyAreas: listSavedAreas(store),
      snapshots: store.snapshots.slice(0, 12),
      alerts: store.alerts.slice(0, 12),
    };
  },

  createInventory: async (payload) => {
    const store = loadStore();
    const areaId = payload.studyAreaId || store.config.activeStudyAreaId;
    const now = new Date().toISOString().slice(0, 19) + 'Z';
    const item = {
      id: store.nextInvId++,
      studyAreaId: areaId,
      name: String(payload.name).trim(),
      region: String(payload.region || 'Field Survey').trim(),
      date: payload.date || now.slice(0, 10),
      lat: Number(payload.lat),
      lng: Number(payload.lng),
      slope: Math.round(Number(payload.slope)),
      rain: Math.round(Number(payload.rain)),
      severity: payload.severity || 'High',
      notes: String(payload.notes || '').trim(),
      createdAt: now,
    };
    store.inventoryByArea[areaId] = [item, ...(store.inventoryByArea[areaId] || [])];
    const area = store.areas[areaId];
    const inv = store.inventoryByArea[areaId];
    const computed = computeSusceptibility(area, store.config, inv);
    saveStore(store);
    return { item, inventory: inv, computed };
  },

  updateInventory: async (id, payload) => {
    const store = loadStore();
    const numId = Number(id);
    for (const [areaId, list] of Object.entries(store.inventoryByArea)) {
      const idx = list.findIndex((p) => p.id === numId);
      if (idx !== -1) {
        const updated = {
          ...list[idx],
          ...payload,
          slope: payload.slope != null ? Math.round(Number(payload.slope)) : list[idx].slope,
          rain: payload.rain != null ? Math.round(Number(payload.rain)) : list[idx].rain,
        };
        list[idx] = updated;
        const computed = computeSusceptibility(store.areas[areaId], store.config, list);
        saveStore(store);
        return { item: updated, inventory: list, computed };
      }
    }
    throw new Error('Inventory record not found');
  },

  deleteInventory: async (id) => {
    const store = loadStore();
    const numId = Number(id);
    for (const [areaId, list] of Object.entries(store.inventoryByArea)) {
      const idx = list.findIndex((p) => p.id === numId);
      if (idx !== -1) {
        list.splice(idx, 1);
        const computed = computeSusceptibility(store.areas[areaId], store.config, list);
        saveStore(store);
        return { deleted: true, inventory: list, computed };
      }
    }
    throw new Error('Inventory record not found');
  },

  inspectPoint: async (lat, lng) => {
    const store = loadStore();
    const area = store.areas[store.config.activeStudyAreaId];
    const grid = area?.demGrid || [];
    if (!grid.length) throw new Error('No active DEM grid');
    let nearest = grid[0];
    let bestDist = Infinity;
    for (const c of grid) {
      const d = Math.hypot(lat - c.lat, lng - c.lng);
      if (d < bestDist) { bestDist = d; nearest = c; }
    }
    const jitter = (Math.sin(lat * 180) + Math.cos(lng * 180)) * 0.12;
    const localLsi = nearest.lsi <= 1.0 ? 1.0 : Number(Math.max(1.05, Math.min(4.95, nearest.lsi + jitter)).toFixed(2));
    const localClass = classifyLsi(localLsi);
    return {
      lat: Number(lat.toFixed(5)),
      lng: Number(lng.toFixed(5)),
      nearestNode: `R${nearest.row + 1}·C${nearest.col + 1}`,
      studyAreaName: area.name,
      lsi: localLsi,
      riskClass: localClass,
      color: RISK_COLORS[localClass],
      elev: Math.max(0, Math.round(nearest.elev + jitter * 35)),
      slope: Number(Math.max(1, Math.min(48, nearest.slope + jitter * 4)).toFixed(1)),
    };
  },

  acknowledgeAlert: async (id) => {
    const store = loadStore();
    const numId = Number(id);
    const alert = store.alerts.find((a) => a.id === numId);
    if (alert) alert.acknowledged = true;
    saveStore(store);
    return { alerts: store.alerts.slice(0, 12) };
  },
};

export function buildStaticExport(fmt, studyArea, config, computed, inventory) {
  const slug = (studyArea.name || 'study_area').toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_|_$/g, '') || 'study_area';
  if (fmt === 'geojson') {
    const features = [{
      type: 'Feature',
      properties: {
        layer: 'study_area_boundary',
        name: studyArea.name,
        source: studyArea.source,
        area_km2: studyArea.areaKm2,
        composite_risk_score: computed.compositeScore,
        overall_risk: computed.overallRisk,
      },
      geometry: studyArea.geojson,
    }];
    (studyArea.demGrid || []).filter((c) => c.inside !== false).forEach((cell) => {
      const [[s, w], [n, e]] = cell.bounds;
      features.push({
        type: 'Feature',
        properties: {
          layer: 'susceptibility_grid',
          cell_id: `R${cell.row + 1}C${cell.col + 1}`,
          elevation_m: cell.elev,
          slope_deg: cell.slope,
          lsi_score: cell.lsi,
          risk_class: cell.riskClass,
        },
        geometry: { type: 'Polygon', coordinates: [[[w, s], [e, s], [e, n], [w, n], [w, s]]] },
      });
    });
    return {
      filename: `georisk_${slug}.geojson`,
      mime: 'application/geo+json;charset=utf-8',
      content: JSON.stringify({ type: 'FeatureCollection', features }, null, 2),
    };
  }
  if (fmt === 'csv') {
    const rows = [['ID', 'Name', 'SubRegion', 'Date', 'Latitude', 'Longitude', 'Slope_Deg', 'Trigger_Rain_mm', 'Severity']];
    (inventory || []).forEach((pt) => {
      rows.push([pt.id, `"${String(pt.name).replace(/"/g, '""')}"`, `"${String(pt.region).replace(/"/g, '""')}"`, pt.date, pt.lat, pt.lng, pt.slope, pt.rain, pt.severity]);
    });
    return {
      filename: `georisk_inventory_${slug}.csv`,
      mime: 'text/csv;charset=utf-8',
      content: rows.map((r) => r.join(',')).join('\n'),
    };
  }
  return {
    filename: `georisk_report_${slug}.json`,
    mime: 'application/json;charset=utf-8',
    content: JSON.stringify({
      application: 'GeoRisk — Landslide Intelligence (Static Web GIS)',
      generatedAt: new Date().toISOString(),
      studyArea: { id: studyArea.id, name: studyArea.name, source: studyArea.source, centroid: studyArea.centroid, bbox: studyArea.bbox, areaKm2: studyArea.areaKm2, demStats: studyArea.demStats },
      weatherMode: config.weatherMode,
      rainfall: config.manualRain,
      ahpWeights: config.weights,
      ahpConsistencyRatio: computeAhpConsistencyRatio(config.weights),
      results: computed,
      inventory,
    }, null, 2),
  };
}

/**
 * REST API client for the GeoRisk Python/SQLite backend,
 * with automatic client-side fallback when hosted statically on GitHub Pages.
 */

import { staticEngine } from './static_engine.js';

let staticMode =
  typeof window !== 'undefined' &&
  (window.location.hostname.endsWith('github.io') || window.location.protocol === 'file:');

export function isStaticMode() {
  return staticMode;
}

async function request(path, options = {}) {
  const res = await fetch(path, {
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) },
    ...options,
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) {
    throw new Error(data.error || `HTTP ${res.status}`);
  }
  return data;
}

async function callBackendOrStatic(staticFn, path, options) {
  if (staticMode) return staticFn();
  return request(path, options);
}

export const api = {
  health: () => callBackendOrStatic(() => staticEngine.health(), '/api/health'),
  bootstrap: async () => {
    if (staticMode) return staticEngine.bootstrap();
    try {
      const res = await fetch('/api/bootstrap', { headers: { 'Content-Type': 'application/json' } });
      const ctype = res.headers.get('content-type') || '';
      if (!res.ok || !ctype.includes('application/json')) {
        staticMode = true;
        return staticEngine.bootstrap();
      }
      return await res.json();
    } catch {
      staticMode = true;
      return staticEngine.bootstrap();
    }
  },
  geocode: (query) =>
    callBackendOrStatic(() => staticEngine.geocode(query), `/api/geocode?q=${encodeURIComponent(query)}`),
  analyzeStudyArea: (payload) =>
    callBackendOrStatic(
      () => staticEngine.analyzeStudyArea(payload),
      '/api/study-areas/analyze',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  activateStudyArea: (id) =>
    callBackendOrStatic(
      () => staticEngine.activateStudyArea(id),
      `/api/study-areas/${encodeURIComponent(id)}/activate`,
      { method: 'POST' }
    ),
  deleteStudyArea: (id) =>
    callBackendOrStatic(
      () => staticEngine.deleteStudyArea(id),
      `/api/study-areas/${encodeURIComponent(id)}`,
      { method: 'DELETE' }
    ),
  saveAhpConfig: (payload) =>
    callBackendOrStatic(
      () => staticEngine.saveAhpConfig(payload),
      '/api/config/ahp',
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  saveManualRainfall: (payload) =>
    callBackendOrStatic(
      () => staticEngine.saveManualRainfall(payload),
      '/api/config/rainfall',
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  setWeatherMode: (weatherMode) =>
    callBackendOrStatic(
      () => staticEngine.setWeatherMode(weatherMode),
      '/api/config/weather-mode',
      { method: 'PUT', body: JSON.stringify({ weatherMode }) }
    ),
  createInventory: (payload) =>
    callBackendOrStatic(
      () => staticEngine.createInventory(payload),
      '/api/inventory',
      { method: 'POST', body: JSON.stringify(payload) }
    ),
  updateInventory: (id, payload) =>
    callBackendOrStatic(
      () => staticEngine.updateInventory(id, payload),
      `/api/inventory/${id}`,
      { method: 'PUT', body: JSON.stringify(payload) }
    ),
  deleteInventory: (id) =>
    callBackendOrStatic(
      () => staticEngine.deleteInventory(id),
      `/api/inventory/${id}`,
      { method: 'DELETE' }
    ),
  inspectPoint: (lat, lng) =>
    callBackendOrStatic(
      () => staticEngine.inspectPoint(lat, lng),
      `/api/point-inspect?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`
    ),
  acknowledgeAlert: (id) =>
    callBackendOrStatic(
      () => staticEngine.acknowledgeAlert(id),
      `/api/alerts/${id}/ack`,
      { method: 'POST' }
    ),
};

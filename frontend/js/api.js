/** REST API client for the GeoRisk Python/SQLite backend. */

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

export const api = {
  health: () => request('/api/health'),
  bootstrap: () => request('/api/bootstrap'),
  geocode: (query) => request(`/api/geocode?q=${encodeURIComponent(query)}`),
  analyzeStudyArea: (payload) =>
    request('/api/study-areas/analyze', { method: 'POST', body: JSON.stringify(payload) }),
  activateStudyArea: (id) =>
    request(`/api/study-areas/${encodeURIComponent(id)}/activate`, { method: 'POST' }),
  deleteStudyArea: (id) =>
    request(`/api/study-areas/${encodeURIComponent(id)}`, { method: 'DELETE' }),
  saveAhpConfig: (payload) =>
    request('/api/config/ahp', { method: 'PUT', body: JSON.stringify(payload) }),
  saveManualRainfall: (payload) =>
    request('/api/config/rainfall', { method: 'PUT', body: JSON.stringify(payload) }),
  setWeatherMode: (weatherMode) =>
    request('/api/config/weather-mode', { method: 'PUT', body: JSON.stringify({ weatherMode }) }),
  createInventory: (payload) =>
    request('/api/inventory', { method: 'POST', body: JSON.stringify(payload) }),
  updateInventory: (id, payload) =>
    request(`/api/inventory/${id}`, { method: 'PUT', body: JSON.stringify(payload) }),
  deleteInventory: (id) =>
    request(`/api/inventory/${id}`, { method: 'DELETE' }),
  inspectPoint: (lat, lng) =>
    request(`/api/point-inspect?lat=${encodeURIComponent(lat)}&lng=${encodeURIComponent(lng)}`),
  acknowledgeAlert: (id) =>
    request(`/api/alerts/${id}/ack`, { method: 'POST' }),
};

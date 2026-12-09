/**
 * Interactive 3D Terrain & Satellite Susceptibility Surface Renderer (zero-dependency HTML5 Canvas).
 * Supports 360° orbit drag, scroll zoom, vertical exaggeration, Esri Satellite texture draping,
 * Risk/Slope/Elevation overlays, 3D hotspot pins, and cell hover inspection.
 */

import { RISK_COLORS, escapeHtml, state } from './state.js';

const cam = {
  yaw: -0.68,
  pitch: 0.56,
  zoom: 0.94,
  exaggeration: 2.0,
  colorMode: 'satellite', // 'satellite' | 'sat_risk' | 'risk' | 'slope' | 'elevation'
  autoRotate: false,
  showGridLines: false,
  dragging: false,
  lastX: 0,
  lastY: 0,
  hoverScreenX: null,
  hoverScreenY: null,
  rafId: null,
};

let bound = false;
let lastScreenCells = [];

const satCache = {
  key: null,
  canvas: null,
  loading: false,
  loadedCount: 0,
  totalCount: 0,
  failed: false,
};

function hexToRgb(hex) {
  const clean = (hex || '#84cc16').replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shadeColor(rgb, factor, alpha = 1) {
  const f = Math.max(0.38, Math.min(1.22, factor));
  const r = Math.min(255, Math.round(rgb[0] * f));
  const g = Math.min(255, Math.round(rgb[1] * f));
  const b = Math.min(255, Math.round(rgb[2] * f));
  return alpha < 1 ? `rgba(${r}, ${g}, ${b}, ${alpha})` : `rgb(${r}, ${g}, ${b})`;
}

function getElevationColor(normElev) {
  if (normElev < 0.25) return [34, 150, 95];
  if (normElev < 0.5) return [132, 204, 22];
  if (normElev < 0.75) return [217, 155, 42];
  return [180, 83, 60];
}

function getSlopeColor(slopeDeg) {
  if (slopeDeg > 36) return hexToRgb('#dc2626');
  if (slopeDeg > 30) return hexToRgb('#f97316');
  if (slopeDeg > 15) return hexToRgb('#84cc16');
  return hexToRgb('#16a34a');
}

function getCellRgb(cell, minElev, elevSpan) {
  if (cam.colorMode === 'elevation') {
    return getElevationColor((cell.elev - minElev) / elevSpan);
  }
  if (cam.colorMode === 'slope') {
    return getSlopeColor(cell.slope || 0);
  }
  if (cell.isWater) return [14, 165, 233];
  return hexToRgb(cell.color || RISK_COLORS[cell.riskClass] || '#84cc16');
}

function lng2tileX(lng, z) {
  return ((lng + 180) / 360) * Math.pow(2, z);
}

function lat2tileY(lat, z) {
  const rad = (Math.max(-85, Math.min(85, lat)) * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, z);
}

function updateSatStatusBadge() {
  const badge = document.getElementById('terrain3dSatStatus');
  if (!badge) return;
  if (cam.colorMode !== 'satellite' && cam.colorMode !== 'sat_risk') {
    badge.classList.add('hidden');
    return;
  }
  badge.classList.remove('hidden');
  if (satCache.loading) {
    badge.textContent = `Loading Satellite (${satCache.loadedCount}/${satCache.totalCount} tiles)...`;
    badge.className = 'px-2.5 py-1 rounded-lg bg-amber-500/20 border border-amber-400/30 text-[11px] font-semibold text-amber-200';
  } else if (satCache.loadedCount > 0) {
    badge.textContent = 'Esri World Imagery Live';
    badge.className = 'px-2.5 py-1 rounded-lg bg-emerald-500/20 border border-emerald-400/30 text-[11px] font-semibold text-emerald-200';
  } else {
    badge.textContent = 'Satellite Offline Fallback';
    badge.className = 'px-2.5 py-1 rounded-lg bg-slate-700/80 border border-slate-500/40 text-[11px] font-semibold text-slate-300';
  }
}

function ensureSatelliteTexture() {
  const sa = state.studyArea;
  if (!sa?.bbox) return null;
  const b = sa.bbox;
  const key = `${sa.id}:${b.minLat.toFixed(4)},${b.minLng.toFixed(4)},${b.maxLat.toFixed(4)},${b.maxLng.toFixed(4)}`;
  if (satCache.key === key && satCache.canvas) {
    updateSatStatusBadge();
    return satCache.canvas;
  }

  // Pick zoom so bbox spans roughly 2..4 tiles across
  let z = 11;
  for (let cand = 14; cand >= 7; cand--) {
    const spanX = lng2tileX(b.maxLng, cand) - lng2tileX(b.minLng, cand);
    const spanY = lat2tileY(b.minLat, cand) - lat2tileY(b.maxLat, cand);
    if (spanX <= 4.2 && spanY <= 4.2) {
      z = cand;
      break;
    }
  }

  const xMin = lng2tileX(b.minLng, z);
  const xMax = lng2tileX(b.maxLng, z);
  const yMin = lat2tileY(b.maxLat, z);
  const yMax = lat2tileY(b.minLat, z);

  const tx0 = Math.floor(xMin);
  const tx1 = Math.floor(xMax);
  const ty0 = Math.floor(yMin);
  const ty1 = Math.floor(yMax);

  const texSize = 640;
  const off = document.createElement('canvas');
  off.width = texSize;
  off.height = texSize;
  const octx = off.getContext('2d');
  // Base natural satellite-toned placeholder while tiles stream in
  octx.fillStyle = '#254231';
  octx.fillRect(0, 0, texSize, texSize);

  const tiles = [];
  const maxTileIdx = Math.pow(2, z) - 1;
  for (let tx = tx0; tx <= tx1; tx++) {
    for (let ty = ty0; ty <= ty1; ty++) {
      if (ty < 0 || ty > maxTileIdx) continue;
      const wrappedX = ((tx % (maxTileIdx + 1)) + (maxTileIdx + 1)) % (maxTileIdx + 1);
      tiles.push({ tx, ty, wrappedX });
    }
  }

  satCache.key = key;
  satCache.canvas = off;
  satCache.loading = tiles.length > 0;
  satCache.loadedCount = 0;
  satCache.totalCount = tiles.length;
  satCache.failed = false;
  updateSatStatusBadge();

  let settled = 0;
  const dxSpan = Math.max(1e-6, xMax - xMin);
  const dySpan = Math.max(1e-6, yMax - yMin);

  tiles.forEach(({ tx, ty, wrappedX }) => {
    const img = new Image();
    img.onload = () => {
      if (satCache.key !== key) return;
      const dx = ((tx - xMin) / dxSpan) * texSize;
      const dy = ((ty - yMin) / dySpan) * texSize;
      const dw = (1 / dxSpan) * texSize;
      const dh = (1 / dySpan) * texSize;
      octx.drawImage(img, dx, dy, dw, dh);
      satCache.loadedCount += 1;
      settled += 1;
      if (settled >= tiles.length) satCache.loading = false;
      updateSatStatusBadge();
      if (state.activeView === 'terrain-3d') render3DTerrain();
    };
    img.onerror = () => {
      if (satCache.key !== key) return;
      settled += 1;
      if (settled >= tiles.length) {
        satCache.loading = false;
        satCache.failed = satCache.loadedCount === 0;
      }
      updateSatStatusBadge();
    };
    img.src = `https://server.arcgisonline.com/ArcGIS/rest/services/World_Imagery/MapServer/tile/${z}/${ty}/${wrappedX}`;
  });

  return off;
}

function mapTexturedTri(ctx, tex, p0, p1, p2) {
  const denom = (p1.u - p0.u) * (p2.v - p0.v) - (p2.u - p0.u) * (p1.v - p0.v);
  if (Math.abs(denom) < 1e-5) return;

  const a = ((p1.sx - p0.sx) * (p2.v - p0.v) - (p2.sx - p0.sx) * (p1.v - p0.v)) / denom;
  const b = ((p1.sy - p0.sy) * (p2.v - p0.v) - (p2.sy - p0.sy) * (p1.v - p0.v)) / denom;
  const c = ((p2.sx - p0.sx) * (p1.u - p0.u) - (p1.sx - p0.sx) * (p2.u - p0.u)) / denom;
  const d = ((p2.sy - p0.sy) * (p1.u - p0.u) - (p1.sy - p0.sy) * (p2.u - p0.u)) / denom;
  const e = p0.sx - a * p0.u - c * p0.v;
  const f = p0.sy - b * p0.u - d * p0.v;

  // Expand clip triangle slightly from centroid to prevent subpixel hairline gaps
  const cx = (p0.sx + p1.sx + p2.sx) / 3;
  const cy = (p0.sy + p1.sy + p2.sy) / 3;
  const expand = (px, py) => {
    const dx = px - cx;
    const dy = py - cy;
    const len = Math.hypot(dx, dy) || 1;
    return [px + (dx / len) * 0.55, py + (dy / len) * 0.55];
  };
  const [e0x, e0y] = expand(p0.sx, p0.sy);
  const [e1x, e1y] = expand(p1.sx, p1.sy);
  const [e2x, e2y] = expand(p2.sx, p2.sy);

  ctx.save();
  ctx.beginPath();
  ctx.moveTo(e0x, e0y);
  ctx.lineTo(e1x, e1y);
  ctx.lineTo(e2x, e2y);
  ctx.closePath();
  ctx.clip();
  ctx.transform(a, b, c, d, e, f);
  ctx.drawImage(tex, 0, 0);
  ctx.restore();
}

function projectPoint(wx, wy, wz, width, height) {
  const cosY = Math.cos(cam.yaw);
  const sinY = Math.sin(cam.yaw);
  const cosP = Math.cos(cam.pitch);
  const sinP = Math.sin(cam.pitch);

  const rx = wx * cosY - wy * sinY;
  const ry = wx * sinY + wy * cosY;

  const y2 = ry * cosP - wz * sinP;
  const z2 = ry * sinP + wz * cosP;

  const dist = 3.2;
  const persp = dist / Math.max(0.6, dist - y2 * 0.45);
  const scale = Math.min(width, height) * 0.37 * cam.zoom * persp;

  return {
    sx: width * 0.54 + rx * scale,
    sy: height * 0.57 - z2 * scale,
    depth: y2,
    scale,
  };
}

function buildInterpolatedMesh(demGrid, texSize = 640) {
  const n = Math.max(2, Math.round(Math.sqrt(demGrid.length)));
  const grid = Array.from({ length: n }, () => Array(n).fill(null));
  demGrid.forEach((c) => {
    if (c.row < n && c.col < n) grid[c.row][c.col] = c;
  });

  const sub = 23; // 23x23 surface mesh for crisp, fast 3D satellite draping
  const pts = [];
  const minElev = state.studyArea?.demStats?.minElev ?? 0;
  const maxElev = state.studyArea?.demStats?.maxElev ?? 100;
  const elevSpan = Math.max(40, maxElev - minElev);

  const sampleBilinear = (fr, fc) => {
    const r0 = Math.floor(fr);
    const c0 = Math.floor(fc);
    const r1 = Math.min(n - 1, r0 + 1);
    const c1 = Math.min(n - 1, c0 + 1);
    const tr = fr - r0;
    const tc = fc - c0;

    const a = grid[r0][c0];
    const b = grid[r0][c1];
    const d = grid[r1][c0];
    const e = grid[r1][c1];

    const elev =
      a.elev * (1 - tr) * (1 - tc) +
      b.elev * (1 - tr) * tc +
      d.elev * tr * (1 - tc) +
      e.elev * tr * tc;
    const slope =
      a.slope * (1 - tr) * (1 - tc) +
      b.slope * (1 - tr) * tc +
      d.slope * tr * (1 - tc) +
      e.slope * tr * tc;

    const nr = Math.round(fr);
    const nc = Math.round(fc);
    const nearest = grid[Math.min(n - 1, nr)][Math.min(n - 1, nc)];
    return { elev, slope, nearest };
  };

  for (let i = 0; i < sub; i++) {
    const row = [];
    for (let j = 0; j < sub; j++) {
      const fr = (i / (sub - 1)) * (n - 1);
      const fc = (j / (sub - 1)) * (n - 1);
      const { elev, slope, nearest } = sampleBilinear(fr, fc);
      const wx = (j / (sub - 1) - 0.5) * 2.1;
      const wy = (i / (sub - 1) - 0.5) * 2.1;
      const elevNorm = (elev - minElev) / elevSpan;
      const wz = (elevNorm - 0.35) * 0.34 * cam.exaggeration;
      const u = (j / (sub - 1)) * texSize;
      const v = (1 - i / (sub - 1)) * texSize;
      row.push({ wx, wy, wz, u, v, elev, slope, nearest, elevNorm });
    }
    pts.push(row);
  }

  return { pts, sub, n, minElev, elevSpan };
}

export function render3DTerrain() {
  const canvas = document.getElementById('terrain3dCanvas');
  if (!canvas || !state.studyArea?.demGrid?.length) return;
  const ctx = canvas.getContext('2d');
  const rect = canvas.parentElement.getBoundingClientRect();
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const w = Math.max(320, Math.floor(rect.width));
  const h = Math.max(360, Math.floor(rect.height));

  if (canvas.width !== w * dpr || canvas.height !== h * dpr) {
    canvas.width = w * dpr;
    canvas.height = h * dpr;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  // Studio dark sky gradient
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#07110f');
  bg.addColorStop(0.55, '#0f1f1c');
  bg.addColorStop(1, '#16302b');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const isSatMode = cam.colorMode === 'satellite' || cam.colorMode === 'sat_risk';
  const satTex = isSatMode ? ensureSatelliteTexture() : null;
  updateSatStatusBadge();

  const texSize = satTex ? satTex.width : 640;
  const { pts, sub, minElev, elevSpan } = buildInterpolatedMesh(state.studyArea.demGrid, texSize);

  const proj = pts.map((row) =>
    row.map((v) => ({
      ...v,
      ...projectPoint(v.wx, v.wy, v.wz, w, h),
    }))
  );

  const sun = { x: -0.55, y: 0.45, z: 0.70 };
  const quads = [];
  for (let i = 0; i < sub - 1; i++) {
    for (let j = 0; j < sub - 1; j++) {
      const p00 = proj[i][j];
      const p10 = proj[i + 1][j];
      const p11 = proj[i + 1][j + 1];
      const p01 = proj[i][j + 1];

      const ux = p01.wx - p00.wx;
      const uy = p01.wy - p00.wy;
      const uz = p01.wz - p00.wz;
      const vx = p10.wx - p00.wx;
      const vy = p10.wy - p00.wy;
      const vz = p10.wz - p00.wz;
      const nx = uy * vz - uz * vy;
      const ny = uz * vx - ux * vz;
      const nz = ux * vy - uy * vx;
      const nLen = Math.hypot(nx, ny, nz) || 1;
      const sunDot = Math.max(0, (nx * sun.x + ny * sun.y + nz * sun.z) / nLen);
      const shade = 0.68 + 0.48 * sunDot;

      const cell = p00.nearest;
      const inside = cell.inside !== false;
      const depth = (p00.depth + p10.depth + p11.depth + p01.depth) * 0.25;
      quads.push({
        p00,
        p10,
        p11,
        p01,
        depth,
        inside,
        cell,
        shade,
        sunDot,
        baseRgb: inside ? getCellRgb(cell, minElev, elevSpan) : [51, 65, 85],
      });
    }
  }

  quads.sort((a, b) => a.depth - b.depth);

  lastScreenCells = [];
  for (const q of quads) {
    if (isSatMode && satTex && satCache.loadedCount > 0) {
      mapTexturedTri(ctx, satTex, q.p00, q.p01, q.p11);
      mapTexturedTri(ctx, satTex, q.p00, q.p11, q.p10);

      // Apply directional 3D hillshade + optional outside-boundary mask / risk overlay
      ctx.beginPath();
      ctx.moveTo(q.p00.sx, q.p00.sy);
      ctx.lineTo(q.p01.sx, q.p01.sy);
      ctx.lineTo(q.p11.sx, q.p11.sy);
      ctx.lineTo(q.p10.sx, q.p10.sy);
      ctx.closePath();

      if (!q.inside) {
        ctx.fillStyle = 'rgba(11, 23, 21, 0.58)';
        ctx.fill();
      } else {
        // Subtle hillshade shadow on back-facing slopes
        const shadowAlpha = Math.max(0, 0.34 - q.sunDot * 0.36);
        if (shadowAlpha > 0.02) {
          ctx.fillStyle = `rgba(10, 18, 28, ${shadowAlpha.toFixed(2)})`;
          ctx.fill();
        }
        if (cam.colorMode === 'sat_risk') {
          const tintAlpha = q.cell.isWater ? 0.32 : q.cell.slope > 30 ? 0.42 : 0.16;
          ctx.fillStyle = shadeColor(q.baseRgb, 1.0, tintAlpha);
          ctx.fill();
        }
      }
      if (cam.showGridLines) {
        ctx.strokeStyle = 'rgba(255, 255, 255, 0.12)';
        ctx.lineWidth = 0.5;
        ctx.stroke();
      }
    } else {
      ctx.beginPath();
      ctx.moveTo(q.p00.sx, q.p00.sy);
      ctx.lineTo(q.p01.sx, q.p01.sy);
      ctx.lineTo(q.p11.sx, q.p11.sy);
      ctx.lineTo(q.p10.sx, q.p10.sy);
      ctx.closePath();
      ctx.fillStyle = shadeColor(q.baseRgb, q.inside ? q.shade : q.shade * 0.55);
      ctx.fill();
      if (cam.showGridLines || !isSatMode) {
        ctx.strokeStyle = q.inside ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.12)';
        ctx.lineWidth = 0.6;
        ctx.stroke();
      }
    }
  }

  // Record center screen coordinates of original DEM cells for hover picking & pins
  const bbox = state.studyArea.bbox;
  const latSpan = Math.max(0.001, bbox.maxLat - bbox.minLat);
  const lngSpan = Math.max(0.001, bbox.maxLng - bbox.minLng);

  const geoToWorld = (lat, lng, elev) => {
    const u = (lng - bbox.minLng) / lngSpan;
    const v = (lat - bbox.minLat) / latSpan;
    const wx = (u - 0.5) * 2.1;
    const wy = (v - 0.5) * 2.1;
    const elevNorm = (elev - minElev) / elevSpan;
    const wz = (elevNorm - 0.35) * 0.34 * cam.exaggeration;
    return { wx, wy, wz };
  };

  state.studyArea.demGrid.forEach((cell) => {
    const { wx, wy, wz } = geoToWorld(cell.lat, cell.lng, cell.elev);
    const pt = projectPoint(wx, wy, wz, w, h);
    lastScreenCells.push({ cell, sx: pt.sx, sy: pt.sy, depth: pt.depth });
  });

  // Render hotspot / inventory 3D pins + Peak Risk pin
  const pins = [];
  (state.inventory || []).forEach((pt) => {
    const nearest = state.studyArea.demGrid.reduce((best, c) =>
      Math.hypot(pt.lat - c.lat, pt.lng - c.lng) < Math.hypot(pt.lat - best.lat, pt.lng - best.lng) ? c : best
    );
    const { wx, wy, wz } = geoToWorld(pt.lat, pt.lng, nearest.elev);
    const base = projectPoint(wx, wy, wz, w, h);
    const top = projectPoint(wx, wy, wz + 0.16, w, h);
    pins.push({
      base,
      top,
      color: RISK_COLORS[pt.severity] || '#dc2626',
      label: pt.name,
      isPeak: false,
      depth: base.depth,
    });
  });

  const peak = state.computed?.peakRiskPosition;
  if (peak) {
    const { wx, wy, wz } = geoToWorld(peak.lat, peak.lng, peak.elev);
    const base = projectPoint(wx, wy, wz, w, h);
    const top = projectPoint(wx, wy, wz + 0.25, w, h);
    pins.push({
      base,
      top,
      color: '#ef4444',
      label: `PEAK ${peak.cellId} (${peak.riskClass}, LSI ${peak.lsi})`,
      isPeak: true,
      depth: base.depth + 0.05,
    });
  }

  pins.sort((a, b) => a.depth - b.depth);
  pins.forEach((pin) => {
    ctx.beginPath();
    ctx.moveTo(pin.base.sx, pin.base.sy);
    ctx.lineTo(pin.top.sx, pin.top.sy);
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = pin.isPeak ? 2.4 : 1.5;
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(pin.top.sx, pin.top.sy, pin.isPeak ? 6.5 : 4.2, 0, Math.PI * 2);
    ctx.fillStyle = pin.color;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 1.8;
    ctx.stroke();

    if (pin.isPeak) {
      ctx.font = 'bold 11px Inter, sans-serif';
      const tw = ctx.measureText(pin.label).width;
      ctx.fillStyle = 'rgba(15, 23, 42, 0.88)';
      ctx.fillRect(pin.top.sx - tw / 2 - 7, pin.top.sy - 28, tw + 14, 19);
      ctx.fillStyle = '#fef2f2';
      ctx.fillText(pin.label, pin.top.sx - tw / 2, pin.top.sy - 15);
    }
  });

  if (cam.hoverScreenX !== null && cam.hoverScreenY !== null) {
    let best = null;
    let bestDist = 36;
    for (const item of lastScreenCells) {
      const d = Math.hypot(item.sx - cam.hoverScreenX, item.sy - cam.hoverScreenY);
      if (d < bestDist) {
        bestDist = d;
        best = item;
      }
    }
    const hud = document.getElementById('terrain3dHoverHud');
    if (hud) {
      if (best) {
        const c = best.cell;
        const tag = c.isWater ? 'Water (Low)' : c.isFlat ? 'Flat (Low)' : c.riskClass;
        hud.innerHTML = `
          <div class="font-bold text-emerald-300">Cell R${c.row + 1}·C${c.col + 1} · ${escapeHtml(tag)}</div>
          <div class="text-[11px] text-slate-200 mt-0.5">Elev: <strong>${c.elev} m</strong> · Slope: <strong>${c.slope}°</strong> · LSI: <strong>${c.lsi}</strong> · Fs: <strong>${c.factorOfSafety ?? '--'}</strong></div>
        `;
      } else {
        hud.innerHTML = `<div class="text-[11px] text-slate-300">Drag to rotate 3D terrain · Scroll to zoom · Hover surface to inspect cell</div>`;
      }
    }
  }
}

export function init3DTerrainControls() {
  const canvas = document.getElementById('terrain3dCanvas');
  if (!canvas || bound) return;
  bound = true;

  canvas.addEventListener('mousedown', (e) => {
    cam.dragging = true;
    cam.lastX = e.clientX;
    cam.lastY = e.clientY;
  });
  window.addEventListener('mouseup', () => { cam.dragging = false; });
  window.addEventListener('mousemove', (e) => {
    const r = canvas.getBoundingClientRect();
    if (e.clientX >= r.left && e.clientX <= r.right && e.clientY >= r.top && e.clientY <= r.bottom) {
      cam.hoverScreenX = e.clientX - r.left;
      cam.hoverScreenY = e.clientY - r.top;
    } else {
      cam.hoverScreenX = null;
      cam.hoverScreenY = null;
    }
    if (!cam.dragging) {
      if (state.activeView === 'terrain-3d') render3DTerrain();
      return;
    }
    const dx = e.clientX - cam.lastX;
    const dy = e.clientY - cam.lastY;
    cam.lastX = e.clientX;
    cam.lastY = e.clientY;
    cam.yaw += dx * 0.008;
    cam.pitch = Math.max(0.18, Math.min(1.25, cam.pitch + dy * 0.007));
    render3DTerrain();
  });

  canvas.addEventListener('wheel', (e) => {
    e.preventDefault();
    cam.zoom = Math.max(0.55, Math.min(2.3, cam.zoom - e.deltaY * 0.001));
    render3DTerrain();
  }, { passive: false });

  canvas.addEventListener('touchstart', (e) => {
    if (e.touches.length === 1) {
      cam.dragging = true;
      cam.lastX = e.touches[0].clientX;
      cam.lastY = e.touches[0].clientY;
    }
  }, { passive: true });
  canvas.addEventListener('touchmove', (e) => {
    if (!cam.dragging || e.touches.length !== 1) return;
    const dx = e.touches[0].clientX - cam.lastX;
    const dy = e.touches[0].clientY - cam.lastY;
    cam.lastX = e.touches[0].clientX;
    cam.lastY = e.touches[0].clientY;
    cam.yaw += dx * 0.008;
    cam.pitch = Math.max(0.18, Math.min(1.25, cam.pitch + dy * 0.007));
    render3DTerrain();
  }, { passive: true });
  canvas.addEventListener('touchend', () => { cam.dragging = false; });
}

export function set3DExaggeration(val) {
  cam.exaggeration = Number(val) || 2.0;
  const lbl = document.getElementById('terrain3dExagLbl');
  if (lbl) lbl.textContent = `${cam.exaggeration.toFixed(1)}×`;
  render3DTerrain();
}

export function set3DColorMode(mode) {
  cam.colorMode = mode;
  document.querySelectorAll('.t3d-mode-btn').forEach((btn) => {
    const active = btn.getAttribute('data-t3d-mode') === mode;
    btn.className = active
      ? 't3d-mode-btn px-2.5 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white transition'
      : 't3d-mode-btn px-2.5 py-1.5 rounded-lg text-xs font-semibold bg-white/10 text-slate-200 hover:bg-white/20 transition';
  });
  render3DTerrain();
}

export function toggle3DAutoRotate() {
  cam.autoRotate = !cam.autoRotate;
  const btn = document.getElementById('terrain3dAutoBtn');
  if (btn) {
    btn.textContent = cam.autoRotate ? 'Pause Spin' : 'Auto-Spin';
    btn.className = cam.autoRotate
      ? 'px-3 py-1.5 rounded-lg text-xs font-bold bg-amber-500 text-slate-950 transition'
      : 'px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 text-slate-200 hover:bg-white/20 transition';
  }
  const tick = () => {
    if (!cam.autoRotate) return;
    cam.yaw += 0.008;
    if (state.activeView === 'terrain-3d') render3DTerrain();
    cam.rafId = requestAnimationFrame(tick);
  };
  if (cam.autoRotate) tick();
  else if (cam.rafId) cancelAnimationFrame(cam.rafId);
}

export function reset3DCamera() {
  cam.yaw = -0.68;
  cam.pitch = 0.56;
  cam.zoom = 0.94;
  cam.exaggeration = 2.0;
  const slider = document.getElementById('terrain3dExagSlider');
  if (slider) slider.value = '2.0';
  const lbl = document.getElementById('terrain3dExagLbl');
  if (lbl) lbl.textContent = '2.0×';
  render3DTerrain();
}

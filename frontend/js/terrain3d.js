/**
 * Interactive 3D Terrain & Landslide Susceptibility Surface Renderer (zero-dependency HTML5 Canvas).
 * Supports 360° orbit drag, scroll zoom, vertical exaggeration, color modes, 3D hotspot pins, and cell hover.
 */

import { RISK_COLORS, escapeHtml, state } from './state.js';

const cam = {
  yaw: -0.68,
  pitch: 0.56,
  zoom: 0.92,
  exaggeration: 2.0,
  colorMode: 'risk', // 'risk' | 'elevation' | 'slope'
  autoRotate: false,
  showGridLines: true,
  dragging: false,
  lastX: 0,
  lastY: 0,
  hoverScreenX: null,
  hoverScreenY: null,
  rafId: null,
};

let bound = false;
let lastScreenCells = [];

function hexToRgb(hex) {
  const clean = (hex || '#84cc16').replace('#', '');
  const n = parseInt(clean, 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
}

function shadeColor(rgb, factor) {
  const f = Math.max(0.38, Math.min(1.22, factor));
  return `rgb(${Math.min(255, Math.round(rgb[0] * f))}, ${Math.min(255, Math.round(rgb[1] * f))}, ${Math.min(255, Math.round(rgb[2] * f))})`;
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

function buildInterpolatedMesh(demGrid) {
  const n = Math.max(2, Math.round(Math.sqrt(demGrid.length)));
  const grid = Array.from({ length: n }, () => Array(n).fill(null));
  demGrid.forEach((c) => {
    if (c.row < n && c.col < n) grid[c.row][c.col] = c;
  });

  const sub = 25; // 25x25 high-res surface mesh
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
      row.push({ wx, wy, wz, elev, slope, nearest, elevNorm });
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

  // Sky / studio backdrop gradient
  const bg = ctx.createLinearGradient(0, 0, 0, h);
  bg.addColorStop(0, '#0b1715');
  bg.addColorStop(0.55, '#132622');
  bg.addColorStop(1, '#1a3530');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  const { pts, sub, minElev, elevSpan } = buildInterpolatedMesh(state.studyArea.demGrid);

  // Project all mesh vertices
  const proj = pts.map((row) =>
    row.map((v) => ({
      ...v,
      ...projectPoint(v.wx, v.wy, v.wz, w, h),
    }))
  );

  // Build quad faces with depth & sun hillshade
  const sun = { x: -0.55, y: 0.45, z: 0.70 };
  const quads = [];
  for (let i = 0; i < sub - 1; i++) {
    for (let j = 0; j < sub - 1; j++) {
      const p00 = proj[i][j];
      const p10 = proj[i + 1][j];
      const p11 = proj[i + 1][j + 1];
      const p01 = proj[i][j + 1];

      // Surface normal in world space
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
      const shade = 0.68 + 0.48 * Math.max(0, (nx * sun.x + ny * sun.y + nz * sun.z) / nLen);

      const cell = p00.nearest;
      const inside = cell.inside !== false;
      const baseRgb = inside ? getCellRgb(cell, minElev, elevSpan) : [51, 65, 85];
      const depth = (p00.depth + p10.depth + p11.depth + p01.depth) * 0.25;
      quads.push({
        p00,
        p10,
        p11,
        p01,
        depth,
        inside,
        cell,
        fill: shadeColor(baseRgb, inside ? shade : shade * 0.55),
      });
    }
  }

  quads.sort((a, b) => a.depth - b.depth);

  lastScreenCells = [];
  for (const q of quads) {
    ctx.beginPath();
    ctx.moveTo(q.p00.sx, q.p00.sy);
    ctx.lineTo(q.p01.sx, q.p01.sy);
    ctx.lineTo(q.p11.sx, q.p11.sy);
    ctx.lineTo(q.p10.sx, q.p10.sy);
    ctx.closePath();
    ctx.fillStyle = q.fill;
    ctx.fill();
    if (cam.showGridLines) {
      ctx.strokeStyle = q.inside ? 'rgba(15, 23, 42, 0.22)' : 'rgba(148, 163, 184, 0.12)';
      ctx.lineWidth = 0.6;
      ctx.stroke();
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

  // Update hovered cell inspector if cursor is over canvas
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
      ? 't3d-mode-btn px-3 py-1.5 rounded-lg text-xs font-bold bg-emerald-600 text-white transition'
      : 't3d-mode-btn px-3 py-1.5 rounded-lg text-xs font-semibold bg-white/10 text-slate-200 hover:bg-white/20 transition';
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
  cam.zoom = 0.92;
  cam.exaggeration = 2.0;
  const slider = document.getElementById('terrain3dExagSlider');
  if (slider) slider.value = '2.0';
  const lbl = document.getElementById('terrain3dExagLbl');
  if (lbl) lbl.textContent = '2.0×';
  render3DTerrain();
}

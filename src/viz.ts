/** Canvas visualization: drum, water, filter, elongated fiber particles. */

import type { Agitation, Fabric } from "./model";

export interface VisualFiber {
  x: number;
  y: number;
  vx: number;
  vy: number;
  angle: number;
  len: number;
  hue: number;
  phase: number;
  captured: boolean;
}

const MAX_FIBERS = 220;

export function createFiberField(
  width: number,
  height: number,
  count: number,
  rng: () => number
): VisualFiber[] {
  const fibers: VisualFiber[] = [];
  const n = Math.min(MAX_FIBERS, Math.max(8, Math.floor(count)));
  for (let i = 0; i < n; i++) {
    fibers.push({
      x: rng() * width,
      y: rng() * height,
      vx: (rng() - 0.5) * 0.35,
      vy: (rng() - 0.5) * 0.35,
      angle: rng() * Math.PI * 2,
      len: 4 + rng() * 5,
      hue: 200 + rng() * 60,
      phase: rng() * Math.PI * 2,
      captured: rng() < 0.3,
    });
  }
  return fibers;
}

export function updateFibers(
  fibers: VisualFiber[],
  dt: number,
  driftX: number,
  w: number,
  h: number
): void {
  for (const f of fibers) {
    f.angle += Math.sin(f.phase + performance.now() * 0.001) * 0.02;
    f.x += f.vx * dt * 0.06 + driftX;
    f.y += f.vy * dt * 0.06 + Math.sin(f.phase + performance.now() * 0.002) * 0.15;
    if (f.x < -10) f.x = w + 10;
    if (f.x > w + 10) f.x = -10;
    if (f.y < -10) f.y = h + 10;
    if (f.y > h + 10) f.y = -10;
  }
}

export function drawDrumScene(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  opts: {
    drumAngle: number;
    fabric: Fabric;
    fabricOpacity: number;
    agitation: Agitation;
    waterMurk: number;
    fibers: VisualFiber[];
    filterX: number;
    filterEfficiency: number;
    highlightFilter: boolean;
  }
): void {
  ctx.clearRect(0, 0, w, h);

  const cx = w * 0.38;
  const cy = h * 0.52;
  const R = Math.min(w, h) * 0.36;

  // Water background inside drum area
  const grd = ctx.createRadialGradient(cx, cy, R * 0.2, cx, cy, R * 1.05);
  grd.addColorStop(0, `rgba(60, 120, 180, ${0.25 + opts.waterMurk * 0.35})`);
  grd.addColorStop(1, `rgba(20, 45, 70, ${0.35 + opts.waterMurk * 0.25})`);
  ctx.fillStyle = grd;
  ctx.beginPath();
  ctx.arc(cx, cy, R * 1.02, 0, Math.PI * 2);
  ctx.fill();

  // Outer drum ring
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(opts.drumAngle);

  ctx.strokeStyle = "rgba(200, 210, 220, 0.85)";
  ctx.lineWidth = 10;
  ctx.beginPath();
  ctx.arc(0, 0, R, 0, Math.PI * 2);
  ctx.stroke();

  // Perforations
  ctx.strokeStyle = "rgba(150, 160, 175, 0.5)";
  ctx.lineWidth = 2;
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * Math.PI * 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * (R - 14), Math.sin(a) * (R - 14));
    ctx.lineTo(Math.cos(a) * (R - 4), Math.sin(a) * (R - 4));
    ctx.stroke();
  }

  // Fabric patch (simplified)
  const fabColor =
    opts.fabric === "polyester"
      ? "rgba(180, 60, 120,"
      : opts.fabric === "blend"
        ? "rgba(140, 100, 160,"
        : "rgba(200, 190, 170,";
  ctx.fillStyle = `${fabColor}${0.35 + opts.fabricOpacity * 0.45})`;
  ctx.beginPath();
  ctx.ellipse(-R * 0.15, 0, R * 0.42, R * 0.52, 0.2, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  ctx.lineWidth = 1;
  ctx.stroke();

  ctx.restore();

  // Water + fibers in world space (slight parallax)
  ctx.save();
  ctx.beginPath();
  ctx.arc(cx, cy, R * 0.96, 0, Math.PI * 2);
  ctx.clip();

  for (const f of opts.fibers) {
    const px = cx + (f.x - w / 2) * 0.95;
    const py = cy + (f.y - h / 2) * 0.95;
    ctx.save();
    ctx.translate(px, py);
    ctx.rotate(f.angle);
    const alpha = 0.35 + opts.waterMurk * 0.45;
    ctx.strokeStyle = `hsla(${f.hue}, 70%, 55%, ${alpha})`;
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-f.len, 0);
    ctx.lineTo(f.len, 0);
    ctx.stroke();
    ctx.restore();
  }
  ctx.restore();

  // Filter housing (right side)
  const fx = opts.filterX;
  const fy = cy - R * 0.85;
  const fw = w - fx - 16;
  const fh = R * 1.7;

  ctx.fillStyle = "rgba(30, 35, 45, 0.92)";
  ctx.strokeStyle = "rgba(120, 130, 150, 0.6)";
  ctx.lineWidth = 2;
  ctx.beginPath();
  const rr = 8;
  ctx.moveTo(fx + rr, fy);
  ctx.lineTo(fx + fw - rr, fy);
  ctx.quadraticCurveTo(fx + fw, fy, fx + fw, fy + rr);
  ctx.lineTo(fx + fw, fy + fh - rr);
  ctx.quadraticCurveTo(fx + fw, fy + fh, fx + fw - rr, fy + fh);
  ctx.lineTo(fx + rr, fy + fh);
  ctx.quadraticCurveTo(fx, fy + fh, fx, fy + fh - rr);
  ctx.lineTo(fx, fy + rr);
  ctx.quadraticCurveTo(fx, fy, fx + rr, fy);
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Mesh lines
  const cols = 10;
  const rows = 14;
  ctx.strokeStyle = opts.highlightFilter
    ? "rgba(100, 200, 255, 0.45)"
    : "rgba(90, 100, 120, 0.45)";
  ctx.lineWidth = 1;
  for (let c = 0; c <= cols; c++) {
    const x = fx + (c / cols) * fw;
    ctx.beginPath();
    ctx.moveTo(x, fy + 8);
    ctx.lineTo(x, fy + fh - 8);
    ctx.stroke();
  }
  for (let r = 0; r <= rows; r++) {
    const y = fy + (r / rows) * fh;
    ctx.beginPath();
    ctx.moveTo(fx + 8, y);
    ctx.lineTo(fx + fw - 8, y);
    ctx.stroke();
  }

  // Flow arrow
  ctx.fillStyle = "rgba(180, 200, 230, 0.35)";
  ctx.font = "11px JetBrains Mono, monospace";
  ctx.fillText("effluent →", fx + 8, fy - 6);

  // Efficiency badge
  ctx.fillStyle = "rgba(220, 230, 240, 0.9)";
  ctx.font = "600 12px DM Sans, sans-serif";
  ctx.fillText(`η = ${Math.round(opts.filterEfficiency * 100)}%`, fx + fw - 72, fy + fh + 18);
}

export function drawMicroscope(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  fibers: VisualFiber[],
  time: number
): void {
  ctx.clearRect(0, 0, w, h);
  ctx.fillStyle = "rgba(8, 12, 20, 0.95)";
  ctx.fillRect(0, 0, w, h);

  const cx = w / 2;
  const cy = h / 2;
  const scale = 2.2;

  for (let i = 0; i < Math.min(40, fibers.length); i++) {
    const f = fibers[i];
    const x = cx + (f.x - w / 2) * scale * 0.3;
    const y = cy + (f.y - h / 2) * scale * 0.3;
    ctx.save();
    ctx.translate(x, y);
    ctx.rotate(f.angle + time * 0.0003);
    ctx.strokeStyle = `hsla(${f.hue}, 65%, 62%, 0.85)`;
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(-f.len * 1.8, 0);
    ctx.lineTo(f.len * 1.8, 0);
    ctx.stroke();
    // fiber texture
    ctx.strokeStyle = `hsla(${f.hue + 20}, 40%, 70%, 0.35)`;
    ctx.beginPath();
    ctx.moveTo(-f.len, -1.5);
    ctx.lineTo(f.len, 1.5);
    ctx.stroke();
    ctx.restore();
  }

  ctx.strokeStyle = "rgba(255,255,255,0.15)";
  ctx.lineWidth = 1;
  ctx.beginPath();
  ctx.arc(cx, cy, Math.min(w, h) * 0.42, 0, Math.PI * 2);
  ctx.stroke();
  ctx.fillStyle = "rgba(200,210,220,0.7)";
  ctx.font = "10px JetBrains Mono, monospace";
  ctx.fillText("×400  simulated", 8, h - 8);
}

export function drawChart(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  series: { t: number; released: number; escaped: number }[],
  comparisonMode: boolean,
  theme: "dark" | "light"
): void {
  const pad = { l: 44, r: 12, t: 18, b: 28 };
  const gw = w - pad.l - pad.r;
  const gh = h - pad.t - pad.b;

  ctx.clearRect(0, 0, w, h);
  const bg = theme === "dark" ? "#141820" : "#f6f7f9";
  const fg = theme === "dark" ? "#c8d0dc" : "#2a3140";
  const grid = theme === "dark" ? "rgba(255,255,255,0.06)" : "rgba(0,0,0,0.06)";

  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);

  if (series.length < 2) {
    ctx.fillStyle = fg;
    ctx.font = "12px DM Sans, sans-serif";
    ctx.fillText("Run simulation to plot release curve.", pad.l, h / 2);
    return;
  }

  const tMax = series[series.length - 1].t;
  const yMax = Math.max(
    ...series.map((s) => Math.max(s.released, comparisonMode ? s.escaped : 0)),
    1
  );

  // Grid
  ctx.strokeStyle = grid;
  ctx.lineWidth = 1;
  for (let i = 0; i <= 4; i++) {
    const y = pad.t + (i / 4) * gh;
    ctx.beginPath();
    ctx.moveTo(pad.l, y);
    ctx.lineTo(pad.l + gw, y);
    ctx.stroke();
  }
  for (let i = 0; i <= 5; i++) {
    const x = pad.l + (i / 5) * gw;
    ctx.beginPath();
    ctx.moveTo(x, pad.t);
    ctx.lineTo(x, pad.t + gh);
    ctx.stroke();
  }

  const mapX = (t: number) => pad.l + (t / tMax) * gw;
  const mapY = (v: number) => pad.t + gh - (v / yMax) * gh;

  // Released (before filter) — total MP in water from fabric
  ctx.strokeStyle = theme === "dark" ? "#5eb8ff" : "#0b6bcb";
  ctx.lineWidth = 2;
  ctx.beginPath();
  series.forEach((pt, i) => {
    const x = mapX(pt.t);
    const y = mapY(pt.released);
    if (i === 0) ctx.moveTo(x, y);
    else ctx.lineTo(x, y);
  });
  ctx.stroke();

  if (comparisonMode) {
    ctx.strokeStyle = theme === "dark" ? "#ff8c6b" : "#c43e1c";
    ctx.setLineDash([5, 4]);
    ctx.beginPath();
    series.forEach((pt, i) => {
      const x = mapX(pt.t);
      const y = mapY(pt.escaped);
      if (i === 0) ctx.moveTo(x, y);
      else ctx.lineTo(x, y);
    });
    ctx.stroke();
    ctx.setLineDash([]);
  }

  // Axes labels
  ctx.fillStyle = fg;
  ctx.font = "10px JetBrains Mono, monospace";
  ctx.fillText("0", pad.l - 6, pad.t + gh + 14);
  ctx.fillText(tMax.toFixed(0) + " min", pad.l + gw - 28, pad.t + gh + 14);
  ctx.fillText("particles (model units)", pad.l, 12);

  ctx.save();
  ctx.translate(14, pad.t + gh / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.textAlign = "center";
  ctx.fillText("cumulative", 0, 0);
  ctx.restore();
}

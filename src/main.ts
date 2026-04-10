import "./styles.css";
import {
  averageResults,
  exportCsv,
  simulateWash,
  type Fabric,
  type Agitation,
  type SimResult,
  type TimePoint,
} from "./model";
import {
  createFiberField,
  drawChart,
  drawDrumScene,
  drawMicroscope,
  updateFibers,
  type VisualFiber,
} from "./viz";

const INITIAL_POOL = 10000;

function $(sel: string): HTMLElement {
  const el = document.querySelector(sel);
  if (!el) throw new Error(`Missing ${sel}`);
  return el as HTMLElement;
}

function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className?: string,
  text?: string
): HTMLElementTagNameMap[K] {
  const n = document.createElement(tag);
  if (className) n.className = className;
  if (text !== undefined) n.textContent = text;
  return n;
}

let theme: "dark" | "light" = "dark";
let comparisonMode = true;
let microscopeOn = true;
let lastResults: SimResult[] = [];
/** Cached when trials > 1 to avoid recomputing averages every frame */
let cachedAvgSeries: TimePoint[] | null = null;
let avgSeriesForChart: { t: number; released: number; escaped: number }[] = [];
let playbackIndex = 0;
let isPlaying = false;
let animRaf = 0;
let rngVisual = () => Math.random();

let mainFibers: VisualFiber[] = [];
let drumAngle = 0;
let canvasW = 640;
let canvasH = 380;

function getParams(seed?: number) {
  const washMinutes = parseFloat(
    ($("#wash-time") as HTMLInputElement).value
  );
  const fabric = ($("#fabric") as HTMLSelectElement).value as Fabric;
  const agitation = ($("#agitation") as HTMLSelectElement).value as Agitation;
  const filterEfficiencyPct = parseFloat(
    ($("#filter-eff") as HTMLInputElement).value
  );
  return {
    washMinutes,
    fabric,
    agitation,
    filterEfficiencyPct,
    initialReleasable: INITIAL_POOL,
    seed,
  };
}

function formatNum(n: number): string {
  return n.toLocaleString(undefined, { maximumFractionDigits: 1 });
}

function getSeriesPoint(idx: number): TimePoint | undefined {
  if (lastResults.length === 0) return undefined;
  if (lastResults.length === 1) return lastResults[0].series[idx];
  return cachedAvgSeries?.[idx];
}

function updateCountersFromSeries(idx: number) {
  const pt = getSeriesPoint(idx);

  if (!pt) {
    $("#val-released").textContent = "—";
    $("#val-captured").textContent = "—";
    $("#val-escaped").textContent = "—";
    $("#val-rate").textContent = "—";
    $("#val-remaining").textContent = "—";
    return;
  }

  $("#val-released").textContent = formatNum(pt.cumulativeReleased);
  $("#val-captured").textContent = formatNum(pt.cumulativeCaptured);
  $("#val-escaped").textContent = formatNum(pt.cumulativeEscaped);
  $("#val-rate").textContent = formatNum(pt.releaseRatePerMin) + "/min";
  const rem =
    INITIAL_POOL - pt.cumulativeReleased > 0
      ? INITIAL_POOL - pt.cumulativeReleased
      : 0;
  $("#val-remaining").textContent = formatNum(rem);
}

function buildChartSeries(): void {
  if (lastResults.length === 0) {
    avgSeriesForChart = [];
    return;
  }
  if (lastResults.length === 1) {
    const s = lastResults[0].series;
    avgSeriesForChart = s.map((p) => ({
      t: p.tMin,
      released: p.cumulativeReleased,
      escaped: p.cumulativeEscaped,
    }));
    return;
  }
  const avg = averageResults(lastResults);
  avgSeriesForChart = avg.avgSeries.map((p) => ({
    t: p.tMin,
    released: p.cumulativeReleased,
    escaped: p.cumulativeEscaped,
  }));
}

function runSimulation(): void {
  const trials = parseInt(($("#trial-count") as HTMLInputElement).value, 10);
  const results: SimResult[] = [];
  for (let t = 0; t < trials; t++) {
    const seed = Math.floor(Math.random() * 0xffffffff);
    results.push(simulateWash({ ...getParams(), seed }));
  }
  lastResults = results;
  cachedAvgSeries =
    lastResults.length > 1 ? averageResults(lastResults).avgSeries : null;
  buildChartSeries();
  playbackIndex = 0;
  updateTable();
  updateHypothesisCompare();
  refreshChart();

  const s = lastResults[0].series;
  const murk = s.length ? s[s.length - 1].cumulativeReleased / INITIAL_POOL : 0;
  mainFibers = createFiberField(canvasW, canvasH, murk * 180, rngVisual);

  if (trials === 1) {
    $("#model-readout").textContent = `k_eff = ${lastResults[0].kEffectivePerMin.toFixed(4)} min⁻¹ · trial noise ×${lastResults[0].trialNoiseMultiplier.toFixed(3)}`;
  } else {
    const kavg =
      lastResults.reduce((a, r) => a + r.kEffectivePerMin, 0) / lastResults.length;
    $("#model-readout").textContent = `n = ${trials} trials · mean k_eff = ${kavg.toFixed(4)} min⁻¹`;
  }
}

function updateTable(): void {
  const tbody = $("#data-tbody");
  tbody.innerHTML = "";
  lastResults.forEach((r, i) => {
    const tr = el("tr");
    tr.append(
      el("td", "", String(i + 1)),
      el("td", "", formatNum(r.totalReleased)),
      el("td", "", formatNum(r.totalCaptured)),
      el("td", "", formatNum(r.totalEscaped)),
      el("td", "", r.kEffectivePerMin.toFixed(5))
    );
    tbody.appendChild(tr);
  });
  if (lastResults.length > 1) {
    const a = averageResults(lastResults);
    const tr = el("tr", "row-mean");
    tr.append(
      el("td", "", "mean"),
      el("td", "", formatNum(a.avgReleased)),
      el("td", "", formatNum(a.avgCaptured)),
      el("td", "", formatNum(a.avgEscaped)),
      el("td", "", "—")
    );
    tbody.appendChild(tr);
  }
}

function updateHypothesisCompare(): void {
  const hypReleased = parseFloat(
    ($("#hyp-released") as HTMLInputElement).value
  );
  const hypEscaped = parseFloat(($("#hyp-escaped") as HTMLInputElement).value);
  const box = $("#hypothesis-out");
  if (lastResults.length === 0) {
    box.textContent = "Run the simulation to compare.";
    return;
  }
  if (!Number.isFinite(hypReleased)) {
    box.textContent = "Enter expected release (number), then run.";
    return;
  }
  const a = averageResults(lastResults);
  const dr = a.avgReleased - hypReleased;
  const de = Number.isFinite(hypEscaped) ? a.avgEscaped - hypEscaped : NaN;
  const line2 = Number.isFinite(de)
    ? `<p><strong>Mean escaped (post-filter):</strong> ${formatNum(a.avgEscaped)} (Δ vs hypothesis: ${de >= 0 ? "+" : ""}${formatNum(de)})</p>`
    : `<p><strong>Mean escaped (post-filter):</strong> ${formatNum(a.avgEscaped)} <span class="hint">(add a prediction above to compare)</span></p>`;
  box.innerHTML = `
    <p><strong>Mean model release:</strong> ${formatNum(a.avgReleased)} (Δ vs hypothesis: ${dr >= 0 ? "+" : ""}${formatNum(dr)})</p>
    ${line2}
    <p class="hint">Exponential decay: M(t)=M₀e⁻ᵏᵗ → release Q(t)=M₀(1−e⁻ᵏᵗ). Higher k (polyester, high agitation) sheds faster.</p>
  `;
}

function refreshChart(): void {
  const c = $("#chart-canvas") as HTMLCanvasElement;
  const ctx = c.getContext("2d")!;
  const dpr = window.devicePixelRatio || 1;
  const rect = c.getBoundingClientRect();
  c.width = rect.width * dpr;
  c.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  drawChart(ctx, rect.width, rect.height, avgSeriesForChart, comparisonMode, theme);
}

function exportCsvClick(): void {
  if (lastResults.length === 0) {
    alert("Run a simulation first.");
    return;
  }
  const rows: (string | number)[][] = [];
  const header = [
    "t_min",
    "cumulative_released",
    "cumulative_captured",
    "cumulative_escaped",
    "release_rate_per_min",
  ];
  if (lastResults.length === 1) {
    for (const p of lastResults[0].series) {
      rows.push([
        p.tMin,
        p.cumulativeReleased,
        p.cumulativeCaptured,
        p.cumulativeEscaped,
        p.releaseRatePerMin,
      ]);
    }
  } else {
    const avg = averageResults(lastResults).avgSeries;
    for (const p of avg) {
      rows.push([
        p.tMin,
        p.cumulativeReleased,
        p.cumulativeCaptured,
        p.cumulativeEscaped,
        p.releaseRatePerMin,
      ]);
    }
  }
  let csv = exportCsv(header, rows);
  csv +=
    "\n\nsummary,total_released,total_captured,total_escaped,k_eff_min\n";
  lastResults.forEach((r, i) => {
    csv += `trial_${i + 1},${r.totalReleased},${r.totalCaptured},${r.totalEscaped},${r.kEffectivePerMin}\n`;
  });
  const blob = new Blob([csv], { type: "text/csv;charset=utf-8" });
  const a = document.createElement("a");
  a.href = URL.createObjectURL(blob);
  a.download = `microplastic_sim_${new Date().toISOString().slice(0, 19).replace(/:/g, "-")}.csv`;
  a.click();
  URL.revokeObjectURL(a.href);
}

function paintFrame(): void {
  const canvas = $("#main-canvas") as HTMLCanvasElement;
  const ctx = canvas.getContext("2d")!;
  const dpr = window.devicePixelRatio || 1;
  const rect = canvas.getBoundingClientRect();
  canvasW = rect.width;
  canvasH = rect.height;
  canvas.width = rect.width * dpr;
  canvas.height = rect.height * dpr;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);

  const p = getParams();
  const agitation = p.agitation;
  const fabric = p.fabric;
  const seriesLen =
    lastResults.length === 0
      ? 0
      : lastResults.length === 1
        ? lastResults[0].series.length
        : cachedAvgSeries?.length ?? 0;
  const idx = Math.min(
    playbackIndex,
    Math.max(0, seriesLen - 1)
  );
  const pt = getSeriesPoint(idx);
  const released = pt?.cumulativeReleased ?? 0;
  const waterMurk = Math.min(1, released / INITIAL_POOL * 1.2);
  const fabricOpacity = Math.max(0.15, 1 - released / INITIAL_POOL);

  const spin =
    agitation === "low" ? 0.012 : agitation === "medium" ? 0.022 : 0.036;
  drumAngle += isPlaying ? spin : spin * 0.25;

  const filterX = canvasW * 0.72;
  updateFibers(mainFibers, 16, isPlaying ? 0.25 : 0.08, canvasW, canvasH);

  drawDrumScene(ctx, canvasW, canvasH, {
    drumAngle,
    fabric,
    fabricOpacity,
    agitation,
    waterMurk,
    fibers: mainFibers,
    filterX,
    filterEfficiency: parseFloat(($("#filter-eff") as HTMLInputElement).value) / 100,
    highlightFilter: true,
  });

  if (microscopeOn) {
    const mc = $("#micro-canvas") as HTMLCanvasElement;
    const mctx = mc.getContext("2d")!;
    const mr = mc.getBoundingClientRect();
    mc.width = mr.width * dpr;
    mc.height = mr.height * dpr;
    mctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    drawMicroscope(mctx, mr.width, mr.height, mainFibers, performance.now());
  }

  animRaf = requestAnimationFrame(paintFrame);
}

function startPlayback(): void {
  if (lastResults.length === 0) runSimulation();
  if (lastResults.length === 0) return;
  const seriesLen =
    lastResults.length === 1
      ? lastResults[0].series.length
      : cachedAvgSeries?.length ?? averageResults(lastResults).avgSeries.length;
  isPlaying = true;
  const start = performance.now();
  const durationMs = Math.min(12000, Math.max(2500, seriesLen * 8));

  function tick() {
    if (!isPlaying) return;
    const elapsed = performance.now() - start;
    const u = Math.min(1, elapsed / durationMs);
    playbackIndex = Math.floor(u * (seriesLen - 1));
    updateCountersFromSeries(playbackIndex);
    if (u < 1) requestAnimationFrame(tick);
    else {
      isPlaying = false;
      playbackIndex = seriesLen - 1;
      updateCountersFromSeries(playbackIndex);
    }
  }
  requestAnimationFrame(tick);
}

function mount(): void {
  const app = $("#app");
  app.innerHTML = `
  <div class="layout" data-theme="${theme}">
    <header class="topbar">
      <div class="brand">
        <span class="logo">◈</span>
        <div>
          <h1>Microplastic wash dynamics</h1>
          <p class="subtitle">Model-based simulator · exponential release · filter partition</p>
        </div>
      </div>
      <div class="top-actions">
        <button type="button" class="btn ghost" id="btn-theme" title="Toggle light/dark theme">Theme</button>
        <button type="button" class="btn" id="btn-run" title="Compute new trial(s) from the mathematical model">Run</button>
        <button type="button" class="btn secondary" id="btn-play" title="Animate timeline from model series">Play</button>
      </div>
    </header>

    <main class="grid">
      <section class="panel viz-panel" aria-label="Visualization">
        <div class="panel-head">
          <h2>Wash chamber & filter</h2>
          <span class="tooltip-wrap" data-tip="Drum rotation reflects agitation level. Fiber graphics are illustrative; all counts come from the exponential decay model.">ⓘ</span>
        </div>
        <canvas id="main-canvas" width="640" height="380" aria-label="Main simulation canvas"></canvas>
        <p class="model-note" id="model-readout">k_eff = —</p>
      </section>

      <aside class="panel controls">
        <h2>Parameters</h2>
        <label class="field">
          <span>Wash time (min) <span class="tip" data-tip="Total simulation duration T in Q(t)=M₀(1−e⁻ᵏᵗ).">ⓘ</span></span>
          <input type="range" id="wash-time" min="5" max="60" step="1" value="35" />
          <output id="wash-time-out">35</output>
        </label>
        <label class="field">
          <span>Fabric <span class="tip" data-tip="Polyester: high synthetic microfiber release. Blend: intermediate. Cotton: mostly natural fibers; low residual MP in this model.">ⓘ</span></span>
          <select id="fabric">
            <option value="polyester" selected>Polyester (synthetic)</option>
            <option value="blend">Polyester–cotton blend</option>
            <option value="cotton">Cotton (natural)</option>
          </select>
        </label>
        <label class="field">
          <span>Agitation <span class="tip" data-tip="Scales mechanical stress on yarns; increases effective k.">ⓘ</span></span>
          <select id="agitation">
            <option value="low">Low</option>
            <option value="medium" selected>Medium</option>
            <option value="high">High</option>
          </select>
        </label>
        <label class="field">
          <span>Filter efficiency η (%) <span class="tip" data-tip="Fraction of released particles retained by filter: captured = η·ΔQ, escaped = (1−η)·ΔQ.">ⓘ</span></span>
          <input type="range" id="filter-eff" min="0" max="100" step="1" value="62" />
          <output id="filter-eff-out">62</output>
        </label>
        <label class="field">
          <span>Trials (for mean) <span class="tip" data-tip="Each trial draws a small random multiplier on k (log-normal) to mimic real-world variability.">ⓘ</span></span>
          <input type="range" id="trial-count" min="1" max="12" step="1" value="1" />
          <output id="trial-count-out">1</output>
        </label>

        <div class="toggle-row">
          <label class="chk"><input type="checkbox" id="chk-compare" checked /> Comparison: release vs escaped</label>
          <label class="chk"><input type="checkbox" id="chk-micro" checked /> Microscope view</label>
        </div>

        <div class="btn-row">
          <button type="button" class="btn small" id="btn-csv">Export CSV</button>
        </div>
      </aside>

      <section class="panel metrics">
        <h2>Live counters (model)</h2>
        <div class="stats">
          <div class="stat"><span class="label">Total released</span><strong id="val-released">—</strong></div>
          <div class="stat"><span class="label">Captured</span><strong id="val-captured">—</strong></div>
          <div class="stat"><span class="label">Escaped</span><strong id="val-escaped">—</strong></div>
          <div class="stat"><span class="label">Release rate</span><strong id="val-rate">—</strong></div>
          <div class="stat wide"><span class="label">Releasable remaining in fabric</span><strong id="val-remaining">—</strong></div>
        </div>
      </section>

      <section class="panel chart-panel">
        <div class="panel-head">
          <h2>Release dynamics</h2>
        </div>
        <canvas id="chart-canvas" height="200"></canvas>
        <p class="legend">
          <span class="lg blue">Cumulative release (into water)</span>
          <span class="lg orange">Cumulative escaped (after filter)</span>
        </p>
      </section>

      <section class="panel micro-panel" id="micro-panel">
        <div class="panel-head">
          <h2>Microscope</h2>
          <span class="tooltip-wrap" data-tip="Magnified elongated fibers for illustration; counts remain from the integrated model.">ⓘ</span>
        </div>
        <canvas id="micro-canvas" width="280" height="180"></canvas>
      </section>

      <section class="panel table-panel">
        <h2>Run log</h2>
        <div class="table-wrap">
          <table class="data-table">
            <thead>
              <tr><th>Trial</th><th>Released</th><th>Captured</th><th>Escaped</th><th>k_eff (min⁻¹)</th></tr>
            </thead>
            <tbody id="data-tbody"></tbody>
          </table>
        </div>
      </section>

      <section class="panel hyp-panel">
        <h2>Hypothesis vs results</h2>
        <p class="hint">Predict total release and escaped particles (same units as model pool = ${INITIAL_POOL} max releasable).</p>
        <div class="hyp-grid">
          <label>Expected release <input type="number" id="hyp-released" placeholder="e.g. 4200" step="10" /></label>
          <label>Expected escaped <input type="number" id="hyp-escaped" placeholder="e.g. 1200" step="10" /></label>
        </div>
        <div class="hyp-out" id="hypothesis-out">Run the simulation to compare.</div>
      </section>
    </main>

    <footer class="footer">
      <p>Model: exponential decay of releasable mass M(t)=M₀e⁻ᵏᵗ; ΔQ=(1−η)η partition per step. Visualization does not drive particle totals.</p>
    </footer>
  </div>
  `;

  ($("#wash-time") as HTMLInputElement).addEventListener("input", (e) => {
    ($("#wash-time-out") as HTMLOutputElement).textContent = (
      e.target as HTMLInputElement
    ).value;
  });
  ($("#filter-eff") as HTMLInputElement).addEventListener("input", (e) => {
    ($("#filter-eff-out") as HTMLOutputElement).textContent = (
      e.target as HTMLInputElement
    ).value;
  });
  ($("#trial-count") as HTMLInputElement).addEventListener("input", (e) => {
    ($("#trial-count-out") as HTMLOutputElement).textContent = (
      e.target as HTMLInputElement
    ).value;
  });

  $("#btn-theme").addEventListener("click", () => {
    theme = theme === "dark" ? "light" : "dark";
    $(".layout").setAttribute("data-theme", theme);
    refreshChart();
  });
  $("#btn-run").addEventListener("click", () => {
    isPlaying = false;
    runSimulation();
    const n =
      lastResults.length === 1
        ? lastResults[0].series.length
        : cachedAvgSeries?.length ?? 0;
    playbackIndex = n > 0 ? n - 1 : 0;
    updateCountersFromSeries(playbackIndex);
  });
  $("#btn-play").addEventListener("click", () => startPlayback());
  $("#btn-csv").addEventListener("click", exportCsvClick);

  $("#chk-compare").addEventListener("change", (e) => {
    comparisonMode = (e.target as HTMLInputElement).checked;
    refreshChart();
  });
  $("#chk-micro").addEventListener("change", (e) => {
    microscopeOn = (e.target as HTMLInputElement).checked;
    $("#micro-panel").style.display = microscopeOn ? "" : "none";
  });

  window.addEventListener("resize", () => refreshChart());

  runSimulation();
  playbackIndex =
    lastResults[0]?.series.length > 0 ? lastResults[0].series.length - 1 : 0;
  updateCountersFromSeries(playbackIndex);
  refreshChart();
  cancelAnimationFrame(animRaf);
  paintFrame();
}

mount();

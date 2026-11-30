// Pure chart helpers for /correlated/. Used at build time (first render, no-JS fallback)
// and in the browser (re-render on selection, mode and resize). Plain SVG strings, no library.
import type { Series } from './correlated';

export type Mode = 'index' | 'original';

// Line styles: greyscale shade (from global.css variables) x dash pattern. 12 combinations, max 10 lines.
const SHADES = ['s-ink', 's-muted', 's-faint'];
const DASHES = ['', '6 4', '2 3', '9 3 2 3'];
export function lineStyle(i: number) {
  return { cls: SHADES[i % 3], dash: DASHES[Math.floor(i / 3) % 4] };
}

const DAY = 86_400_000;
const ms = (d: string) => Date.parse(`${d}T00:00:00Z`);
const MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, 'half-yearly': 6, annual: 12 };

function addMonths(d: string, n: number): number {
  const t = new Date(ms(d));
  t.setUTCMonth(t.getUTCMonth() + n);
  return t.getTime();
}
/** Plot position: the midpoint of the period (a quarter starting 1 Jan sits at mid-February). */
export function midpoint(d: string, frequency: string): number {
  return (ms(d) + addMonths(d, MONTHS[frequency] ?? 1)) / 2;
}
export function periodEnd(d: string, frequency: string): number {
  return addMonths(d, MONTHS[frequency] ?? 1);
}

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
export function periodLabel(d: string, frequency: string): string {
  const y = d.slice(0, 4), m = Number(d.slice(5, 7));
  if (frequency === 'quarterly') return `${y} Q${Math.floor((m - 1) / 3) + 1}`;
  if (frequency === 'half-yearly') return `${y} H${m <= 6 ? 1 : 2}`;
  if (frequency === 'annual') return y;
  return `${MON[m - 1]} ${y}`;
}

export function seriesLabel(s: Series, mode: Mode): string {
  return mode === 'index' && s.baseYear !== 2019 ? `${s.label} (${s.baseYear}=100)` : s.label;
}

export function values(s: Series, mode: Mode) {
  let base = 1;
  if (mode === 'index') {
    const b = s.points.filter((p) => p.d.startsWith(String(s.baseYear)));
    base = b.reduce((a, p) => a + p.v, 0) / b.length / 100;
  }
  return s.points.map((p) => ({ d: p.d, t: midpoint(p.d, s.frequency), v: p.v / base }));
}

/** Original values only make sense when every selected series has the same unit and currency. */
export function sameUnits(sel: Series[]): boolean {
  return sel.length > 0 && sel.every((s) => s.unit === sel[0].unit && s.currency === sel[0].currency);
}

/** Which mode is actually drawn, and which selected series are left out of it. */
export function resolve(sel: Series[], wanted: Mode) {
  const canOriginal = sameUnits(sel);
  let mode: Mode = wanted === 'original' && canOriginal ? 'original' : 'index';
  if (sel.length && sel.every((s) => s.rate) && canOriginal) mode = 'original';
  const drawn = mode === 'index' ? sel.filter((s) => !s.rate) : sel;
  const skipped = sel.filter((s) => !drawn.includes(s));
  return { mode, canOriginal, drawn, skipped };
}

export function formatValue(v: number, mode: Mode, unit: string): string {
  if (mode === 'index') return v.toLocaleString('en-GB', { minimumFractionDigits: 1, maximumFractionDigits: 1 });
  return `${v.toLocaleString('en-GB', { maximumFractionDigits: 1 })} ${unit}`;
}

const esc = (s: string) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' })[c]!);

function niceTicks(lo: number, hi: number, n = 5): number[] {
  if (lo === hi) { lo -= 1; hi += 1; }
  const raw = (hi - lo) / n, mag = 10 ** Math.floor(Math.log10(raw));
  const step = [1, 2, 2.5, 5, 10].map((m) => m * mag).find((s) => s >= raw)!;
  const out: number[] = [];
  // floor/ceil so the first and last tick enclose every value
  const end = Math.ceil(hi / step) * step + step * 1e-9;
  for (let v = Math.floor(lo / step) * step; v <= end; v += step) out.push(Number(v.toFixed(10)));
  return out;
}

export interface HoverPoint { id: string; x: number; y: number; text: string }

/** Returns the SVG inner markup, the points the hover script can snap to, and an accessible summary. */
export function renderChart(sel: Series[], wanted: Mode, W: number, H: number, charW = 7.5) {
  const { mode, drawn } = resolve(sel, wanted);
  const label = (s: Series) => seriesLabel(s, mode);
  const lines = drawn.map((s) => ({ s, pts: values(s, mode), style: lineStyle(sel.indexOf(s)) }));

  const x0 = ms('2018-01-01');
  const x1 = Math.max(x0 + 365 * DAY, ...drawn.map((s) => periodEnd(s.points[s.points.length - 1].d, s.frequency)));
  const all = lines.flatMap((l) => l.pts.map((p) => p.v));
  const lo = all.length ? Math.min(...all) : 0, hi = all.length ? Math.max(...all) : 100;
  const pad = (hi - lo) * 0.05 || 1;
  const ticks = niceTicks(Math.min(lo - pad, mode === 'index' ? 100 : lo), Math.max(hi + pad, mode === 'index' ? 100 : hi));
  const y0 = ticks[0], y1 = ticks[ticks.length - 1];
  const fmtTick = (v: number) => v.toLocaleString('en-GB', { maximumFractionDigits: 2 });

  const left = 10 + Math.max(...ticks.map((t) => fmtTick(t).length)) * charW;
  const right = lines.length ? Math.min(170, Math.max(64, W * 0.3)) : 12;
  const top = 34, bottom = 28;
  const pw = Math.max(10, W - left - right), ph = Math.max(10, H - top - bottom);
  const X = (t: number) => left + ((t - x0) / (x1 - x0)) * pw;
  const Y = (v: number) => top + (1 - (v - y0) / (y1 - y0)) * ph;
  const f = (n: number) => n.toFixed(1);

  const out: string[] = [];
  // COVID restrictions band, 2020-01 to 2021-12
  const bx0 = X(ms('2020-01-01')), bx1 = X(ms('2022-01-01'));
  out.push(`<rect class="band" x="${f(bx0)}" y="${top}" width="${f(bx1 - bx0)}" height="${f(ph)}"/>`);
  out.push(`<text class="band-label" x="${f(bx0 + 4)}" y="${top + 16}">COVID restrictions</text>`);
  // y grid and ticks
  for (const t of ticks) {
    const cls = mode === 'index' && t === 100 ? 'grid base' : 'grid';
    out.push(`<line class="${cls}" x1="${f(left)}" x2="${f(left + pw)}" y1="${f(Y(t))}" y2="${f(Y(t))}"/>`);
    out.push(`<text class="tick" x="${f(left - 6)}" y="${f(Y(t) + 4)}" text-anchor="end">${fmtTick(t)}</text>`);
  }
  // x ticks: every year (every other year when narrow)
  const y0yr = 2018, y1yr = new Date(x1).getUTCFullYear();
  const every = pw / (y1yr - y0yr + 1) < 4.5 * charW ? 2 : 1;
  for (let y = y0yr; y <= y1yr; y++) {
    const x = X(ms(`${y}-01-01`));
    if (x > left + pw + 0.5) break;
    out.push(`<line class="axis" x1="${f(x)}" x2="${f(x)}" y1="${f(top + ph)}" y2="${f(top + ph + 4)}"/>`);
    if ((y - y0yr) % every === 0) out.push(`<text class="tick" x="${f(x + 3)}" y="${f(top + ph + 18)}">${y}</text>`);
  }
  out.push(`<line class="axis" x1="${f(left)}" x2="${f(left + pw)}" y1="${f(top + ph)}" y2="${f(top + ph)}"/>`);
  // axis title
  const unitTitle = mode === 'index' ? 'Index, 2019 average = 100' : (drawn[0] ? [drawn[0].unit].join('') : '');
  out.push(`<text class="tick" x="0" y="14">${esc(unitTitle)}</text>`);

  // lines
  const hover: HoverPoint[] = [];
  const ends: { id: string; y: number; text: string }[] = [];
  for (const { s, pts, style } of lines) {
    const d = pts.map((p, i) => `${i ? 'L' : 'M'}${f(X(p.t))},${f(Y(p.v))}`).join('');
    out.push(`<path class="line ${style.cls}" data-id="${s.id}" d="${d}"${style.dash ? ` stroke-dasharray="${style.dash}"` : ''}/>`);
    for (const p of pts) {
      hover.push({ id: s.id, x: X(p.t), y: Y(p.v), text: `${label(s)}\n${periodLabel(p.d, s.frequency)}\n${formatValue(p.v, mode, s.unit)}${mode === 'index' ? ` (${s.baseYear} = 100)` : ''}` });
    }
    const last = pts[pts.length - 1];
    ends.push({ id: s.id, y: Y(last.v), text: label(s) });
  }
  // direct labels at the line ends, pushed apart so they do not overlap
  ends.sort((a, b) => a.y - b.y);
  const gap = 16;
  for (let i = 1; i < ends.length; i++) ends[i].y = Math.max(ends[i].y, ends[i - 1].y + gap);
  const maxY = top + ph;
  if (ends.length && ends[ends.length - 1].y > maxY) {
    ends[ends.length - 1].y = maxY;
    for (let i = ends.length - 2; i >= 0; i--) ends[i].y = Math.min(ends[i].y, ends[i + 1].y - gap);
  }
  const fit = Math.max(4, Math.floor((right - 8) / charW));
  for (const e of ends) {
    const t = e.text.length > fit ? `${e.text.slice(0, fit - 1)}…` : e.text;
    out.push(`<text class="end-label" data-id="${e.id}" x="${f(left + pw + 6)}" y="${f(e.y + 4)}"><title>${esc(e.text)}</title>${esc(t)}</text>`);
  }
  out.push(`<circle class="dot" r="3.5" cx="0" cy="0" visibility="hidden"/>`);

  const latest = drawn.reduce<Series | null>((a, s) =>
    !a || periodEnd(s.points[s.points.length - 1].d, s.frequency) > periodEnd(a.points[a.points.length - 1].d, a.frequency) ? s : a, null);
  const span = latest ? `2018 to ${periodLabel(latest.points[latest.points.length - 1].d, latest.frequency)}` : '';
  const aria = drawn.length
    ? `Line chart, ${mode === 'index' ? 'index, 2019 average = 100' : unitTitle}, ${span}: ${drawn.map(label).join('; ')}.`
    : 'Line chart with no series selected.';
  return { svg: out.join(''), hover, aria, mode };
}

/** Visually hidden table with the same numbers as the chart. */
export function renderTable(sel: Series[], wanted: Mode): string {
  const { mode, drawn } = resolve(sel, wanted);
  if (!drawn.length) return '<caption>No series selected</caption>';
  const cols = drawn.map((s) => ({ s, m: new Map(values(s, mode).map((p) => [p.d, p.v])) }));
  const dates = [...new Set(drawn.flatMap((s) => s.points.map((p) => p.d)))].sort();
  const head = `<tr><th scope="col">Period start</th>${cols.map(({ s }) => `<th scope="col">${esc(seriesLabel(s, mode))}${mode === 'original' ? `, ${esc(s.unit)}` : ''}</th>`).join('')}</tr>`;
  const body = dates.map((d) => `<tr><th scope="row">${d}</th>${cols.map(({ m }) => `<td>${m.has(d) ? formatValue(m.get(d)!, 'index', '') : ''}</td>`).join('')}</tr>`).join('');
  const cap = mode === 'index' ? 'Index, 2019 average = 100 unless the column says otherwise' : 'Original values';
  return `<caption>${cap}</caption><thead>${head}</thead><tbody>${body}</tbody>`;
}

export function swatch(i: number): string {
  const { cls, dash } = lineStyle(i);
  return `<line class="${cls}" x1="0" x2="24" y1="5" y2="5"${dash ? ` stroke-dasharray="${dash}"` : ''}/>`;
}

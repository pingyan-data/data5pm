// Builds the data for /correlated/ from the snapshot in src/data/correlated/ at build time.
// No network access: the CSVs are bundled with import.meta.glob.
import snapshot from '../data/correlated/snapshot.json';
import sources from '../data/correlated/sources.json';

const files = import.meta.glob('../data/correlated/*.csv', { query: '?raw', import: 'default', eager: true }) as Record<string, string>;

/** Minimal CSV parser: comma-separated, double-quoted fields with "" escapes. */
function parseCsv(text: string): Record<string, string>[] {
  const rows: string[][] = [];
  let row: string[] = [], field = '', quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i];
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') { field += '"'; i++; }
      else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"') quoted = true;
    else if (c === ',') { row.push(field); field = ''; }
    else if (c === '\n' || c === '\r') {
      if (c === '\r' && text[i + 1] === '\n') i++;
      row.push(field); field = '';
      if (row.some((f) => f !== '')) rows.push(row);
      row = [];
    } else field += c;
  }
  if (field !== '' || row.length) { row.push(field); rows.push(row); }
  const [head, ...body] = rows;
  return body.map((r) => Object.fromEntries(head.map((h, i) => [h, r[i] ?? ''])));
}

export interface Point { d: string; v: number }   // d = first day of the period, YYYY-MM-DD
export interface Series {
  id: string;
  sourceId: string;
  group: 'Sweden' | 'Global';
  label: string;          // short label for the chart and the list
  title: string;          // title from clean/series.csv
  unit: string;
  currency: string;
  frequency: string;      // monthly | quarterly | annual | half-yearly
  rate: boolean;          // a percentage rate: never indexed
  notes: string;
  baseYear: number;       // year whose average = 100 (2019, or the first full year after it)
  points: Point[];
}

// Short labels for the chart. Everything else comes from the data files.
const SHORT: Record<string, string> = {
  cp02: 'Alcohol and tobacco',
  cp03: 'Clothing and footwear',
  cp08: 'Information and communication',
  cp09: 'Recreation and culture',
  cp11: 'Restaurants and hotels',
  s14: 'Household consumption, total',
};
const OTHER: Record<string, string> = {
  svenskaspel_lotteries: 'Lotteries (Svenska Spel)',
  cinema_visits: 'Cinema visits',
  cinema_box_office: 'Cinema box office',
};
// SCB's "current prices" is spending in kronor; "fixed prices" is the same spending with inflation removed (volume).
function shortLabel(id: string, title: string): string {
  const m = id.match(/^se_hcons_(\w+?)_(current|fixed)$/);
  if (m && SHORT[m[1]]) return `${SHORT[m[1]]}, ${m[2] === 'fixed' ? 'volume, inflation removed' : 'spending, SEK'}`;
  return OTHER[id] ?? title;
}

// Series kept in the snapshot but not shown on the page.
const HIDDEN = new Set(['se_kpif']);

const MONTHS: Record<string, number> = { monthly: 1, quarterly: 3, 'half-yearly': 6, annual: 12 };

function baseYear(points: Point[], frequency: string): number {
  const per = 12 / (MONTHS[frequency] ?? 12);
  for (let y = 2019; y <= 2100; y++) {
    if (points.filter((p) => p.d.startsWith(String(y))).length === per) return y;
  }
  return 2019;
}

export function loadCorrelated() {
  const csv = (name: string) => {
    const key = Object.keys(files).find((k) => k.endsWith(`/${name}.csv`));
    if (!key) throw new Error(`correlated: missing ${name}.csv`);
    return parseCsv(files[key]);
  };
  const meta = csv('series').filter((m) => !HIDDEN.has(m.series_id));
  const srcById = new Map(sources.map((s) => [s.id, s]));

  const series: Series[] = meta.map((m) => {
    const rows = csv(m.source_id).filter((r) => r.series_id === m.series_id);
    const points = rows
      .map((r) => ({ d: r.date, v: Number(r.value) }))
      .filter((p) => p.d >= '2018' && Number.isFinite(p.v))
      .sort((a, b) => a.d.localeCompare(b.d));
    if (!points.length) throw new Error(`correlated: no data for ${m.series_id}`);
    if (!srcById.has(m.source_id)) throw new Error(`correlated: no source entry for ${m.source_id}`);
    return {
      id: m.series_id,
      sourceId: m.source_id,
      group: m.series_id.startsWith('se_') ? 'Sweden' : 'Global',
      label: shortLabel(m.series_id, m.title),
      title: m.title,
      unit: m.unit,
      currency: m.currency,
      frequency: m.frequency,
      rate: m.unit === 'percent',
      notes: m.notes,
      baseYear: baseYear(points, m.frequency),
      points,
    };
  });

  return { series, sources, snapshot, months: MONTHS };
}

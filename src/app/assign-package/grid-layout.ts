/** A movable / resizable / freezable grid column. */
export interface GridColumn {
  key: string;
  title: string;
  width?: number;       // current width (px): computed by GridLayout, or set by the user
  min?: number;
  share?: number;       // default width as % of the grid (BOQ Description = 25)
  rigid?: boolean;      // never grows with the window (icon / checkbox columns)
  locked?: boolean;     // always first, frozen, not movable or resizable
  numeric?: boolean;
  noSort?: boolean;
  filter?: boolean;     // has a text filter icon in the header (column-filter)
  frozen?: boolean;
  userSized?: boolean;  // resized by hand: keep that width
}

/**
 * Column layout shared by the BOQ and Resources grids.
 *
 * Default: columns add up to exactly the width of the grid (no horizontal scroll). The "share"
 * column takes its percentage, the others split the rest in proportion to their content.
 * The grid scrolls sideways only when the user widens columns, or when the window is too small for the content.
 *
 * Widths and frozen offsets are published as CSS variables (--w-<key>, --l-<key>, --grid-w) on the
 * grid's host element, so resizing does not re-render the rows.
 */
export class GridLayout {
  columns: GridColumn[];
  dragFrom = -1;
  dragOver = -1;
  private available = 0;
  private fits: { [key: string]: number } = {};

  constructor(
    private storageKey: string,
    private defaults: GridColumn[],
    /** Width of the content; full = nothing may be shortened (AutoFit) */
    private measure: (col: GridColumn, full?: boolean) => number,
    private host: () => HTMLElement | null
  ) {
    this.columns = this.load();
  }

  /** Grid width changed (window resize, first display). */
  setAvailable(px: number): void {
    if (px > 0 && Math.abs(px - this.available) >= 1) { this.available = px; this.apply(); }
  }

  /** Data changed: measure the content again. */
  refit(): void { this.fits = {}; this.apply(); }

  private fit(c: GridColumn): number {
    if (this.fits[c.key] == null) this.fits[c.key] = Math.max(c.min || 30, this.measure(c));
    return this.fits[c.key];
  }

  private compute(): number {
    const flexible = this.columns.find(c => !!c.share);
    const others = this.columns.filter(c => c !== flexible);
    const content = others.reduce((s, c) => s + this.fit(c), 0);

    // Never narrower than the content: a cut-off quantity is worse than a scrollbar on a small window.
    const total = Math.max(this.available, content + (flexible?.min || 0));
    let shareW = flexible ? Math.round(total * flexible.share / 100) : 0;
    if (flexible && content + shareW > total) shareW = Math.max(flexible.min || 160, total - content);
    const rest = total - shareW;

    const auto: { [key: string]: number } = {};
    const growBase = others.filter(c => !c.rigid).reduce((s, c) => s + this.fit(c), 0) || 1;
    others.forEach(c => auto[c.key] = Math.floor(this.fit(c) + (c.rigid ? 0 : (rest - content) * this.fit(c) / growBase)));
    if (flexible) auto[flexible.key] = shareW;

    this.columns.forEach(c => { if (!c.userSized) c.width = auto[c.key]; });
    let sum = this.columns.reduce((s, c) => s + c.width, 0);
    if (sum < total) {
      // rounding, or the user narrowed a column: one automatic column takes the free space
      const taker = (flexible && !flexible.userSized) ? flexible
        : [...this.columns].reverse().find(c => !c.rigid && !c.userSized) || this.columns[this.columns.length - 1];
      taker.width += total - sum;
      sum = total;
    }
    return sum;
  }

  apply(): void {
    const el = this.host();
    if (!el || !this.available) return;
    const sum = this.compute();
    el.style.setProperty('--grid-w', sum + 'px');
    el.classList.toggle('is-wide', sum > this.available);   // needs sideways scrolling
    let left = 0;
    this.columns.forEach(c => {
      el.style.setProperty('--w-' + c.key, c.width + 'px');
      if (c.frozen) { el.style.setProperty('--l-' + c.key, left + 'px'); left += c.width; }
    });
  }

  widthVar(c: GridColumn): string { return `var(--w-${c.key})`; }
  leftVar(c: GridColumn): string | null { return c.frozen ? `var(--l-${c.key})` : null; }
  get lastFrozenKey(): string { return this.columns.filter(c => c.frozen).pop()?.key || ''; }
  track(_: number, c: GridColumn): string { return c.key; }

  // ---------- freeze / move / reset ----------
  toggleFreeze(c: GridColumn): void { c.frozen = !c.frozen; this.commit(this.columns); }

  reset(): void { this.commit(this.defaults.map(c => ({ ...c }))); }

  move(from: number, to: number): void {
    const cols = [...this.columns];
    if (from < 0 || from === to || !cols[from] || !cols[to] || cols[to].locked) return;
    const frozen = !!cols[to].frozen;                 // dropped among frozen columns: becomes frozen
    const [moved] = cols.splice(from, 1);
    moved.frozen = frozen;
    cols.splice(to, 0, moved);
    this.commit(cols);
  }

  private commit(cols: GridColumn[]): void {
    this.columns = [...cols.filter(c => c.locked), ...cols.filter(c => !c.locked && c.frozen), ...cols.filter(c => !c.frozen)];
    this.apply();
    this.save();
  }

  // ---------- header drag & drop ----------
  onDragStart(e: DragEvent, index: number): void {
    if (this.columns[index]?.locked) { e.preventDefault(); return; }
    this.dragFrom = index;
    e.dataTransfer?.setData('text/plain', String(index));
  }
  onDragOver(e: DragEvent, index: number): void {
    if (this.dragFrom < 0 || this.columns[index]?.locked) return;
    e.preventDefault();
    this.dragOver = index;
  }
  endDrag(): void { this.dragFrom = this.dragOver = -1; }

  // ---------- resize / AutoFit ----------
  startResize(e: MouseEvent, c: GridColumn, done: (moved: boolean) => void): void {
    e.preventDefault();
    e.stopPropagation();
    const x0 = e.clientX, w0 = c.width;
    let moved = false;
    document.body.classList.add('col-resizing');
    const move = (ev: MouseEvent) => {
      if (!moved && Math.abs(ev.clientX - x0) < 3) return;
      moved = true;
      c.userSized = true;
      c.width = Math.max(c.min || 30, Math.round(w0 + ev.clientX - x0));
      this.apply();
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      document.body.classList.remove('col-resizing');
      if (moved) this.save();
      done(moved);
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  }

  /** Double-click on the right border: smallest width that shows the header and the longest value. */
  autoFit(c: GridColumn): void {
    c.width = Math.max(c.min || 30, this.measure(c, true));
    c.userSized = true;
    this.apply();
    this.save();
  }

  // ---------- saved per browser ----------
  private load(): GridColumn[] {
    const cols = this.defaults.map(c => ({ ...c }));
    try {
      const saved: any[] = JSON.parse(localStorage.getItem(this.storageKey) || 'null');
      if (!Array.isArray(saved)) return cols;
      const pos = (c: GridColumn) => { const i = saved.findIndex(s => s.key === c.key); return i < 0 ? 999 : i; };
      cols.forEach(c => {
        const s = saved.find(x => x.key === c.key);
        if (!s || c.locked) return;
        c.frozen = !!s.frozen;
        if (s.width > 0) { c.width = s.width; c.userSized = true; }
      });
      cols.sort((a, b) => pos(a) - pos(b));
      return [...cols.filter(c => c.locked), ...cols.filter(c => !c.locked && c.frozen), ...cols.filter(c => !c.frozen)];
    } catch { return cols; }
  }

  private save(): void {
    try {
      localStorage.setItem(this.storageKey, JSON.stringify(
        this.columns.map(c => ({ key: c.key, frozen: !!c.frozen, width: c.userSized ? c.width : 0 }))));
    } catch { /* storage unavailable */ }
  }
}

// ---------- text measuring (all rows, not only the visible ones) ----------
let measureCtx: CanvasRenderingContext2D | null = null;
const fmt2 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 2 });
const fmt0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });
export const formatQty = (v: any) => (v === null || v === undefined || v === '') ? '' : fmt2.format(+v);
export const formatAmount = (v: any) => fmt0.format(+v || 0);

export function longestText(values: string[], font: string): number {
  measureCtx = measureCtx || document.createElement('canvas').getContext('2d');
  if (!measureCtx) return 0;
  measureCtx.font = font;
  let max = 0;
  new Set(values).forEach(v => { if (v) max = Math.max(max, measureCtx.measureText(v).width); });
  return max;
}

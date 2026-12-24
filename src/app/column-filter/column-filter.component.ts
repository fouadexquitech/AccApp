import { Component, ElementRef, EventEmitter, HostListener, NgZone, OnDestroy, Output, ViewChild } from '@angular/core';

/**
 * Text filters of one grid, by column key. They only look at rows already loaded (no API call)
 * and combine: a row is shown when it matches every filled filter.
 */
export class ColumnFilters {
  private texts: { [key: string]: string } = {};

  get(key: string): string { return this.texts[key] || ''; }
  has(key: string): boolean { return !!this.get(key).trim(); }
  set(key: string, text: string): void { this.texts[key] = text; }
  clearAll(): void { this.texts = {}; }
  get active(): boolean { return Object.keys(this.texts).some(k => this.has(k)); }

  matches(row: any): boolean {
    return Object.keys(this.texts).every(k =>
      !this.has(k) || String(row[k] ?? '').toLowerCase().includes(this.texts[k].trim().toLowerCase()));
  }
}

/** Small popup under a header's filter icon. One per grid: call open() from the icon. */
@Component({
  selector: 'app-column-filter',
  templateUrl: './column-filter.component.html',
  styleUrls: ['./column-filter.component.css']
})
export class ColumnFilterComponent implements OnDestroy {
  /** the text of a column filter changed */
  @Output() changed = new EventEmitter<void>();
  @ViewChild('box') box: ElementRef<HTMLElement>;
  @ViewChild('input') input: ElementRef<HTMLInputElement>;

  key = '';
  title = '';
  text = '';
  private filters: ColumnFilters;
  private anchor: HTMLElement | null = null;
  private timer: any;
  private follow = () => this.place();

  constructor(private zone: NgZone, private host: ElementRef<HTMLElement>) { }

  open(event: Event, filters: ColumnFilters, key: string, title: string): void {
    event.stopPropagation();                       // the header must not sort
    const anchor = event.currentTarget as HTMLElement;
    if (this.key === key) { this.close(); return; }
    this.close();
    this.filters = filters;
    this.key = key;
    this.title = title;
    this.text = filters.get(key);
    this.anchor = anchor;
    this.zone.runOutsideAngular(() => {
      document.addEventListener('scroll', this.follow, true);
      window.addEventListener('resize', this.follow);
    });
    setTimeout(() => { this.place(); this.input?.nativeElement.focus(); this.input?.nativeElement.select(); });
  }

  /** Keep the popup under its icon (fixed position, so no grid can clip it). */
  private place(): void {
    const box = this.box?.nativeElement;
    if (!box || !this.anchor) return;
    if (!this.anchor.isConnected) { this.zone.run(() => this.close()); return; }
    const r = this.anchor.getBoundingClientRect();
    box.style.left = Math.max(8, Math.min(r.left - 10, window.innerWidth - box.offsetWidth - 8)) + 'px';
    box.style.top = Math.max(8, Math.min(r.bottom + 7, window.innerHeight - box.offsetHeight - 8)) + 'px';
    box.style.visibility = 'visible';
  }

  onText(value: string): void {
    this.text = value;
    clearTimeout(this.timer);
    this.timer = setTimeout(() => this.apply(), 150);
  }

  private apply(): void {
    clearTimeout(this.timer);
    this.timer = null;
    if (this.filters.get(this.key) === this.text) return;
    this.filters.set(this.key, this.text);
    this.changed.emit();
  }

  clear(): void {
    this.text = '';
    this.apply();
    this.input?.nativeElement.focus();
  }

  close(returnFocus = false): void {
    if (this.timer) this.apply();                  // typed and closed at once: keep the text
    if (returnFocus && this.anchor?.isConnected) this.anchor.focus();
    this.key = '';
    this.anchor = null;
    document.removeEventListener('scroll', this.follow, true);
    window.removeEventListener('resize', this.follow);
  }

  @HostListener('document:mousedown', ['$event.target'])
  onOutside(target: Node): void {
    if (this.key && !this.host.nativeElement.contains(target) && !this.anchor?.contains(target)) this.close();
  }

  ngOnDestroy(): void { this.timer = null; this.close(); }
}

import { Component, EventEmitter, Input, NgZone, OnInit, Output, ViewChild, ElementRef } from '@angular/core';
import { MatSort } from '@angular/material/sort';
import { MatTable, MatTableDataSource } from '@angular/material/table';
import { noop as _noop } from 'lodash-es';

/** A movable / resizable / freezable column of the resources grid. */
export interface ResGridColumn {
  key: string;
  title: string;
  width: number;
  minWidth?: number;
  numeric?: boolean;
  grow?: boolean;      // takes the spare width of the row
  frozen?: boolean;
}

@Component({
  selector: 'app-boq-list-table',
  templateUrl: './boq-list-table.component.html',
  styleUrls: ['./boq-list-table.component.css']
})
export class BoqListTableComponent implements OnInit {
  @Output() selectBoqEvent = new EventEmitter<any>();
  @Output() selectAllBoqEvent = new EventEmitter<any>();
  @Output() editQtyEvent = new EventEmitter<any>();
  @Output() editUnitPriceEvent = new EventEmitter<any>();
  /** Expand / collapse of the resources panel (remembered per browser). The page re-splits the height (60/40 or 100/0). */
  @Output() expandedChange = new EventEmitter<boolean>();
  private readonly resExpandedKey = 'vd.assignPackage.resExpanded.v2';
  expanded: boolean = this.readExpanded();

  private readExpanded(): boolean {
    try { return localStorage.getItem(this.resExpandedKey) !== '0'; } catch { return true; }   // expanded by default
  }

  toggleExpanded(): void {
    this.expanded = !this.expanded;
    try { localStorage.setItem(this.resExpandedKey, this.expanded ? '1' : '0'); } catch { /* ignore */ }
    this.expandedChange.emit(this.expanded);
    if (this.expanded) {
      // sticky columns were measured while hidden → re-measure
      setTimeout(() => this.matTable?.updateStickyColumnStyles());
    }
  }

  /** Height (px) for the rows area of the panel, set by the page so both grids fit the window (DOM only, no change detection). */
  setBodyHeight(height: number): void {
    const sc = this.elRef.nativeElement.querySelector('app-scroll-container') as HTMLElement | null;
    if (!sc) return;
    const h = Math.max(100, Math.floor(height)) + 'px';
    if (sc.style.height !== h) {
      sc.style.height = h;
      sc.style.maxHeight = 'none';
      setTimeout(() => this.matTable?.updateStickyColumnStyles());
    }
  }

  ELEMENT_DATA: any[] = [];

  dataSource: MatTableDataSource<any>;
  limit: number = 0;
  start: number = 0;
  length: number = 50;
  full: boolean = true;
  @ViewChild(MatSort) sort: MatSort;
  @ViewChild(MatTable) matTable: MatTable<any>;
  finalTotalPrice : number = 0;

  // ===================== column layout (order / width / freeze), saved per browser =====================
  private readonly resColsStorageKey = 'vd.assignPackage.resColumns.v1';
  private readonly resDefaultColumns: ResGridColumn[] = [
    { key: 'select',          title: '',                     width: 40,  frozen: true },
    { key: 'boqItem',         title: 'BOQ',                  width: 112 },
    { key: 'boqDiv',          title: 'Div',                  width: 52,  numeric: true },
    { key: 'boqCtg',          title: 'Type',                 width: 52,  numeric: true },
    { key: 'resDescription',  title: 'Resource Description', width: 220, minWidth: 120, grow: true },
    { key: 'boqUnitMesure',   title: 'Unit',                 width: 58,  numeric: true },
    { key: 'boqBillQty',      title: 'Bill Qty',             width: 104, numeric: true },
    { key: 'boqQty',          title: 'Final Qty',            width: 104, numeric: true },
    { key: 'boqScopeQty',     title: 'RFQ. Qty',             width: 124, numeric: true },
    { key: 'boqUprice',       title: 'Unit Price',           width: 104, numeric: true },
    { key: 'finalNetAmount',  title: 'Final Net Amount',     width: 150, numeric: true },
    { key: 'totalUnitPrice',  title: 'Total Unit Price',     width: 104, numeric: true },
    { key: 'assignedPackage', title: 'Assigned Package',     width: 140 },
    { key: 'boqWBS',          title: 'WBS',                  width: 96,  numeric: true },
  ];
  resColumns: ResGridColumn[] = this.loadResColumns();
  displayedColumns: string[] = this.resColumns.map(c => c.key);
  resTableWidth = 0;
  resDragColIndex = -1;
  resDragOverIndex = -1;

  constructor(private ngZone: NgZone, private elRef: ElementRef<HTMLElement>) {
    this.recalcResLayout();
  }

  ngOnInit() { }

  private loadResColumns(): ResGridColumn[] {
    const defaults = this.resDefaultColumns.map(c => ({ ...c }));
    try {
      const saved = JSON.parse(localStorage.getItem(this.resColsStorageKey) || 'null');
      if (!Array.isArray(saved)) return defaults;
      const result: ResGridColumn[] = [];
      saved.forEach((s: any) => {
        const def = defaults.find(d => d.key === s?.key);
        if (def && result.indexOf(def) < 0) {
          if (typeof s.width === 'number' && s.width > 0) def.width = Math.max(def.minWidth || 36, Math.round(s.width));
          def.frozen = def.key === 'select' ? true : !!s.frozen;
          result.push(def);
        }
      });
      defaults.forEach(d => { if (result.indexOf(d) < 0) result.push(d); });
      return this.orderResColumns(result);
    } catch {
      return defaults;
    }
  }

  private saveResColumns(): void {
    try {
      localStorage.setItem(this.resColsStorageKey,
        JSON.stringify(this.resColumns.map(c => ({ key: c.key, width: c.width, frozen: !!c.frozen }))));
    } catch { /* storage unavailable */ }
  }

  /** select first, then frozen columns, then the rest (sticky columns must be contiguous on the left) */
  private orderResColumns(cols: ResGridColumn[]): ResGridColumn[] {
    const select = cols.filter(c => c.key === 'select');
    const rest = cols.filter(c => c.key !== 'select');
    return [...select, ...rest.filter(c => c.frozen), ...rest.filter(c => !c.frozen)];
  }

  private recalcResLayout(): void {
    this.resTableWidth = this.resColumns.reduce((s, c) => s + c.width, 0);
  }

  get lastFrozenResKey(): string {
    const frozen = this.resColumns.filter(c => c.key === 'select' || c.frozen);
    return frozen.length ? frozen[frozen.length - 1].key : '';
  }

  trackResCol(_: number, col: ResGridColumn): string { return col.key; }

  resFlex(col: ResGridColumn): string {
    return (col.grow ? '1 0 ' : '0 0 ') + col.width + 'px';
  }

  private applyResColumnChange(mutate: () => void): void {
    mutate();
    this.resColumns = this.orderResColumns(this.resColumns);
    this.displayedColumns = this.resColumns.map(c => c.key);
    this.recalcResLayout();
    this.saveResColumns();
    setTimeout(() => this.matTable?.updateStickyColumnStyles());
  }

  toggleResColumnFreeze(col: ResGridColumn, event: Event): void {
    event.stopPropagation();
    event.preventDefault();
    this.applyResColumnChange(() => { col.frozen = !col.frozen; });
  }

  resetResColumns(): void {
    this.applyResColumnChange(() => { this.resColumns = this.resDefaultColumns.map(c => ({ ...c })); });
  }

  onResColDragStart(event: DragEvent, index: number): void {
    const target = event.target as HTMLElement;
    if (this.resColumns[index]?.key === 'select' || target?.closest?.('.col-resizer, .col-pin')) { event.preventDefault(); return; }
    this.resDragColIndex = index;
    if (event.dataTransfer) {
      event.dataTransfer.setData('text/plain', String(index));
      event.dataTransfer.effectAllowed = 'move';
    }
  }

  // ---------- Excel-like AutoFit (double-click the right border of a header) ----------
  private resMeasureCtx: CanvasRenderingContext2D | null = null;
  private readonly resFmt2 = new Intl.NumberFormat('en-US', { minimumFractionDigits: 0, maximumFractionDigits: 2 });
  private readonly resFmt0 = new Intl.NumberFormat('en-US', { maximumFractionDigits: 0 });

  private resTextWidth(text: string, font: string): number {
    if (!this.resMeasureCtx) this.resMeasureCtx = document.createElement('canvas').getContext('2d');
    if (!this.resMeasureCtx || !text) return 0;
    this.resMeasureCtx.font = font;
    return this.resMeasureCtx.measureText(text).width;
  }

  private resCellText(key: string, item: any): string {
    const n2 = (v: any) => (v === null || v === undefined || v === '') ? '' : this.resFmt2.format(+v);
    switch (key) {
      case 'boqItem':         return item.boqItem || '';
      case 'boqDiv':          return item.boqDiv || '';
      case 'boqCtg':          return item.boqCtg || '';
      case 'resDescription':  return item.resDescription || '';
      case 'boqUnitMesure':   return item.boqUnitMesure || '';
      case 'boqBillQty':      return n2(item.boqBillQty);
      case 'boqQty':          return n2(item.boqQty);
      case 'boqScopeQty':     return n2(item.boqScopeQty);
      case 'boqUprice':       return n2(item.boqUprice);
      case 'finalNetAmount':  return this.resFmt0.format((+item.boqQty || 0) * (+item.boqUprice || 0));
      case 'totalUnitPrice':  return n2(item.totalUnitPrice);
      case 'assignedPackage': return item.assignedPackage || '';
      case 'boqWBS':          return item.boqWBS || '';
      default:                return '';
    }
  }

  /** Smallest width showing the header and the longest value (all rows); fonts/paddings read from the rendered grid. */
  private resFitWidth(col: ResGridColumn): number {
    const host = this.elRef.nativeElement;
    const family = 'Roboto, "Helvetica Neue", Arial, sans-serif';
    const metrics = (el: Element | null, font: string, pad: number) => {
      if (!el) return { font, pad };
      const s = getComputedStyle(el);
      const px = (v: string) => parseFloat(v) || 0;
      return { font: `${s.fontStyle} ${s.fontWeight} ${s.fontSize} ${s.fontFamily}`,
               pad: px(s.paddingLeft) + px(s.paddingRight) + px(s.borderLeftWidth) + px(s.borderRightWidth) };
    };
    const head = metrics(host.querySelector(`.mat-header-cell.mat-column-${col.key}`), `normal 600 11.5px ${family}`, 20);
    const cell = metrics(host.querySelector(`.mat-cell.mat-column-${col.key}`), `normal 400 12px ${family}`, 16);

    let headTitle = col.title;
    if (col.key === 'finalNetAmount') headTitle += ` (${this.resFmt0.format(this.finalTotalPrice || 0)})`;
    const headW = this.resTextWidth(headTitle, head.font) + head.pad;

    let contentW = col.key === 'select' ? 16 : 0;
    const iconW = 26;                                   // " " + edit icon button
    for (const item of this.ELEMENT_DATA || []) {
      let w = this.resTextWidth(this.resCellText(col.key, item), cell.font);
      if (col.key === 'boqScopeQty' && item.isSelected) w += iconW;
      if (col.key === 'boqUprice' && (item.boqInsertedFromVendan == 1 || (item.boqVoSeq > 0 && item.isExternal))) w += iconW;
      if (w > contentW) contentW = w;
    }
    if (col.key === 'finalNetAmount') {                  // footer shows the total in bold
      const bold = cell.font.replace(/^(\S+ )?(\S+ )/, '$1700 ');
      contentW = Math.max(contentW, this.resTextWidth(this.resFmt0.format(this.finalTotalPrice || 0), bold));
    }
    const w = Math.ceil(Math.max(headW, contentW + cell.pad)) + 2;
    return Math.min(800, Math.max(24, w));
  }

  autoFitResColumn(col: ResGridColumn, event?: Event): void {
    event?.stopPropagation();
    event?.preventDefault();
    if (col.key === 'select') return;
    this.applyResColumnChange(() => { col.width = this.resFitWidth(col); });
  }

  onResColDragOver(event: DragEvent, index: number): void {
    if (this.resDragColIndex < 0 || this.resColumns[index]?.key === 'select') return;
    event.preventDefault();
    if (event.dataTransfer) event.dataTransfer.dropEffect = 'move';
    if (this.resDragOverIndex !== index) this.resDragOverIndex = index;
  }

  onResColDrop(event: DragEvent, index: number): void {
    event.preventDefault();
    const from = this.resDragColIndex;
    this.resDragColIndex = -1;
    this.resDragOverIndex = -1;
    if (from < 0 || from === index || this.resColumns[index]?.key === 'select') return;
    this.applyResColumnChange(() => {
      const cols = [...this.resColumns];
      const target = cols[index];
      const [moved] = cols.splice(from, 1);
      moved.frozen = !!target?.frozen;           // dropped into the frozen block → becomes frozen
      cols.splice(index, 0, moved);
      this.resColumns = cols;
    });
  }

  onResColDragEnd(): void {
    this.resDragColIndex = -1;
    this.resDragOverIndex = -1;
  }

  onResColResizeStart(event: MouseEvent, col: ResGridColumn): void {
    event.preventDefault();
    event.stopPropagation();
    const host = this.elRef.nativeElement;
    const cells = Array.from(host.querySelectorAll<HTMLElement>('.mat-column-' + col.key));
    const table = host.querySelector<HTMLElement>('mat-table');
    const startX = event.clientX;
    const startW = col.width;
    const otherW = this.resTableWidth - col.width;
    const min = col.minWidth || 36;
    const widthAt = (x: number) => Math.max(min, Math.round(startW + x - startX));
    const flexAt = (w: number) => (col.grow ? '1 0 ' : '0 0 ') + w + 'px';
    document.body.classList.add('col-resizing');
    this.ngZone.runOutsideAngular(() => {
      const move = (e: MouseEvent) => {
        const f = flexAt(widthAt(e.clientX));
        cells.forEach(c => c.style.flex = f);
        if (table) table.style.minWidth = (otherW + widthAt(e.clientX)) + 'px';
      };
      const up = (e: MouseEvent) => {
        document.removeEventListener('mousemove', move);
        document.removeEventListener('mouseup', up);
        document.body.classList.remove('col-resizing');
        this.ngZone.run(() => this.applyResColumnChange(() => { col.width = widthAt(e.clientX); }));
      };
      document.addEventListener('mousemove', move);
      document.addEventListener('mouseup', up);
    });
  }
  // =================== end column layout ===================

  public setData(arr : any[])
  {   
      this.start = 0;
      this.ELEMENT_DATA = [];
      this.ELEMENT_DATA = [...this.ELEMENT_DATA,...arr];
      
      this.limit = this.ELEMENT_DATA.length;
      
      this.getData(false);
  }

  public setFinalTotalPrice(newVal : number)
  {
     this.finalTotalPrice = newVal;
  }

  editQty(item : any)
  {
     this.editQtyEvent.emit({
      boqItem : item
     });
  }

  editUnitPrice(item : any)
  {
     this.editUnitPriceEvent.emit({
      boqItem : item
     });
  }

  handleScroll = (scrolled: boolean) => {
    
    if (scrolled && this.limit > 0) {
      this.start += this.length;
    }

    scrolled ? this.getData(true) : _noop();
  };
  hasMore = () => !this.dataSource || this.dataSource.data.length < this.limit;

  getData(fromScroll : boolean) {

    let data: any[] = [];
    if(fromScroll)
    {
      data = this.dataSource
      ? [
          ...this.dataSource.data,
          ...this.ELEMENT_DATA.slice(this.start, this.start + this.length),
        ]
      : this.ELEMENT_DATA.slice(this.start, this.start + this.length);
    }
    else
    {
      data = this.ELEMENT_DATA.slice(this.start, this.start + this.length);
    }

    if(this.ELEMENT_DATA.length == 0)
    {
      data = [];
    }

    this.dataSource = new MatTableDataSource(data);
    this.dataSource.sort = this.sort;
  }


  OnBoqChecked(event : any, index : number)
  {
    let selectedBoqRow = this.ELEMENT_DATA[index];
    
    selectedBoqRow.isSelected = event.target.checked;

    console.log(selectedBoqRow.isSelected);
    if(event.target.checked)
    {
      // this.finalTotalPrice += selectedBoqRow.boqUprice * selectedBoqRow.boqScopeQty;
      this.finalTotalPrice += selectedBoqRow.boqUprice * selectedBoqRow.boqQty;
    }
    else
    {
      // this.finalTotalPrice -= selectedBoqRow.boqUprice * selectedBoqRow.boqScopeQty;
      this.finalTotalPrice -= selectedBoqRow.boqUprice * selectedBoqRow.boqQty;
    }

    this.selectBoqEvent.emit({
      boqItem : selectedBoqRow
    });
   
  }

  checkAll(event : any)
  {
     let checkbox = event.target as HTMLInputElement;
     
     this.ELEMENT_DATA.forEach(el=>{
      el.isSelected = checkbox.checked;
     });
    
     if(checkbox.checked)
       this.selectAllBoqEvent.emit({boqItems : this.ELEMENT_DATA});  
     else
       this.selectAllBoqEvent.emit({boqItems : []});

     console.log("checkedallll")
  }

  get allChecked()
  {
      let checked : number= 0;
      this.ELEMENT_DATA.forEach(el=>{
          if(el.isSelected)
          {
            checked++;
          }
       });

       return this.ELEMENT_DATA.length == checked;
  }

  getItemCssClass(item: any): string {
  if (item.boqInsertedFromVendan === 1) {
    return 'items-Inserted-Vd';
  }

  if (item.boqVoSeq > 0 && item.isExternal) {
    return 'vo-items-external';
  }

  if (item.boqVoSeq > 0 && !item.isExternal) {
    return 'vo-items-local';
  }

  return '';
}

}

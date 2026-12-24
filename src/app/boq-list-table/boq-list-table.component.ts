import { AfterViewInit, Component, ElementRef, EventEmitter, NgZone, OnDestroy, Output, ViewChild } from '@angular/core';
import { MatSort } from '@angular/material/sort';
import { MatTable, MatTableDataSource } from '@angular/material/table';
import { ColumnFilters } from '../column-filter/column-filter.component';
import { GridColumn, GridLayout, formatAmount, formatQty, longestText } from '../assign-package/grid-layout';

@Component({
  selector: 'app-boq-list-table',
  templateUrl: './boq-list-table.component.html',
  styleUrls: ['./boq-list-table.component.css']
})
export class BoqListTableComponent implements AfterViewInit, OnDestroy {
  @Output() selectBoqEvent = new EventEmitter<any>();
  @Output() selectAllBoqEvent = new EventEmitter<any>();
  @Output() editQtyEvent = new EventEmitter<any>();
  @Output() editUnitPriceEvent = new EventEmitter<any>();

  ELEMENT_DATA: any[] = [];
  /** rows of ELEMENT_DATA that match the column filter (all rows without a filter) */
  rows: any[] = [];
  readonly filters = new ColumnFilters();

  dataSource: MatTableDataSource<any>;
  limit: number = 0;
  start: number = 0;
  length: number = 50;
  @ViewChild(MatSort) sort: MatSort;
  @ViewChild(MatTable) matTable: MatTable<any>;
  finalTotalPrice : number = 0;

  // ===================== column layout (see grid-layout.ts) =====================
  readonly grid = new GridLayout('vd.assignPackage.resColumns.v2', [
    { key: 'select',          title: '',                     min: 34, rigid: true, locked: true, frozen: true },
    { key: 'boqItem',         title: 'BOQ' },
    { key: 'boqDiv',          title: 'Div',                  numeric: true },
    { key: 'boqCtg',          title: 'Type',                 numeric: true },
    { key: 'resDescription',  title: 'Resource Description', filter: true, share: 20, min: 180 },
    { key: 'boqUnitMesure',   title: 'Unit',                 numeric: true },
    { key: 'boqBillQty',      title: 'Bill Qty',             numeric: true },
    { key: 'boqQty',          title: 'Final Qty',            numeric: true },
    { key: 'boqScopeQty',     title: 'RFQ. Qty',             numeric: true },
    { key: 'boqUprice',       title: 'Unit Price',           numeric: true },
    { key: 'finalNetAmount',  title: 'Final Net Amount',     numeric: true },
    { key: 'totalUnitPrice',  title: 'Total Unit Price',     numeric: true },
    { key: 'assignedPackage', title: 'Assigned Package',     numeric: true },
    { key: 'boqWBS',          title: 'WBS',                  numeric: true },
  ], (c, full) => this.fitWidth(c, full), () => this.elRef.nativeElement);
  displayedColumns: string[] = this.grid.columns.map(c => c.key);
  private resizeObserver: any = null;
  @ViewChild('more') more: ElementRef<HTMLElement>;
  private moreObserver: IntersectionObserver;

  constructor(private ngZone: NgZone, private elRef: ElementRef<HTMLElement>) { }

  ngAfterViewInit(): void {
    const box = this.elRef.nativeElement.querySelector('.res-body');
    this.ngZone.runOutsideAngular(() => {
      this.resizeObserver = new (window as any).ResizeObserver(() => {
        this.grid.setAvailable(box.clientWidth);
        this.matTable?.updateStickyColumnStyles();
      });
      this.resizeObserver.observe(box);
      this.moreObserver = new IntersectionObserver(
        entries => { if (entries.some(e => e.isIntersecting)) this.ngZone.run(() => this.loadMore()); },
        { root: this.elRef.nativeElement.closest('.ap-shell'), rootMargin: '0px 0px 600px 0px' });
      this.moreObserver.observe(this.more.nativeElement);
    });
  }

  ngOnDestroy(): void { this.resizeObserver?.disconnect(); this.moreObserver?.disconnect(); }

  private cellText(key: string, item: any): string {
    switch (key) {
      case 'boqBillQty': case 'boqQty': case 'boqScopeQty': case 'boqUprice': case 'totalUnitPrice': return formatQty(item[key]);
      case 'finalNetAmount': return formatAmount(item.boqQty * item.boqUprice);
      default: return String(item[key] ?? '');
    }
  }

  /** Smallest width that shows the header and the longest value of the column. */
  private fitWidth(col: GridColumn, full = false): number {
    if (col.rigid) return col.min;
    const family = getComputedStyle(this.elRef.nativeElement).fontFamily;
    const head = longestText([col.title], `600 12px ${family}`) + (col.filter ? 40 : 0);
    const values = this.ELEMENT_DATA.map(x => this.cellText(col.key, x));
    const icon = col.key === 'boqScopeQty' || (col.key === 'boqUprice' && this.ELEMENT_DATA.some(x => this.canEditPrice(x))) ? 26 : 0;
    const text = longestText(values, `${col.key === 'boqItem' ? 700 : 400} 12.5px ${family}`) + icon;
    // long package names are shortened (full name on hover), so they do not force the grid to scroll sideways
    const max = col.key === 'assignedPackage' && !full ? 170 : 600;
    return Math.min(max, Math.ceil(Math.max(head, text)) + 18);
  }

  private refreshColumns(): void {
    this.displayedColumns = this.grid.columns.map(c => c.key);
    setTimeout(() => this.matTable?.updateStickyColumnStyles());
  }
  toggleFreeze(col: GridColumn): void { this.grid.toggleFreeze(col); this.refreshColumns(); }
  resetColumns(): void { this.grid.reset(); this.refreshColumns(); }
  autoFit(col: GridColumn): void { this.grid.autoFit(col); this.refreshColumns(); }
  onColDrop(event: DragEvent, index: number): void {
    event.preventDefault();
    this.grid.move(this.grid.dragFrom, index);
    this.grid.endDrag();
    this.refreshColumns();
  }
  onResizeStart(event: MouseEvent, col: GridColumn): void {
    this.ngZone.runOutsideAngular(() => this.grid.startResize(event, col, () => this.matTable?.updateStickyColumnStyles()));
  }

  canEditPrice(item: any): boolean {
    return item.boqInsertedFromVendan == 1 || (item.boqVoSeq > 0 && item.isExternal);
  }

  // ---------- expand / collapse (remembered per browser) ----------
  private readonly expandedKey = 'vd.assignPackage.resExpanded.v2';
  expanded: boolean = this.readExpanded();

  private readExpanded(): boolean {
    try { return localStorage.getItem(this.expandedKey) !== '0'; } catch { return true; }
  }

  toggleExpanded(): void {
    this.expanded = !this.expanded;
    try { localStorage.setItem(this.expandedKey, this.expanded ? '1' : '0'); } catch { /* storage unavailable */ }
  }

  public setData(arr : any[])
  {   
      this.start = 0;
      this.ELEMENT_DATA = [];
      this.ELEMENT_DATA = [...this.ELEMENT_DATA,...arr];
      
      this.limit = this.ELEMENT_DATA.length;
      
      this.applyFilters();
      this.grid.refit();   // column widths follow the new content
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

  /** Rows are only left out of the view: their selection and the total do not change. */
  applyFilters(): void {
    this.rows = this.filters.active ? this.ELEMENT_DATA.filter(x => this.filters.matches(x)) : this.ELEMENT_DATA;
    this.start = 0;
    this.getData(false);
    if (this.moreObserver) this.watchMore();
  }

  /** Show the next block of rows (all rows are reachable by scrolling the page). */
  private loadMore(): void {
    if (!this.dataSource || this.dataSource.data.length >= this.rows.length) return;
    this.start += this.length;
    this.getData(true);
    this.watchMore();
  }

  /** The marker may still be in view after a short block: observe it again to get a new event. */
  private watchMore(): void {
    this.moreObserver.unobserve(this.more.nativeElement);
    setTimeout(() => this.moreObserver.observe(this.more.nativeElement));
  }

  getData(fromScroll : boolean) {
    const next = this.rows.slice(this.start, this.start + this.length);
    const data = fromScroll && this.dataSource ? [...this.dataSource.data, ...next] : next;

    this.dataSource = new MatTableDataSource(data);
    this.dataSource.sort = this.sort;
  }


  OnBoqChecked(event : any, selectedBoqRow : any)
  {
    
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
     
     // with a column filter on, only the visible rows change
     this.rows.forEach(el=>{
      el.isSelected = checkbox.checked;
     });

     this.selectAllBoqEvent.emit({boqItems : this.ELEMENT_DATA.filter(x => x.isSelected)});
  }

  get allChecked()
  {
      return this.rows.length > 0 && this.rows.every(x => x.isSelected);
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

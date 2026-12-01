import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import { echarts } from '../dashboard/echarts.setup';
import { AnalyticsService } from '../../../core/services/analytics/analytics.service';
import {
  AnalysisGroup,
  AnalysisTabMode,
  ItemAnalysisResult,
  ItemCatalogEntry,
  ItemPeriodBucket,
  ItemPeriodGranularity,
  StoreAnalysisResult,
  StoreCatalogEntry,
  StorePurchaseGroup,
} from '../../../shared/model/types/analytics.model';
import {
  itemPeriodBarOptions,
  itemStoreBarOptions,
  rankedBarHeight,
  setChartTheme,
  storePeriodBarOptions,
  storeTopItemsBarOptions,
} from '../dashboard/analytics-charts';
import { ThemeService } from '../../../core/services/theme/theme.service';
import { ChartCardComponent } from '../dashboard/chart-card/chart-card.component';
import { SearchableDropdownComponent, DropdownOption } from '../../../shared/components/general/searchable-dropdown';
import { I18N } from '../../../core/i18n/i18n.pipes';
import { t } from '../../../core/i18n/i18n';
import { formatDate, formatMoney } from '../../../core/i18n/format';

const PAGE_SIZE = 15;
type SelectionMode = 'single' | 'group';

@Component({
  selector: 'app-item-analysis',
  standalone: true,
  imports: [
    ...I18N,
    CommonModule,
    FormsModule,
    RouterModule,
    NgxEchartsDirective,
    ChartCardComponent,
    SearchableDropdownComponent,
  ],
  providers: [provideEchartsCore({ echarts })],
  templateUrl: './item-analysis.component.html',
  styleUrl: './item-analysis.component.css',
})
export class ItemAnalysisComponent implements OnInit {
  private readonly api = inject(AnalyticsService);
  private readonly route = inject(ActivatedRoute);
  private readonly router = inject(Router);
  private readonly theme = inject(ThemeService);

  // Aba ativa: 'item' ou 'store'
  readonly activeTab = signal<AnalysisTabMode>('item');

  // --- Estado da Aba "Por Item" ---
  readonly catalog = signal<ItemCatalogEntry[]>([]);
  readonly loadingCatalog = signal(true);
  readonly itemSearchMode = signal<SelectionMode>('single');
  readonly selectedQuery = signal<string>('');
  readonly selectedGroupItems = signal<string[]>([]);
  readonly activeItemGroupId = signal<string | null>(null);
  readonly selectedYear = signal<number | null>(null);
  readonly analysis = signal<ItemAnalysisResult | null>(null);
  readonly loadingAnalysis = signal(false);
  readonly error = signal<string | null>(null);
  readonly granularity = signal<ItemPeriodGranularity>('MENSAL');
  readonly page = signal(1);

  // Grupos salvos de Itens
  readonly itemGroups = signal<AnalysisGroup[]>([]);
  readonly showSaveItemGroup = signal(false);
  readonly itemGroupNameDraft = signal('');
  readonly editingItemGroupId = signal<string | null>(null);
  readonly savingItemGroup = signal(false);

  // --- Estado da Aba "Por Loja" ---
  readonly storeCatalog = signal<StoreCatalogEntry[]>([]);
  readonly loadingStoreCatalog = signal(true);
  readonly storeSearchMode = signal<SelectionMode>('single');
  readonly selectedStoreQuery = signal<string>('');
  readonly selectedGroupStores = signal<string[]>([]);
  readonly activeStoreGroupId = signal<string | null>(null);
  readonly selectedStoreYear = signal<number | null>(null);
  readonly storeAnalysis = signal<StoreAnalysisResult | null>(null);
  readonly loadingStoreAnalysis = signal(false);
  readonly storeError = signal<string | null>(null);
  readonly storeGranularity = signal<ItemPeriodGranularity>('MENSAL');
  readonly storePage = signal(1);
  readonly expandedPurchases = signal<Set<string>>(new Set());

  // Grupos salvos de Lojas
  readonly storeGroups = signal<AnalysisGroup[]>([]);
  readonly showSaveStoreGroup = signal(false);
  readonly storeGroupNameDraft = signal('');
  readonly editingStoreGroupId = signal<string | null>(null);
  readonly savingStoreGroup = signal(false);

  private readonly chartTheme = computed(() => {
    const eff = this.theme.effective();
    setChartTheme(eff);
    return eff;
  });

  // --- Computeds da Aba "Por Item" ---
  readonly dropdownOptions = computed<DropdownOption[]>(() =>
    this.catalog().map((item) => ({
      value: item.nome,
      label: item.nome,
      sublabel: `${item.categoria} · ${t('Último')}: ${formatMoney(item.ultimoValorUnitario)}`,
      badge: `${item.compras}x`,
      badgeColor: 'primary',
    })),
  );

  readonly topItems = computed(() => this.catalog().slice(0, 6));

  readonly activePeriodBuckets = computed<ItemPeriodBucket[]>(() => {
    const res = this.analysis();
    if (!res) return [];
    switch (this.granularity()) {
      case 'BIMESTRAL':
        return res.seriesTemporais.bimestral;
      case 'TRIMESTRAL':
        return res.seriesTemporais.trimestral;
      case 'ANUAL':
        return res.seriesTemporais.anual;
      default:
        return res.seriesTemporais.mensal;
    }
  });

  readonly periodChartOptions = computed(() => {
    this.chartTheme();
    return itemPeriodBarOptions(this.activePeriodBuckets());
  });

  readonly periodChartHeight = computed(() => `${rankedBarHeight(this.activePeriodBuckets().length)}px`);

  readonly storeChartOptions = computed(() => {
    this.chartTheme();
    const stores = this.analysis()?.porLoja ?? [];
    return itemStoreBarOptions(stores.slice(0, 10));
  });

  readonly storeChartHeight = computed(() => {
    const count = Math.min(10, this.analysis()?.porLoja.length ?? 0);
    return `${rankedBarHeight(count)}px`;
  });

  readonly totalPages = computed(() => {
    const total = this.analysis()?.lancamentos.length ?? 0;
    return Math.max(1, Math.ceil(total / PAGE_SIZE));
  });

  readonly pageRows = computed(() => {
    const rows = this.analysis()?.lancamentos ?? [];
    const current = Math.min(this.page(), this.totalPages());
    return rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  });

  // --- Computeds da Aba "Por Loja" ---
  readonly storeDropdownOptions = computed<DropdownOption[]>(() =>
    this.storeCatalog().map((st) => ({
      value: st.loja,
      label: st.loja,
      sublabel: `${st.categoriaLoja || t('Sem categoria')} · ${t('Ticket médio')}: ${formatMoney(st.ticketMedio)}`,
      badge: `${st.compras}x`,
      badgeColor: 'primary',
    })),
  );

  readonly topStores = computed(() => this.storeCatalog().slice(0, 6));

  readonly activeStorePeriodBuckets = computed<ItemPeriodBucket[]>(() => {
    const res = this.storeAnalysis();
    if (!res) return [];
    switch (this.storeGranularity()) {
      case 'BIMESTRAL':
        return res.seriesTemporais.bimestral;
      case 'TRIMESTRAL':
        return res.seriesTemporais.trimestral;
      case 'ANUAL':
        return res.seriesTemporais.anual;
      default:
        return res.seriesTemporais.mensal;
    }
  });

  readonly storePeriodChartOptions = computed(() => {
    this.chartTheme();
    return storePeriodBarOptions(this.activeStorePeriodBuckets());
  });

  readonly storePeriodChartHeight = computed(
    () => `${rankedBarHeight(this.activeStorePeriodBuckets().length)}px`,
  );

  readonly storeTopItemsChartOptions = computed(() => {
    this.chartTheme();
    const items = this.storeAnalysis()?.principaisItens ?? [];
    return storeTopItemsBarOptions(items.slice(0, 10));
  });

  readonly storeTopItemsChartHeight = computed(() => {
    const count = Math.min(10, this.storeAnalysis()?.principaisItens.length ?? 0);
    return `${rankedBarHeight(count)}px`;
  });

  readonly totalStorePages = computed(() => {
    const total = this.storeAnalysis()?.comprasAgrupadas.length ?? 0;
    return Math.max(1, Math.ceil(total / PAGE_SIZE));
  });

  readonly pageStorePurchases = computed<StorePurchaseGroup[]>(() => {
    const rows = this.storeAnalysis()?.comprasAgrupadas ?? [];
    const current = Math.min(this.storePage(), this.totalStorePages());
    return rows.slice((current - 1) * PAGE_SIZE, current * PAGE_SIZE);
  });

  readonly allPagePurchasesExpanded = computed(() => {
    const rows = this.pageStorePurchases();
    if (!rows.length) return false;
    const expanded = this.expandedPurchases();
    return rows.every((r) => expanded.has(r.id));
  });

  readonly granularityOptions: Array<{ key: ItemPeriodGranularity; label: string }> = [
    { key: 'MENSAL', label: 'Mês' },
    { key: 'BIMESTRAL', label: 'Bimestre' },
    { key: 'TRIMESTRAL', label: 'Trimestre' },
    { key: 'ANUAL', label: 'Ano' },
  ];

  ngOnInit(): void {
    const paramTab = this.route.snapshot.queryParamMap.get('tab');
    const initialTab: AnalysisTabMode = paramTab === 'store' || paramTab === 'loja' ? 'store' : 'item';
    this.activeTab.set(initialTab);

    const initialQuery = this.route.snapshot.queryParamMap.get('q')?.trim() ?? '';

    this.loadGroups();

    this.api.getItemCatalog().subscribe({
      next: (items) => {
        this.catalog.set(items);
        this.loadingCatalog.set(false);
        const queryToLoad = initialTab === 'item' && initialQuery ? initialQuery : (items[0]?.nome ?? '');
        if (queryToLoad) {
          this.search(queryToLoad, null, initialTab === 'item');
        }
      },
      error: () => {
        this.loadingCatalog.set(false);
        if (initialTab === 'item' && initialQuery) {
          this.search(initialQuery, null, true);
        }
      },
    });

    this.api.getStoreCatalog().subscribe({
      next: (stores) => {
        this.storeCatalog.set(stores);
        this.loadingStoreCatalog.set(false);
        const storeToLoad = initialTab === 'store' && initialQuery ? initialQuery : (stores[0]?.loja ?? '');
        if (storeToLoad) {
          this.searchStore(storeToLoad, null, initialTab === 'store');
        }
      },
      error: () => {
        this.loadingStoreCatalog.set(false);
        if (initialTab === 'store' && initialQuery) {
          this.searchStore(initialQuery, null, true);
        }
      },
    });
  }

  loadGroups(): void {
    this.api.listGroups().subscribe({
      next: (groups) => {
        this.itemGroups.set(groups.filter((g) => g.tipo === 'ITEM'));
        this.storeGroups.set(groups.filter((g) => g.tipo === 'LOJA'));
      },
      error: () => {},
    });
  }

  setTab(tab: AnalysisTabMode): void {
    this.activeTab.set(tab);
    const q = tab === 'store' ? this.selectedStoreQuery() : this.selectedQuery();
    this.syncUrl(tab, q);
  }

  /** Abre diretamente a análise de uma loja (ex.: clicando numa loja dentro da aba Por Item). */
  openStoreAnalysis(storeName: string): void {
    this.activeTab.set('store');
    this.storeSearchMode.set('single');
    this.activeStoreGroupId.set(null);
    this.selectedStoreYear.set(null);
    this.searchStore(storeName, null, true);
  }

  /** Abre diretamente a análise de um item (ex.: clicando num item dentro do accordion da loja). */
  openItemAnalysis(itemName: string): void {
    this.activeTab.set('item');
    this.itemSearchMode.set('single');
    this.activeItemGroupId.set(null);
    this.selectedYear.set(null);
    this.search(itemName, null, true);
  }

  // --- Ações da Aba "Por Item" ---
  setItemSearchMode(mode: SelectionMode): void {
    this.itemSearchMode.set(mode);
    if (mode === 'single') {
      this.showSaveItemGroup.set(false);
      this.editingItemGroupId.set(null);
    } else if (this.selectedQuery() && !this.selectedGroupItems().length) {
      const exact = this.catalog().find(
        (c) => c.nome.toLowerCase() === this.selectedQuery().toLowerCase(),
      );
      if (exact) {
        this.selectedGroupItems.set([exact.nome]);
      }
    }
  }

  onSelectOption(value: string | null): void {
    this.activeItemGroupId.set(null);
    if (!value) {
      this.selectedQuery.set('');
      this.analysis.set(null);
      return;
    }
    this.selectedYear.set(null);
    this.search(value);
  }

  onSearchCustomTerm(term: string): void {
    const q = term.trim();
    if (!q) return;
    this.activeItemGroupId.set(null);
    this.selectedYear.set(null);
    this.search(q);
  }

  onGroupItemsChange(items: string[] | null): void {
    this.selectedGroupItems.set(items ?? []);
  }

  analyzeSelectedItemGroup(groupLabel?: string, groupId: string | null = null): void {
    const items = this.selectedGroupItems();
    if (!items.length) return;
    this.activeItemGroupId.set(groupId);
    this.selectedYear.set(null);
    const label = groupLabel || items.join(', ');
    this.search(label, null, true, items, groupId);
  }

  selectSavedItemGroup(group: AnalysisGroup): void {
    this.itemSearchMode.set('group');
    this.selectedGroupItems.set([...group.itens]);
    this.activeItemGroupId.set(group.id);
    this.selectedYear.set(null);
    this.showSaveItemGroup.set(false);
    this.editingItemGroupId.set(null);
    this.search(group.nome, null, true, group.itens, group.id);
  }

  openSaveItemGroup(editing?: AnalysisGroup): void {
    if (editing) {
      this.itemSearchMode.set('group');
      this.selectedGroupItems.set([...editing.itens]);
      this.editingItemGroupId.set(editing.id);
      this.itemGroupNameDraft.set(editing.nome);
    } else {
      this.editingItemGroupId.set(null);
      this.itemGroupNameDraft.set('');
    }
    this.showSaveItemGroup.set(true);
  }

  saveItemGroup(): void {
    const nome = this.itemGroupNameDraft().trim();
    const itens = this.selectedGroupItems();
    if (!nome || !itens.length || this.savingItemGroup()) return;

    this.savingItemGroup.set(true);
    const editId = this.editingItemGroupId();
    const req$ = editId
      ? this.api.updateGroup(editId, { nome, itens })
      : this.api.createGroup({ tipo: 'ITEM', nome, itens });

    req$.subscribe({
      next: (saved) => {
        this.savingItemGroup.set(false);
        this.showSaveItemGroup.set(false);
        this.editingItemGroupId.set(null);
        this.loadGroups();
        this.selectSavedItemGroup(saved);
      },
      error: (err) => {
        this.savingItemGroup.set(false);
        const msg = err?.error?.message;
        this.error.set(Array.isArray(msg) ? msg.join(' ') : msg || t('Não foi possível salvar o grupo.'));
      },
    });
  }

  deleteSavedItemGroup(group: AnalysisGroup, event: MouseEvent): void {
    event.stopPropagation();
    this.api.deleteGroup(group.id).subscribe({
      next: () => {
        if (this.activeItemGroupId() === group.id) {
          this.activeItemGroupId.set(null);
        }
        this.loadGroups();
      },
      error: () => {},
    });
  }

  selectYear(year: number | null): void {
    this.selectedYear.set(year);
    const items = this.itemSearchMode() === 'group' ? this.selectedGroupItems() : undefined;
    const groupId = this.activeItemGroupId();
    if (this.selectedQuery() || (items && items.length > 0)) {
      this.search(this.selectedQuery(), year, true, items, groupId);
    }
  }

  setGranularity(g: ItemPeriodGranularity): void {
    this.granularity.set(g);
  }

  search(
    query: string,
    year: number | null = this.selectedYear(),
    updateUrl = true,
    items?: string[],
    groupId: string | null = this.activeItemGroupId(),
  ): void {
    const q = query.trim();
    if (!q && (!items || !items.length) && !groupId) return;

    this.selectedQuery.set(q);
    this.loadingAnalysis.set(true);
    this.error.set(null);

    if (updateUrl) {
      this.syncUrl('item', q);
    }

    this.api.analyzeItem(q, year, items, groupId).subscribe({
      next: (res) => {
        this.analysis.set(res);
        this.granularity.set(res.agrupamentoSugerido);
        this.page.set(1);
        this.loadingAnalysis.set(false);
      },
      error: (err) => {
        this.loadingAnalysis.set(false);
        const msg = err?.error?.message;
        this.error.set(Array.isArray(msg) ? msg.join(' ') : msg || t('Não foi possível carregar as análises.'));
      },
    });
  }

  goToPage(delta: number): void {
    this.page.update((p) => Math.min(this.totalPages(), Math.max(1, p + delta)));
  }

  // --- Ações da Aba "Por Loja" ---
  setStoreSearchMode(mode: SelectionMode): void {
    this.storeSearchMode.set(mode);
    if (mode === 'single') {
      this.showSaveStoreGroup.set(false);
      this.editingStoreGroupId.set(null);
    } else if (this.selectedStoreQuery() && !this.selectedGroupStores().length) {
      const exact = this.storeCatalog().find(
        (c) => c.loja.toLowerCase() === this.selectedStoreQuery().toLowerCase(),
      );
      if (exact) {
        this.selectedGroupStores.set([exact.loja]);
      }
    }
  }

  onSelectStoreOption(value: string | null): void {
    this.activeStoreGroupId.set(null);
    if (!value) {
      this.selectedStoreQuery.set('');
      this.storeAnalysis.set(null);
      return;
    }
    this.selectedStoreYear.set(null);
    this.searchStore(value);
  }

  onSearchCustomStoreTerm(term: string): void {
    const q = term.trim();
    if (!q) return;
    this.activeStoreGroupId.set(null);
    this.selectedStoreYear.set(null);
    this.searchStore(q);
  }

  onGroupStoresChange(stores: string[] | null): void {
    this.selectedGroupStores.set(stores ?? []);
  }

  analyzeSelectedStoreGroup(groupLabel?: string, groupId: string | null = null): void {
    const stores = this.selectedGroupStores();
    if (!stores.length) return;
    this.activeStoreGroupId.set(groupId);
    this.selectedStoreYear.set(null);
    const label = groupLabel || stores.join(', ');
    this.searchStore(label, null, true, stores, groupId);
  }

  selectSavedStoreGroup(group: AnalysisGroup): void {
    this.storeSearchMode.set('group');
    this.selectedGroupStores.set([...group.itens]);
    this.activeStoreGroupId.set(group.id);
    this.selectedStoreYear.set(null);
    this.showSaveStoreGroup.set(false);
    this.editingStoreGroupId.set(null);
    this.searchStore(group.nome, null, true, group.itens, group.id);
  }

  openSaveStoreGroup(editing?: AnalysisGroup): void {
    if (editing) {
      this.storeSearchMode.set('group');
      this.selectedGroupStores.set([...editing.itens]);
      this.editingStoreGroupId.set(editing.id);
      this.storeGroupNameDraft.set(editing.nome);
    } else {
      this.editingStoreGroupId.set(null);
      this.storeGroupNameDraft.set('');
    }
    this.showSaveStoreGroup.set(true);
  }

  saveStoreGroup(): void {
    const nome = this.storeGroupNameDraft().trim();
    const itens = this.selectedGroupStores();
    if (!nome || !itens.length || this.savingStoreGroup()) return;

    this.savingStoreGroup.set(true);
    const editId = this.editingStoreGroupId();
    const req$ = editId
      ? this.api.updateGroup(editId, { nome, itens })
      : this.api.createGroup({ tipo: 'LOJA', nome, itens });

    req$.subscribe({
      next: (saved) => {
        this.savingStoreGroup.set(false);
        this.showSaveStoreGroup.set(false);
        this.editingStoreGroupId.set(null);
        this.loadGroups();
        this.selectSavedStoreGroup(saved);
      },
      error: (err) => {
        this.savingStoreGroup.set(false);
        const msg = err?.error?.message;
        this.storeError.set(
          Array.isArray(msg) ? msg.join(' ') : msg || t('Não foi possível salvar o grupo.'),
        );
      },
    });
  }

  deleteSavedStoreGroup(group: AnalysisGroup, event: MouseEvent): void {
    event.stopPropagation();
    this.api.deleteGroup(group.id).subscribe({
      next: () => {
        if (this.activeStoreGroupId() === group.id) {
          this.activeStoreGroupId.set(null);
        }
        this.loadGroups();
      },
      error: () => {},
    });
  }

  selectStoreYear(year: number | null): void {
    this.selectedStoreYear.set(year);
    const stores = this.storeSearchMode() === 'group' ? this.selectedGroupStores() : undefined;
    const groupId = this.activeStoreGroupId();
    if (this.selectedStoreQuery() || (stores && stores.length > 0)) {
      this.searchStore(this.selectedStoreQuery(), year, true, stores, groupId);
    }
  }

  setStoreGranularity(g: ItemPeriodGranularity): void {
    this.storeGranularity.set(g);
  }

  searchStore(
    query: string,
    year: number | null = this.selectedStoreYear(),
    updateUrl = true,
    stores?: string[],
    groupId: string | null = this.activeStoreGroupId(),
  ): void {
    const q = query.trim();
    if (!q && (!stores || !stores.length) && !groupId) return;

    this.selectedStoreQuery.set(q);
    this.loadingStoreAnalysis.set(true);
    this.storeError.set(null);

    if (updateUrl) {
      this.syncUrl('store', q);
    }

    this.api.analyzeStore(q, year, stores, groupId).subscribe({
      next: (res) => {
        this.storeAnalysis.set(res);
        this.storeGranularity.set(res.agrupamentoSugerido);
        this.storePage.set(1);
        const firstId = res.comprasAgrupadas[0]?.id;
        this.expandedPurchases.set(firstId ? new Set([firstId]) : new Set());
        this.loadingStoreAnalysis.set(false);
      },
      error: (err) => {
        this.loadingStoreAnalysis.set(false);
        const msg = err?.error?.message;
        this.storeError.set(
          Array.isArray(msg) ? msg.join(' ') : msg || t('Não foi possível carregar as análises.'),
        );
      },
    });
  }

  togglePurchaseAccordion(id: string): void {
    const next = new Set(this.expandedPurchases());
    if (next.has(id)) {
      next.delete(id);
    } else {
      next.add(id);
    }
    this.expandedPurchases.set(next);
  }

  isPurchaseExpanded(id: string): boolean {
    return this.expandedPurchases().has(id);
  }

  toggleAllPagePurchases(): void {
    const rows = this.pageStorePurchases();
    const next = new Set(this.expandedPurchases());
    if (this.allPagePurchasesExpanded()) {
      for (const r of rows) next.delete(r.id);
    } else {
      for (const r of rows) next.add(r.id);
    }
    this.expandedPurchases.set(next);
  }

  goToStorePage(delta: number): void {
    this.storePage.update((p) => Math.min(this.totalStorePages(), Math.max(1, p + delta)));
  }

  formatDate(iso: string): string {
    return formatDate(new Date(iso), 'short');
  }

  formatMonthRef(mesRef: string): string {
    const [y, m] = mesRef.split('-');
    return `${m}/${y}`;
  }

  private syncUrl(tab: AnalysisTabMode, q: string): void {
    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { tab, q: q || null },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });
  }
}

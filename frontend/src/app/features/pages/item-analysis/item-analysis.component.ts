import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import { echarts } from '../dashboard/echarts.setup';
import { AnalyticsService } from '../../../core/services/analytics/analytics.service';
import {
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
  readonly selectedQuery = signal<string>('');
  readonly selectedYear = signal<number | null>(null);
  readonly analysis = signal<ItemAnalysisResult | null>(null);
  readonly loadingAnalysis = signal(false);
  readonly error = signal<string | null>(null);
  readonly granularity = signal<ItemPeriodGranularity>('MENSAL');
  readonly page = signal(1);

  // --- Estado da Aba "Por Loja" ---
  readonly storeCatalog = signal<StoreCatalogEntry[]>([]);
  readonly loadingStoreCatalog = signal(true);
  readonly selectedStoreQuery = signal<string>('');
  readonly selectedStoreYear = signal<number | null>(null);
  readonly storeAnalysis = signal<StoreAnalysisResult | null>(null);
  readonly loadingStoreAnalysis = signal(false);
  readonly storeError = signal<string | null>(null);
  readonly storeGranularity = signal<ItemPeriodGranularity>('MENSAL');
  readonly storePage = signal(1);
  readonly expandedPurchases = signal<Set<string>>(new Set());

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

  setTab(tab: AnalysisTabMode): void {
    this.activeTab.set(tab);
    const q = tab === 'store' ? this.selectedStoreQuery() : this.selectedQuery();
    this.syncUrl(tab, q);
  }

  /** Abre diretamente a análise de uma loja (ex.: clicando numa loja dentro da aba Por Item). */
  openStoreAnalysis(storeName: string): void {
    this.activeTab.set('store');
    this.selectedStoreYear.set(null);
    this.searchStore(storeName, null, true);
  }

  /** Abre diretamente a análise de um item (ex.: clicando num item dentro do accordion da loja). */
  openItemAnalysis(itemName: string): void {
    this.activeTab.set('item');
    this.selectedYear.set(null);
    this.search(itemName, null, true);
  }

  // --- Ações da Aba "Por Item" ---
  onSelectOption(value: string | null): void {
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
    this.selectedYear.set(null);
    this.search(q);
  }

  selectYear(year: number | null): void {
    this.selectedYear.set(year);
    if (this.selectedQuery()) {
      this.search(this.selectedQuery(), year);
    }
  }

  setGranularity(g: ItemPeriodGranularity): void {
    this.granularity.set(g);
  }

  search(query: string, year: number | null = this.selectedYear(), updateUrl = true): void {
    const q = query.trim();
    if (!q) return;

    this.selectedQuery.set(q);
    this.loadingAnalysis.set(true);
    this.error.set(null);

    if (updateUrl) {
      this.syncUrl('item', q);
    }

    this.api.analyzeItem(q, year).subscribe({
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
  onSelectStoreOption(value: string | null): void {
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
    this.selectedStoreYear.set(null);
    this.searchStore(q);
  }

  selectStoreYear(year: number | null): void {
    this.selectedStoreYear.set(year);
    if (this.selectedStoreQuery()) {
      this.searchStore(this.selectedStoreQuery(), year);
    }
  }

  setStoreGranularity(g: ItemPeriodGranularity): void {
    this.storeGranularity.set(g);
  }

  searchStore(query: string, year: number | null = this.selectedStoreYear(), updateUrl = true): void {
    const q = query.trim();
    if (!q) return;

    this.selectedStoreQuery.set(q);
    this.loadingStoreAnalysis.set(true);
    this.storeError.set(null);

    if (updateUrl) {
      this.syncUrl('store', q);
    }

    this.api.analyzeStore(q, year).subscribe({
      next: (res) => {
        this.storeAnalysis.set(res);
        this.storeGranularity.set(res.agrupamentoSugerido);
        this.storePage.set(1);
        // Expande automaticamente a compra mais recente para mostrar o funcionamento do accordion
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

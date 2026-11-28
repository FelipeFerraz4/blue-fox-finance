import { Component, OnInit, computed, inject, signal } from '@angular/core';
import { CommonModule } from '@angular/common';
import { FormsModule } from '@angular/forms';
import { ActivatedRoute, Router, RouterModule } from '@angular/router';
import { NgxEchartsDirective, provideEchartsCore } from 'ngx-echarts';
import { echarts } from '../dashboard/echarts.setup';
import { AnalyticsService } from '../../../core/services/analytics/analytics.service';
import {
  ItemAnalysisResult,
  ItemCatalogEntry,
  ItemPeriodBucket,
  ItemPeriodGranularity,
} from '../../../shared/model/types/analytics.model';
import {
  itemPeriodBarOptions,
  itemStoreBarOptions,
  rankedBarHeight,
  setChartTheme,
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

  readonly catalog = signal<ItemCatalogEntry[]>([]);
  readonly loadingCatalog = signal(true);
  readonly selectedQuery = signal<string>('');
  readonly selectedYear = signal<number | null>(null);

  readonly analysis = signal<ItemAnalysisResult | null>(null);
  readonly loadingAnalysis = signal(false);
  readonly error = signal<string | null>(null);

  readonly granularity = signal<ItemPeriodGranularity>('MENSAL');
  readonly page = signal(1);

  private readonly chartTheme = computed(() => {
    const eff = this.theme.effective();
    setChartTheme(eff);
    return eff;
  });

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

  readonly granularityOptions: Array<{ key: ItemPeriodGranularity; label: string }> = [
    { key: 'MENSAL', label: 'Mês' },
    { key: 'BIMESTRAL', label: 'Bimestre' },
    { key: 'TRIMESTRAL', label: 'Trimestre' },
    { key: 'ANUAL', label: 'Ano' },
  ];

  ngOnInit(): void {
    const initialQuery = this.route.snapshot.queryParamMap.get('q')?.trim() ?? '';

    this.api.getItemCatalog().subscribe({
      next: (items) => {
        this.catalog.set(items);
        this.loadingCatalog.set(false);
        const queryToLoad = initialQuery || (items[0]?.nome ?? '');
        if (queryToLoad) {
          this.search(queryToLoad);
        }
      },
      error: () => {
        this.loadingCatalog.set(false);
        if (initialQuery) {
          this.search(initialQuery);
        }
      },
    });
  }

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

  search(query: string, year: number | null = this.selectedYear()): void {
    const q = query.trim();
    if (!q) return;

    this.selectedQuery.set(q);
    this.loadingAnalysis.set(true);
    this.error.set(null);

    this.router.navigate([], {
      relativeTo: this.route,
      queryParams: { q },
      queryParamsHandling: 'merge',
      replaceUrl: true,
    });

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

  formatDate(iso: string): string {
    return formatDate(new Date(iso), 'short');
  }
}


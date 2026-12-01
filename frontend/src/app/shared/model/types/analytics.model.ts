import { ModalidadePagamento } from './payment-method.model';
import { TipoLancamento } from './lancamento.model';

/** compra = mês da data da compra; fatura = mês de vencimento de cada parcela. */
export type AnalyticsBasis = 'compra' | 'fatura';

/** Linha compacta (lançamento ou parcela) usada no filtro cruzado. */
export interface AnalyticsFact {
  id: string;
  lancamentoId: string;
  mes: number;
  data: string;
  valor: number;
  nome: string;
  categoria: string;
  loja: string;
  categoriaLoja: string | null;
  comprador: string;
  meioPagamentoId: string;
  meioPagamento: string;
  modalidade: ModalidadePagamento;
  tipo: TipoLancamento;
  parcela: string | null;
}

export interface FutureCommitments {
  meses: Array<{ mes: string; total: number; porMeio: Record<string, number> }>;
  meiosPagamento: Array<{ id: string; nome: string }>;
  parcelamentosAbertos: Array<{
    lancamentoId: string;
    nome: string;
    loja: string;
    meioPagamento: string;
    valorParcela: number;
    restantes: number;
    totalRestante: number;
    ultimoMes: string;
    proximaParcela: string;
  }>;
  totalFuturo: number;
}

export interface BillsMonthSummary {
  mes: number;
  pago: number;
  pendente: number;
  quantidadePaga: number;
  quantidadePendente: number;
  quantidadeAtrasada: number;
  semValor: number;
}

export interface AnalyticsOverview {
  year: number;
  basis: AnalyticsBasis;
  facts: AnalyticsFact[];
  anoAnterior: number[];
  compromissosFuturos: FutureCommitments;
  contas: BillsMonthSummary[];
}

/** Dimensões que aceitam filtro cruzado (clique num gráfico). */
export type AnalyticsDimension =
  | 'mes'
  | 'categoria'
  | 'meioPagamentoId'
  | 'loja'
  | 'comprador'
  | 'categoriaLoja'
  | 'tipo';

export type AnalyticsFilters = Partial<Record<AnalyticsDimension, string | number>>;

export interface DimensionSlice {
  key: string;
  label: string;
  total: number;
  count: number;
}

export type ItemPeriodGranularity = 'MENSAL' | 'BIMESTRAL' | 'TRIMESTRAL' | 'ANUAL';

export interface ItemCatalogEntry {
  nome: string;
  categoria: string;
  compras: number;
  quantidadeTotal: number;
  gastoTotal: number;
  mediaValorUnitario: number;
  ultimoValorUnitario: number;
  ultimaCompra: string;
}

export interface ItemPeriodBucket {
  chave: string;
  rotulo: string;
  compras: number;
  quantidadeTotal: number;
  valorTotal: number;
  mediaValorUnitario: number;
}

export interface ItemStoreSummary {
  loja: string;
  compras: number;
  quantidadeTotal: number;
  valorTotal: number;
  mediaValorUnitario: number;
  menorValorUnitario: number;
  maiorValorUnitario: number;
}

export interface ItemOccurrenceRow {
  id: string;
  data: string;
  nome: string;
  categoria: string;
  loja: string;
  comprador: string;
  meioPagamento: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
}

export interface ItemAnalysisResult {
  termo: string;
  anoReferencia: number;
  anosDisponiveis: number[];
  encontrado: boolean;
  resumo: {
    vezesCompradoAno: number;
    vezesCompradoTotal: number;
    mediaComprasPorMes: number;
    mediaQuantidadePorCompra: number;
    quantidadeTotal: number;
    mediaValorUnitario: number;
    menorValorUnitario: number;
    maiorValorUnitario: number;
    mediaValorTotal: number;
    gastoTotal: number;
    gastoAno: number;
  };
  agrupamentoSugerido: ItemPeriodGranularity;
  seriesTemporais: {
    mensal: ItemPeriodBucket[];
    bimestral: ItemPeriodBucket[];
    trimestral: ItemPeriodBucket[];
    anual: ItemPeriodBucket[];
  };
  porLoja: ItemStoreSummary[];
  lancamentos: ItemOccurrenceRow[];
  sugestoes: ItemCatalogEntry[];
}

export type AnalysisTabMode = 'item' | 'store';

export type AnalysisGroupType = 'ITEM' | 'LOJA';

export interface AnalysisGroup {
  id: string;
  tipo: AnalysisGroupType;
  nome: string;
  itens: string[];
  createdAt: string;
  updatedAt: string;
}

export interface CreateAnalysisGroupDto {
  tipo: AnalysisGroupType;
  nome: string;
  itens: string[];
}

export interface UpdateAnalysisGroupDto {
  nome?: string;
  itens?: string[];
}

export interface StoreCatalogEntry {
  loja: string;
  categoriaLoja: string | null;
  compras: number;
  totalItens: number;
  gastoTotal: number;
  ticketMedio: number;
  ultimaCompra: string;
}

export interface StorePurchaseInstallment {
  numero: number;
  totalParcelas: number;
  valor: number;
  dataVencimento: string;
  mesReferencia: string;
  pago: boolean;
}

export interface StorePurchaseItem {
  id: string;
  nome: string;
  categoria: string;
  quantidade: number;
  valorUnitario: number;
  valorTotal: number;
}

export interface StorePurchaseGroup {
  id: string;
  data: string;
  loja: string;
  categoriaLoja: string | null;
  comprador: string;
  meioPagamento: string;
  modalidade: ModalidadePagamento;
  tipo: TipoLancamento;
  numeroParcelas: number;
  valorParcela: number;
  parcelasPagas: number;
  quantidadeItens: number;
  quantidadeUnidades: number;
  valorTotal: number;
  itens: StorePurchaseItem[];
  parcelas: StorePurchaseInstallment[];
}

export interface StoreTopItemSummary {
  nome: string;
  categoria: string;
  compras: number;
  quantidadeTotal: number;
  valorTotal: number;
  mediaValorUnitario: number;
}

export interface StorePaymentMethodSummary {
  meioPagamento: string;
  modalidade: ModalidadePagamento;
  compras: number;
  valorTotal: number;
}

export interface StoreAnalysisResult {
  termo: string;
  anoReferencia: number;
  anosDisponiveis: number[];
  encontrado: boolean;
  resumo: {
    vezesCompradoAno: number;
    vezesCompradoTotal: number;
    mediaComprasPorMes: number;
    mediaItensPorCompra: number;
    mediaUnidadesPorCompra: number;
    totalItensLancados: number;
    quantidadeTotalUnidades: number;
    ticketMedioPorCompra: number;
    menorCompra: number;
    maiorCompra: number;
    gastoTotal: number;
    gastoAno: number;
  };
  agrupamentoSugerido: ItemPeriodGranularity;
  seriesTemporais: {
    mensal: ItemPeriodBucket[];
    bimestral: ItemPeriodBucket[];
    trimestral: ItemPeriodBucket[];
    anual: ItemPeriodBucket[];
  };
  principaisItens: StoreTopItemSummary[];
  porMeioPagamento: StorePaymentMethodSummary[];
  comprasAgrupadas: StorePurchaseGroup[];
  sugestoes: StoreCatalogEntry[];
}

import { Injectable } from '@nestjs/common';
import { ModalidadePagamento, TipoLancamento } from '@prisma/client';
import { PrismaService } from '../../prisma/prisma.service';
import { BillsService } from '../bills/bills.service';
import { BillScheduleHelper } from '../../common/helpers/bill-schedule.helper';
import { AnalyticsBasis } from './dto/analytics-query.dto';

/** Linha compacta usada pelo filtro cruzado no cliente. */
export interface AnalyticsFact {
  id: string;
  lancamentoId: string;
  mes: number; // 1-12
  data: Date;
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
  parcela: string | null; // "3/12" na visão de faturas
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
  ultimaCompra: Date;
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
  data: Date;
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

const LANCAMENTO_SELECT = {
  id: true,
  nome: true,
  categoria: true,
  loja: true,
  comprador: true,
  data: true,
  tipo: true,
  valorTotal: true,
  meioPagamentoId: true,
  lojaRel: { select: { categoria: true } },
  meioPagamento: { select: { nome: true, modalidade: true } },
} as const;

const round2 = (n: number) => Number(n.toFixed(2));
const round3 = (n: number) => Number(n.toFixed(3));

/** Remove acentos e normaliza para minúsculas. */
export function normalizeSearchText(text: string): string {
  return (text || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

/** Similaridade por bigramas (Dice coefficient) + bônus por prefixo e palavras em comum. */
function stringSimilarity(queryNorm: string, candidateNorm: string): number {
  if (!queryNorm || !candidateNorm) return 0;
  if (queryNorm === candidateNorm) return 1;
  if (candidateNorm.includes(queryNorm) || queryNorm.includes(candidateNorm)) {
    return 0.85 + 0.1 * (Math.min(queryNorm.length, candidateNorm.length) / Math.max(queryNorm.length, candidateNorm.length));
  }

  const qTokens = queryNorm.split(' ').filter(Boolean);
  const cTokens = candidateNorm.split(' ').filter(Boolean);
  let tokenScore = 0;
  for (const qt of qTokens) {
    for (const ct of cTokens) {
      if (ct === qt) tokenScore += 0.45;
      else if (ct.startsWith(qt) || qt.startsWith(ct)) tokenScore += 0.32;
      else if (qt.length >= 3 && ct.length >= 3 && ct.slice(0, 3) === qt.slice(0, 3)) tokenScore += 0.2;
    }
  }

  const bigrams = (s: string) => {
    const padded = ` ${s} `;
    const list: string[] = [];
    for (let i = 0; i < padded.length - 1; i++) list.push(padded.slice(i, i + 2));
    return list;
  };
  const b1 = bigrams(queryNorm);
  const b2 = bigrams(candidateNorm);
  const used = new Array(b2.length).fill(false);
  let matches = 0;
  for (const bg of b1) {
    const idx = b2.findIndex((other, i) => !used[i] && other === bg);
    if (idx !== -1) {
      used[idx] = true;
      matches++;
    }
  }
  const dice = b1.length + b2.length > 0 ? (2 * matches) / (b1.length + b2.length) : 0;
  return Math.min(0.99, dice * 0.65 + Math.min(0.5, tokenScore));
}

@Injectable()
export class AnalyticsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly billsService: BillsService,
  ) {}

  async getOverview(userId: string, year: number, basis: AnalyticsBasis) {
    const [facts, anoAnterior, compromissosFuturos, contas] = await Promise.all([
      basis === 'fatura' ? this.installmentFacts(userId, year) : this.purchaseFacts(userId, year),
      this.monthlyTotals(userId, year - 1, basis),
      this.futureCommitments(userId),
      this.billsService.getYearSummary(userId, year),
    ]);

    return { year, basis, facts, anoAnterior, compromissosFuturos, contas };
  }

  /**
   * Catálogo de itens distintos já comprados pelo usuário, ordenados por frequência
   * de compra (mais comprados primeiro). Alimenta o seletor de busca e sugestões.
   */
  async getItemCatalog(userId: string): Promise<ItemCatalogEntry[]> {
    const rows = await this.prisma.lancamento.findMany({
      where: { userId },
      select: {
        nome: true,
        categoria: true,
        data: true,
        quantidade: true,
        valorUnitario: true,
        valorTotal: true,
      },
      orderBy: { data: 'desc' },
    });

    const groups = new Map<
      string,
      {
        nome: string;
        categoria: string;
        compras: number;
        quantidadeTotal: number;
        gastoTotal: number;
        somaUnitario: number;
        ultimoValorUnitario: number;
        ultimaCompra: Date;
      }
    >();

    for (const r of rows) {
      const key = normalizeSearchText(r.nome);
      if (!key) continue;
      const qty = Number(r.quantidade);
      const unit = Number(r.valorUnitario);
      const total = Number(r.valorTotal);
      const existing = groups.get(key);
      if (!existing) {
        groups.set(key, {
          nome: r.nome.trim(),
          categoria: r.categoria,
          compras: 1,
          quantidadeTotal: qty,
          gastoTotal: total,
          somaUnitario: unit,
          ultimoValorUnitario: unit,
          ultimaCompra: r.data,
        });
      } else {
        existing.compras += 1;
        existing.quantidadeTotal += qty;
        existing.gastoTotal += total;
        existing.somaUnitario += unit;
      }
    }

    return [...groups.values()]
      .map((g) => ({
        nome: g.nome,
        categoria: g.categoria,
        compras: g.compras,
        quantidadeTotal: round3(g.quantidadeTotal),
        gastoTotal: round2(g.gastoTotal),
        mediaValorUnitario: round2(g.somaUnitario / g.compras),
        ultimoValorUnitario: round2(g.ultimoValorUnitario),
        ultimaCompra: g.ultimaCompra,
      }))
      .sort((a, b) => b.compras - a.compras || b.ultimaCompra.getTime() - a.ultimaCompra.getTime());
  }

  /**
   * Busca e analisa o histórico de lançamentos de um item (ex.: "banana prata").
   * Quando nenhum lançamento é encontrado, retorna os 5 itens mais semelhantes em `sugestoes`.
   */
  async analyzeItem(userId: string, rawQuery: string, requestedYear?: number): Promise<ItemAnalysisResult> {
    const currentMonth = BillScheduleHelper.currentMonth();
    const currentYear = Number(currentMonth.slice(0, 4));
    const currentMonthNum = Number(currentMonth.slice(5, 7));

    const [allRows, catalog] = await Promise.all([
      this.prisma.lancamento.findMany({
        where: { userId },
        select: {
          id: true,
          nome: true,
          categoria: true,
          loja: true,
          comprador: true,
          data: true,
          quantidade: true,
          valorUnitario: true,
          valorTotal: true,
          meioPagamento: { select: { nome: true } },
        },
        orderBy: { data: 'desc' },
      }),
      this.getItemCatalog(userId),
    ]);

    const termo = rawQuery.trim();
    const qNorm = normalizeSearchText(termo);
    const qTokens = qNorm.split(' ').filter(Boolean);

    // 1. Filtra lançamentos que contenham o termo completo ou todas as palavras do termo
    let matchedRows = qNorm
      ? allRows.filter((r) => {
          const nameNorm = normalizeSearchText(r.nome);
          if (nameNorm.includes(qNorm)) return true;
          return qTokens.length > 0 && qTokens.every((tok) => nameNorm.includes(tok));
        })
      : [];

    // 2. Exemplo "banana prata" -> se não houver "banana prata" exata, mas houver "banana"
    //    (quando o termo tem >= 2 palavras e alguma palavra principal de >= 4 letras bate)
    if (matchedRows.length === 0 && qTokens.length > 1) {
      const mainTokens = qTokens.filter((tok) => tok.length >= 4);
      if (mainTokens.length > 0) {
        matchedRows = allRows.filter((r) => {
          const nameNorm = normalizeSearchText(r.nome);
          const itemTokens = nameNorm.split(' ');
          return mainTokens.some((tok) => itemTokens.includes(tok));
        });
      }
    }

    const availableYearsSet = new Set<number>();
    for (const r of matchedRows) {
      availableYearsSet.add(r.data.getUTCFullYear());
    }
    const anosDisponiveis = [...availableYearsSet].sort((a, b) => b - a);
    const anoReferencia =
      requestedYear ??
      (anosDisponiveis.includes(currentYear) ? currentYear : (anosDisponiveis[0] ?? currentYear));

    // Recomenda os 5 itens mais semelhantes caso não encontre (ou como relacionados)
    const sugestoes = qNorm
      ? catalog
          .map((item) => ({ item, score: stringSimilarity(qNorm, normalizeSearchText(item.nome)) }))
          .sort((a, b) => b.score - a.score || b.item.compras - a.item.compras)
          .slice(0, 5)
          .map((s) => s.item)
      : catalog.slice(0, 5);

    if (matchedRows.length === 0) {
      return {
        termo,
        anoReferencia,
        anosDisponiveis: [currentYear],
        encontrado: false,
        resumo: {
          vezesCompradoAno: 0,
          vezesCompradoTotal: 0,
          mediaComprasPorMes: 0,
          mediaQuantidadePorCompra: 0,
          quantidadeTotal: 0,
          mediaValorUnitario: 0,
          menorValorUnitario: 0,
          maiorValorUnitario: 0,
          mediaValorTotal: 0,
          gastoTotal: 0,
          gastoAno: 0,
        },
        agrupamentoSugerido: 'MENSAL',
        seriesTemporais: { mensal: [], bimestral: [], trimestral: [], anual: [] },
        porLoja: [],
        lancamentos: [],
        sugestoes,
      };
    }

    // Lançamentos do ano selecionado (e do histórico completo)
    const rowsOfYear = matchedRows.filter((r) => r.data.getUTCFullYear() === anoReferencia);
    const activeRows = requestedYear ? rowsOfYear : matchedRows;

    const vezesCompradoAno = rowsOfYear.length;
    const vezesCompradoTotal = matchedRows.length;
    const gastoAno = round2(rowsOfYear.reduce((acc, r) => acc + Number(r.valorTotal), 0));

    // Média por mês no ano de referência (divide pelos meses decorridos se for o ano atual, ou 12 em anos passados)
    const monthsInRefYear = anoReferencia === currentYear ? Math.max(1, currentMonthNum) : 12;
    const mediaComprasPorMes = round2(vezesCompradoAno / monthsInRefYear);

    const countBase = activeRows.length || 1;
    const quantidadeTotal = round3(activeRows.reduce((acc, r) => acc + Number(r.quantidade), 0));
    const gastoTotal = round2(activeRows.reduce((acc, r) => acc + Number(r.valorTotal), 0));
    const unitValues = activeRows.map((r) => Number(r.valorUnitario));
    const somaUnit = unitValues.reduce((acc, v) => acc + v, 0);

    const mediaQuantidadePorCompra = round3(quantidadeTotal / countBase);
    const mediaValorUnitario = round2(somaUnit / countBase);
    const menorValorUnitario = unitValues.length ? round2(Math.min(...unitValues)) : 0;
    const maiorValorUnitario = unitValues.length ? round2(Math.max(...unitValues)) : 0;
    const mediaValorTotal = round2(gastoTotal / countBase);

    // Séries temporais: Mensal (12), Bimestral (6), Trimestral (4) do ano de referência + Anual (histórico)
    const buildBuckets = (
      count: number,
      keyFn: (i: number) => { chave: string; rotulo: string },
      bucketIndexFn: (monthZeroBased: number) => number,
    ): ItemPeriodBucket[] => {
      const raw = Array.from({ length: count }, (_, i) => ({
        ...keyFn(i),
        compras: 0,
        quantidadeTotal: 0,
        valorTotal: 0,
        somaUnit: 0,
      }));
      for (const r of rowsOfYear) {
        const idx = bucketIndexFn(r.data.getUTCMonth());
        const b = raw[idx];
        if (!b) continue;
        b.compras += 1;
        b.quantidadeTotal += Number(r.quantidade);
        b.valorTotal += Number(r.valorTotal);
        b.somaUnit += Number(r.valorUnitario);
      }
      return raw.map((b) => ({
        chave: b.chave,
        rotulo: b.rotulo,
        compras: b.compras,
        quantidadeTotal: round3(b.quantidadeTotal),
        valorTotal: round2(b.valorTotal),
        mediaValorUnitario: b.compras > 0 ? round2(b.somaUnit / b.compras) : 0,
      }));
    };

    const MONTH_SHORT = ['Jan', 'Fev', 'Mar', 'Abr', 'Mai', 'Jun', 'Jul', 'Ago', 'Set', 'Out', 'Nov', 'Dez'];
    const mensal = buildBuckets(
      12,
      (i) => ({ chave: `${anoReferencia}-${String(i + 1).padStart(2, '0')}`, rotulo: MONTH_SHORT[i] }),
      (m) => m,
    );
    const bimestral = buildBuckets(
      6,
      (i) => ({ chave: `B${i + 1}`, rotulo: `${i + 1}º Bim` }),
      (m) => Math.floor(m / 2),
    );
    const trimestral = buildBuckets(
      4,
      (i) => ({ chave: `T${i + 1}`, rotulo: `${i + 1}º Tri` }),
      (m) => Math.floor(m / 3),
    );

    const byYearMap = new Map<number, { compras: number; quantidadeTotal: number; valorTotal: number; somaUnit: number }>();
    for (const r of matchedRows) {
      const y = r.data.getUTCFullYear();
      const cur = byYearMap.get(y) ?? { compras: 0, quantidadeTotal: 0, valorTotal: 0, somaUnit: 0 };
      cur.compras += 1;
      cur.quantidadeTotal += Number(r.quantidade);
      cur.valorTotal += Number(r.valorTotal);
      cur.somaUnit += Number(r.valorUnitario);
      byYearMap.set(y, cur);
    }
    const anual: ItemPeriodBucket[] = [...byYearMap.entries()]
      .sort((a, b) => a[0] - b[0])
      .map(([y, b]) => ({
        chave: String(y),
        rotulo: String(y),
        compras: b.compras,
        quantidadeTotal: round3(b.quantidadeTotal),
        valorTotal: round2(b.valorTotal),
        mediaValorUnitario: b.compras > 0 ? round2(b.somaUnit / b.compras) : 0,
      }));

    // Escolha automática da granularidade dependendo da distribuição dos lançamentos
    const activeMonthsInYear = mensal.filter((m) => m.compras > 0).length;
    let agrupamentoSugerido: ItemPeriodGranularity = 'MENSAL';
    if (!requestedYear && anosDisponiveis.length >= 2 && activeMonthsInYear <= 1) {
      agrupamentoSugerido = 'ANUAL';
    } else if (activeMonthsInYear >= 4) {
      agrupamentoSugerido = 'MENSAL';
    } else if (activeMonthsInYear === 3) {
      agrupamentoSugerido = 'TRIMESTRAL';
    } else if (activeMonthsInYear === 2) {
      agrupamentoSugerido = 'BIMESTRAL';
    } else if (anosDisponiveis.length > 1) {
      agrupamentoSugerido = 'ANUAL';
    }

    // Agrupamento por Loja
    const storesMap = new Map<
      string,
      {
        loja: string;
        compras: number;
        quantidadeTotal: number;
        valorTotal: number;
        somaUnit: number;
        minUnit: number;
        maxUnit: number;
      }
    >();
    for (const r of activeRows) {
      const unit = Number(r.valorUnitario);
      const cur = storesMap.get(r.loja);
      if (!cur) {
        storesMap.set(r.loja, {
          loja: r.loja,
          compras: 1,
          quantidadeTotal: Number(r.quantidade),
          valorTotal: Number(r.valorTotal),
          somaUnit: unit,
          minUnit: unit,
          maxUnit: unit,
        });
      } else {
        cur.compras += 1;
        cur.quantidadeTotal += Number(r.quantidade);
        cur.valorTotal += Number(r.valorTotal);
        cur.somaUnit += unit;
        if (unit < cur.minUnit) cur.minUnit = unit;
        if (unit > cur.maxUnit) cur.maxUnit = unit;
      }
    }

    const porLoja: ItemStoreSummary[] = [...storesMap.values()]
      .map((s) => ({
        loja: s.loja,
        compras: s.compras,
        quantidadeTotal: round3(s.quantidadeTotal),
        valorTotal: round2(s.valorTotal),
        mediaValorUnitario: round2(s.somaUnit / s.compras),
        menorValorUnitario: round2(s.minUnit),
        maiorValorUnitario: round2(s.maxUnit),
      }))
      .sort((a, b) => b.valorTotal - a.valorTotal || b.compras - a.compras);

    const lancamentos: ItemOccurrenceRow[] = activeRows.map((r) => ({
      id: r.id,
      data: r.data,
      nome: r.nome,
      categoria: r.categoria,
      loja: r.loja,
      comprador: r.comprador,
      meioPagamento: r.meioPagamento.nome,
      quantidade: Number(r.quantidade),
      valorUnitario: Number(r.valorUnitario),
      valorTotal: Number(r.valorTotal),
    }));

    return {
      termo,
      anoReferencia,
      anosDisponiveis: anosDisponiveis.length ? anosDisponiveis : [currentYear],
      encontrado: true,
      resumo: {
        vezesCompradoAno,
        vezesCompradoTotal,
        mediaComprasPorMes,
        mediaQuantidadePorCompra,
        quantidadeTotal,
        mediaValorUnitario,
        menorValorUnitario,
        maiorValorUnitario,
        mediaValorTotal,
        gastoTotal,
        gastoAno,
      },
      agrupamentoSugerido,
      seriesTemporais: {
        mensal,
        bimestral,
        trimestral,
        anual,
      },
      porLoja,
      lancamentos,
      sugestoes,
    };
  }

  /** Visão "Compras": um lançamento inteiro no mês da data da compra. */
  private async purchaseFacts(userId: string, year: number): Promise<AnalyticsFact[]> {
    const lancamentos = await this.prisma.lancamento.findMany({
      where: { userId, data: this.yearRange(year) },
      select: LANCAMENTO_SELECT,
      orderBy: { data: 'desc' },
    });

    return lancamentos.map((l) => ({
      id: l.id,
      lancamentoId: l.id,
      // Datas são gravadas como meia-noite UTC (YYYY-MM-DD): o mês vem em UTC
      mes: l.data.getUTCMonth() + 1,
      data: l.data,
      valor: Number(l.valorTotal),
      nome: l.nome,
      categoria: l.categoria,
      loja: l.loja,
      categoriaLoja: l.lojaRel?.categoria ?? null,
      comprador: l.comprador,
      meioPagamentoId: l.meioPagamentoId,
      meioPagamento: l.meioPagamento.nome,
      modalidade: l.meioPagamento.modalidade,
      tipo: l.tipo,
      parcela: null,
    }));
  }

  /** Visão "Faturas": cada parcela no mês em que vence. */
  private async installmentFacts(userId: string, year: number): Promise<AnalyticsFact[]> {
    const parcelas = await this.prisma.parcela.findMany({
      where: { mesReferencia: { startsWith: `${year}-` }, lancamento: { userId } },
      select: {
        id: true,
        valor: true,
        numero: true,
        totalParcelas: true,
        mesReferencia: true,
        lancamento: { select: LANCAMENTO_SELECT },
      },
      orderBy: [{ mesReferencia: 'desc' }, { dataVencimento: 'desc' }],
    });

    return parcelas.map((p) => {
      const l = p.lancamento;
      return {
        id: p.id,
        lancamentoId: l.id,
        mes: Number(p.mesReferencia.slice(5, 7)),
        data: l.data,
        valor: Number(p.valor),
        nome: l.nome,
        categoria: l.categoria,
        loja: l.loja,
        categoriaLoja: l.lojaRel?.categoria ?? null,
        comprador: l.comprador,
        meioPagamentoId: l.meioPagamentoId,
        meioPagamento: l.meioPagamento.nome,
        modalidade: l.meioPagamento.modalidade,
        tipo: l.tipo,
        parcela: p.totalParcelas > 1 ? `${p.numero}/${p.totalParcelas}` : null,
      };
    });
  }

  /** Total por mês (índice 0 = janeiro) na mesma visão, para o comparativo. */
  private async monthlyTotals(userId: string, year: number, basis: AnalyticsBasis): Promise<number[]> {
    const totals = Array<number>(12).fill(0);

    if (basis === 'fatura') {
      const parcelas = await this.prisma.parcela.findMany({
        where: { mesReferencia: { startsWith: `${year}-` }, lancamento: { userId } },
        select: { valor: true, mesReferencia: true },
      });
      for (const p of parcelas) {
        totals[Number(p.mesReferencia.slice(5, 7)) - 1] += Number(p.valor);
      }
    } else {
      const lancamentos = await this.prisma.lancamento.findMany({
        where: { userId, data: this.yearRange(year) },
        select: { valorTotal: true, data: true },
      });
      for (const l of lancamentos) {
        totals[l.data.getUTCMonth()] += Number(l.valorTotal);
      }
    }

    return totals.map(round2);
  }

  /**
   * Parcelas ainda não pagas dos próximos 12 meses (a partir do mês atual), por mês e por
   * meio de pagamento, e os parcelamentos que continuam em aberto.
   */
  private async futureCommitments(userId: string) {
    const fromMonth = BillScheduleHelper.currentMonth();
    const months = BillScheduleHelper.monthRange(fromMonth, BillScheduleHelper.addMonths(fromMonth, 11));

    const parcelas = await this.prisma.parcela.findMany({
      where: { pago: false, mesReferencia: { gte: fromMonth }, lancamento: { userId } },
      select: {
        valor: true,
        numero: true,
        totalParcelas: true,
        mesReferencia: true,
        lancamento: {
          select: {
            id: true,
            nome: true,
            loja: true,
            tipo: true,
            meioPagamentoId: true,
            meioPagamento: { select: { nome: true } },
          },
        },
      },
      orderBy: { mesReferencia: 'asc' },
    });

    const porMes = months.map((mes) => ({ mes, total: 0, porMeio: {} as Record<string, number> }));
    const meios = new Map<string, string>();
    const abertos = new Map<
      string,
      { lancamentoId: string; nome: string; loja: string; meioPagamento: string; valorParcela: number; restantes: number; totalRestante: number; ultimoMes: string; proximaParcela: string }
    >();

    for (const p of parcelas) {
      const l = p.lancamento;
      const valor = Number(p.valor);
      meios.set(l.meioPagamentoId, l.meioPagamento.nome);

      const bucket = porMes.find((m) => m.mes === p.mesReferencia);
      if (bucket) {
        bucket.total += valor;
        bucket.porMeio[l.meioPagamentoId] = (bucket.porMeio[l.meioPagamentoId] ?? 0) + valor;
      }

      if (l.tipo === TipoLancamento.PARCELADO) {
        const item = abertos.get(l.id) ?? {
          lancamentoId: l.id,
          nome: l.nome,
          loja: l.loja,
          meioPagamento: l.meioPagamento.nome,
          valorParcela: valor,
          restantes: 0,
          totalRestante: 0,
          ultimoMes: p.mesReferencia,
          proximaParcela: `${p.numero}/${p.totalParcelas}`,
        };
        item.restantes += 1;
        item.totalRestante += valor;
        if (p.mesReferencia > item.ultimoMes) item.ultimoMes = p.mesReferencia;
        abertos.set(l.id, item);
      }
    }

    return {
      meses: porMes.map((m) => ({
        mes: m.mes,
        total: round2(m.total),
        porMeio: Object.fromEntries(Object.entries(m.porMeio).map(([k, v]) => [k, round2(v)])),
      })),
      meiosPagamento: [...meios].map(([id, nome]) => ({ id, nome })),
      parcelamentosAbertos: [...abertos.values()]
        .map((a) => ({ ...a, totalRestante: round2(a.totalRestante) }))
        .sort((a, b) => b.ultimoMes.localeCompare(a.ultimoMes) || b.totalRestante - a.totalRestante),
      totalFuturo: round2(parcelas.reduce((acc, p) => acc + Number(p.valor), 0)),
    };
  }

  private yearRange(year: number) {
    return { gte: new Date(Date.UTC(year, 0, 1)), lt: new Date(Date.UTC(year + 1, 0, 1)) };
  }
}

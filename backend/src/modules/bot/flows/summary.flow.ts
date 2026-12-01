import { Injectable } from '@nestjs/common';
import { TipoLancamento } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { BillOccurrenceView, BillsService } from '../../bills/bills.service';
import { AnalyticsService } from '../../analytics/analytics.service';
import { BillScheduleHelper } from '../../../common/helpers/bill-schedule.helper';
import { BotLinkService } from '../bot-link.service';
import { BotFormat as F } from '../bot-format';
import { BotButton, BotReply, BotUser, ConversationState } from '../bot.types';
import { BillsFlow } from './bills.flow';
import { t } from '../../../common/i18n/translate';

type FutureInstallment = {
  valor: unknown;
  mesReferencia: string;
  lancamento: { id: string; tipo: TipoLancamento; meioPagamento: { id: string; nome: string } };
};

/**
 * Contas de um mês:
 * - `allItems`: todas as contas do mês (contas fixas/variáveis + faturas de cartão), usadas na visão do mês atual.
 * - `fixedItems`: apenas contas não vinculadas a cartão (usadas na soma dos meses futuros para não duplicar com as parcelas).
 * - `cardByMethodId`: faturas de cartão indexadas por `meioPagamentoId` (para exibir vencimento e status nos meses futuros).
 */
type MonthBills = {
  allItems: BillOccurrenceView[];
  fixedItems: BillOccurrenceView[];
  cardByMethodId: Map<string, BillOccurrenceView>;
  fixedTotal: number;
  fixedVariable: number;
};

const MAX_LISTED_BILLS = 6;
const MAX_AMOUNT_BUTTONS = 6;

/**
 * `/resumo`: gastos do mês pelo mês do pagamento (mesma visão do Dashboard:
 * cada parcela conta no mês em que é paga), as contas fixas do mês e os gastos
 * futuros: próximo mês (parcelas por meio de pagamento + contas fixas), os dois
 * seguintes e o total de parcelas não pagas a partir do próximo mês.
 */
@Injectable()
export class SummaryFlow {
  constructor(
    private readonly prisma: PrismaService,
    private readonly bills: BillsService,
    private readonly analytics: AnalyticsService,
    private readonly link: BotLinkService,
  ) {}

  // ---------------------------------------------------------------------------
  // Busca e Análise por Item (/buscar ou /analise)
  // ---------------------------------------------------------------------------

  async startItemSearch(u: BotUser, args: string): Promise<BotReply[]> {
    const query = args.trim();
    if (query) {
      return this.searchItem(u, query);
    }

    const [catalog, groups] = await Promise.all([
      this.analytics.getItemCatalog(u.userId),
      this.analytics.listGroups(u.userId, 'ITEM'),
    ]);
    if (!catalog.length && !groups.length) {
      return [{ text: t('Você ainda não tem lançamentos.') }];
    }

    const groupNames = groups.slice(0, 4).map((g) => g.nome);
    const topItems = catalog.slice(0, 5);
    const allSuggestions = [...groupNames, ...topItems.map((it) => it.nome)];

    const nonce = F.nonce();
    await this.link.setState(u.canal, u.externalUserId, {
      flow: 'buscar-item',
      nonce,
      suggestions: allSuggestions,
    });

    const buttons: BotButton[][] = [
      ...groups.slice(0, 4).map((g, idx) => [
        {
          label: F.label(`📦 ${t('Grupo')}: ${g.nome} (${g.itens.length})`, 38),
          data: `s:${nonce}:sug:${idx}`,
        },
      ]),
      ...topItems.map((it, idx) => [
        {
          label: F.label(`🔎 ${it.nome} (${it.compras}x)`, 38),
          data: `s:${nonce}:sug:${groupNames.length + idx}`,
        },
      ]),
      [{ label: t('❌ Cancelar'), data: `s:${nonce}:cancel` }],
    ];

    return [
      {
        text: `${t('🔍 <b>Busca e análise de item</b>')}\n${t('Digite o nome do item ou grupo (ex.: <code>banana</code>) ou toque numa das opções abaixo:')}`,
        buttons,
      },
    ];
  }

  async onItemSearchText(
    u: BotUser,
    state: Extract<ConversationState, { flow: 'buscar-item' }>,
    text: string,
  ): Promise<BotReply[]> {
    const query = text.trim();
    if (!query) {
      return this.startItemSearch(u, '');
    }
    await this.link.clearState(u.canal, u.externalUserId);
    return this.searchItem(u, query);
  }

  async onItemSearchCallback(
    u: BotUser,
    state: ConversationState | null,
    nonce: string,
    action: string,
    arg?: string,
  ): Promise<BotReply[]> {
    if (action === 'ask') {
      return this.startItemSearch(u, '');
    }
    if (!state || state.flow !== 'buscar-item' || state.nonce !== nonce) {
      return [{ text: t('Esse botão expirou. Use /buscar para pesquisar novamente.') }];
    }
    if (action === 'cancel') {
      await this.link.clearState(u.canal, u.externalUserId);
      return [{ text: t('Ok, cancelado.') }];
    }
    if (action === 'sug') {
      const idx = Number(arg);
      const chosen = state.suggestions?.[idx];
      if (!chosen) return [{ text: t('Opção inválida.') }];
      await this.link.clearState(u.canal, u.externalUserId);
      return this.searchItem(u, chosen);
    }
    return [{ text: t('Opção inválida.') }];
  }

  async searchItem(u: BotUser, query: string): Promise<BotReply[]> {
    const matchedGroup = await this.analytics.findGroupByName(u.userId, 'ITEM', query);
    const result = matchedGroup
      ? await this.analytics.analyzeItem(u.userId, matchedGroup.nome, undefined, matchedGroup.itens)
      : await this.analytics.analyzeItem(u.userId, query);

    if (!result.encontrado) {
      if (!result.sugestoes.length) {
        return [{ text: t('Você ainda não tem lançamentos.') }];
      }

      const nonce = F.nonce();
      await this.link.setState(u.canal, u.externalUserId, {
        flow: 'buscar-item',
        nonce,
        suggestions: result.sugestoes.map((s) => s.nome),
      });

      const buttons: BotButton[][] = [
        ...result.sugestoes.map((s, idx) => [
          {
            label: F.label(`🔎 ${s.nome} (${s.compras}x · ${F.brl(s.mediaValorUnitario)})`, 40),
            data: `s:${nonce}:sug:${idx}`,
          },
        ]),
        [{ label: t('❌ Cancelar'), data: `s:${nonce}:cancel` }],
      ];

      return [
        {
          text: [
            t('🔎 Não encontrei lançamentos para <b>{termo}</b>.', { termo: F.esc(result.termo) }),
            '',
            t('<i>Opções mais semelhantes encontradas no seu histórico (toque em uma ou digite outro nome):</i>'),
          ].join('\n'),
          buttons,
        },
      ];
    }

    const r = result.resumo;
    const headerTitle = matchedGroup
      ? `📦 <b>${t('Grupo')}: ${F.esc(matchedGroup.nome)}</b> <i>(${matchedGroup.itens.length})</i>`
      : `🔍 <b>${F.esc(result.termo)}</b>`;
    const lines: string[] = [
      headerTitle,
      '',
      `📦 ${t('Compras em {ano}: <b>{anoQtd}x</b> ({total}x no total)', { ano: result.anoReferencia, anoQtd: r.vezesCompradoAno, total: r.vezesCompradoTotal })}`,
      `📅 ${t('Média por mês ({ano}): <b>{media}/mês</b>', { ano: result.anoReferencia, media: F.quantity(r.mediaComprasPorMes) })}`,
      `⚖️ ${t('Média de qtd. por compra: <b>{qtd}</b>', { qtd: F.quantity(r.mediaQuantidadePorCompra) })}`,
      `🏷️ ${t('Média valor unitário: <b>{media}</b> (mín. {min} · máx. {max})', { media: F.brl(r.mediaValorUnitario), min: F.brl(r.menorValorUnitario), max: F.brl(r.maiorValorUnitario) })}`,
      `💰 ${t('Média valor total: <b>{media}</b> (total: <b>{total}</b>)', { media: F.brl(r.mediaValorTotal), total: F.brl(r.gastoTotal) })}`,
    ];

    if (result.porLoja.length > 0) {
      lines.push('', `🏪 <b>${t('Por loja')}</b>`);
      for (const s of result.porLoja.slice(0, 5)) {
        lines.push(
          `• <b>${F.esc(s.loja)}</b>: ${s.compras}x · ${t('unit. médio')} ${F.brl(s.mediaValorUnitario)} · ${F.brl(s.valorTotal)}`,
        );
      }
    }

    const maxRows = 12;
    lines.push('', `🧾 <b>${t('Lançamentos encontrados')} (${result.lancamentos.length})</b>`);
    for (const [idx, l] of result.lancamentos.slice(0, maxRows).entries()) {
      lines.push(
        `${idx + 1}. ${F.date(l.data)} · <b>${F.esc(l.nome)}</b> · ${F.esc(l.loja)}\n    ${F.quantity(l.quantidade)} × ${F.brl(l.valorUnitario)} = <b>${F.brl(l.valorTotal)}</b>`,
      );
    }
    if (result.lancamentos.length > maxRows) {
      lines.push(`<i>${t('e mais {n} lançamento(s)...', { n: result.lancamentos.length - maxRows })}</i>`);
    }

    return [
      {
        text: lines.join('\n'),
        buttons: [
          [
            { label: t('🔍 Buscar outro item'), data: 's::ask' },
            { label: t('🏪 Buscar loja'), data: 'l::ask' },
          ],
        ],
      },
    ];
  }

  // ---------------------------------------------------------------------------
  // Busca e Análise por Loja (/loja ou /buscarloja)
  // ---------------------------------------------------------------------------

  async startStoreSearch(u: BotUser, args: string): Promise<BotReply[]> {
    const query = args.trim();
    if (query) {
      return this.searchStore(u, query);
    }

    const [catalog, groups] = await Promise.all([
      this.analytics.getStoreCatalog(u.userId),
      this.analytics.listGroups(u.userId, 'LOJA'),
    ]);
    if (!catalog.length && !groups.length) {
      return [{ text: t('Você ainda não tem lançamentos.') }];
    }

    const groupNames = groups.slice(0, 4).map((g) => g.nome);
    const topStores = catalog.slice(0, 5);
    const allSuggestions = [...groupNames, ...topStores.map((st) => st.loja)];

    const nonce = F.nonce();
    await this.link.setState(u.canal, u.externalUserId, {
      flow: 'buscar-loja',
      nonce,
      suggestions: allSuggestions,
    });

    const buttons: BotButton[][] = [
      ...groups.slice(0, 4).map((g, idx) => [
        {
          label: F.label(`🗂 ${t('Grupo')}: ${g.nome} (${g.itens.length})`, 40),
          data: `l:${nonce}:sug:${idx}`,
        },
      ]),
      ...topStores.map((st, idx) => [
        {
          label: F.label(`🏪 ${st.loja} (${st.compras}x · ${F.brl(st.gastoTotal)})`, 40),
          data: `l:${nonce}:sug:${groupNames.length + idx}`,
        },
      ]),
      [{ label: t('❌ Cancelar'), data: `l:${nonce}:cancel` }],
    ];

    return [
      {
        text: `${t('🏪 <b>Busca e análise de loja</b>')}\n${t('Digite o nome da loja ou grupo para ver o resumo, compras agrupadas, itens e parcelas ou toque numa das opções abaixo:')}`,
        buttons,
      },
    ];
  }

  async onStoreSearchText(
    u: BotUser,
    state: Extract<ConversationState, { flow: 'buscar-loja' }>,
    text: string,
  ): Promise<BotReply[]> {
    const query = text.trim();
    if (!query) {
      return this.startStoreSearch(u, '');
    }
    await this.link.clearState(u.canal, u.externalUserId);
    return this.searchStore(u, query);
  }

  async onStoreSearchCallback(
    u: BotUser,
    state: ConversationState | null,
    nonce: string,
    action: string,
    arg?: string,
  ): Promise<BotReply[]> {
    if (action === 'ask') {
      return this.startStoreSearch(u, '');
    }
    if (!state || state.flow !== 'buscar-loja' || state.nonce !== nonce) {
      return [{ text: t('Esse botão expirou. Use /loja para pesquisar novamente.') }];
    }
    if (action === 'cancel') {
      await this.link.clearState(u.canal, u.externalUserId);
      return [{ text: t('Ok, cancelado.') }];
    }
    if (action === 'sug') {
      const idx = Number(arg);
      const chosen = state.suggestions?.[idx];
      if (!chosen) return [{ text: t('Opção inválida.') }];
      await this.link.clearState(u.canal, u.externalUserId);
      return this.searchStore(u, chosen);
    }
    return [{ text: t('Opção inválida.') }];
  }

  async searchStore(u: BotUser, query: string): Promise<BotReply[]> {
    const matchedGroup = await this.analytics.findGroupByName(u.userId, 'LOJA', query);
    const result = matchedGroup
      ? await this.analytics.analyzeStore(u.userId, matchedGroup.nome, undefined, matchedGroup.itens)
      : await this.analytics.analyzeStore(u.userId, query);

    if (!result.encontrado) {
      if (!result.sugestoes.length) {
        return [{ text: t('Você ainda não tem lançamentos.') }];
      }

      const nonce = F.nonce();
      await this.link.setState(u.canal, u.externalUserId, {
        flow: 'buscar-loja',
        nonce,
        suggestions: result.sugestoes.map((s) => s.loja),
      });

      const buttons: BotButton[][] = [
        ...result.sugestoes.map((s, idx) => [
          {
            label: F.label(`🏪 ${s.loja} (${s.compras}x · ${F.brl(s.gastoTotal)})`, 40),
            data: `l:${nonce}:sug:${idx}`,
          },
        ]),
        [{ label: t('❌ Cancelar'), data: `l:${nonce}:cancel` }],
      ];

      return [
        {
          text: [
            t('🔎 Não encontrei compras para a loja <b>{termo}</b>.', { termo: F.esc(result.termo) }),
            '',
            t('<i>Lojas mais semelhantes encontradas no seu histórico (toque em uma ou digite outro nome):</i>'),
          ].join('\n'),
          buttons,
        },
      ];
    }

    const r = result.resumo;
    const storeHeader = matchedGroup
      ? `🗂 <b>${t('Grupo')}: ${F.esc(matchedGroup.nome)}</b> <i>(${matchedGroup.itens.length})</i>`
      : `🏪 <b>${F.esc(result.termo)}</b>`;
    const lines: string[] = [
      storeHeader,
      '',
      `🛍️ ${t('Compras em {ano}: <b>{anoQtd}x</b> ({total}x no total)', { ano: result.anoReferencia, anoQtd: r.vezesCompradoAno, total: r.vezesCompradoTotal })}`,
      `📅 ${t('Média por mês ({ano}): <b>{media}/mês</b>', { ano: result.anoReferencia, media: F.quantity(r.mediaComprasPorMes) })}`,
      `📦 ${t('Média de itens por compra: <b>{qtd}</b> ({total} itens)', { qtd: F.quantity(r.mediaItensPorCompra), total: r.totalItensLancados })}`,
      `🏷️ ${t('Ticket médio por compra: <b>{media}</b> (mín. {min} · máx. {max})', { media: F.brl(r.ticketMedioPorCompra), min: F.brl(r.menorCompra), max: F.brl(r.maiorCompra) })}`,
      `💰 ${t('Total gasto na loja: <b>{total}</b> ({ano}: {valorAno})', { total: F.brl(r.gastoTotal), ano: result.anoReferencia, valorAno: F.brl(r.gastoAno) })}`,
    ];

    if (result.porMeioPagamento.length > 0) {
      lines.push('', `💳 <b>${t('Por meio de pagamento')}</b>`);
      for (const pm of result.porMeioPagamento.slice(0, 4)) {
        lines.push(`• <b>${F.esc(pm.meioPagamento)}</b>: ${pm.compras}x · ${F.brl(pm.valorTotal)}`);
      }
    }

    const maxPurchases = 8;
    lines.push('', `🧾 <b>${t('Compras agrupadas')} (${result.comprasAgrupadas.length})</b>`);
    for (const [idx, c] of result.comprasAgrupadas.slice(0, maxPurchases).entries()) {
      const paymentInfo =
        c.tipo === TipoLancamento.PARCELADO && c.numeroParcelas > 1
          ? `${F.esc(c.meioPagamento)} · ${c.numeroParcelas}x ${F.brl(c.valorParcela)} (${c.parcelasPagas}/${c.numeroParcelas} ${t('paga(s)')})`
          : `${F.esc(c.meioPagamento)} · ${t('À Vista')}`;

      lines.push(
        `${idx + 1}. <b>${F.date(c.data)}</b> · ${F.esc(c.loja)} · ${c.quantidadeItens} ${t('item(ns)')} · <b>${F.brl(c.valorTotal)}</b>\n    💳 ${paymentInfo}`,
      );
      for (const it of c.itens.slice(0, 4)) {
        lines.push(
          `    ◦ ${F.esc(it.nome)}: ${F.quantity(it.quantidade)} × ${F.brl(it.valorUnitario)} = ${F.brl(it.valorTotal)}`,
        );
      }
      if (c.itens.length > 4) {
        lines.push(`    ◦ <i>${t('e mais {n} item(ns)...', { n: c.itens.length - 4 })}</i>`);
      }
    }
    if (result.comprasAgrupadas.length > maxPurchases) {
      lines.push(`<i>${t('e mais {n} compra(s)...', { n: result.comprasAgrupadas.length - maxPurchases })}</i>`);
    }

    return [
      {
        text: lines.join('\n'),
        buttons: [
          [
            { label: t('🏪 Buscar outra loja'), data: 'l::ask' },
            { label: t('🔍 Buscar item'), data: 's::ask' },
          ],
        ],
      },
    ];
  }

  async summary(u: BotUser): Promise<BotReply[]> {
    const month = BillScheduleHelper.currentMonth();
    const previous = BillScheduleHelper.addMonths(month, -1);
    const next = BillScheduleHelper.addMonths(month, 1);
    const upcoming = [next, BillScheduleHelper.addMonths(next, 1), BillScheduleHelper.addMonths(next, 2)];

    const [installments, previousTotal, future, alerts] = await Promise.all([
      this.prisma.parcela.findMany({
        where: { mesReferencia: month, lancamento: { userId: u.userId } },
        select: { valor: true, lancamento: { select: { categoria: true } } },
      }),
      this.prisma.parcela.aggregate({
        where: { mesReferencia: previous, lancamento: { userId: u.userId } },
        _sum: { valor: true },
      }),
      this.prisma.parcela.findMany({
        where: { pago: false, mesReferencia: { gte: next }, lancamento: { userId: u.userId } },
        select: {
          valor: true,
          mesReferencia: true,
          lancamento: { select: { id: true, tipo: true, meioPagamento: { select: { id: true, nome: true } } } },
        },
      }),
      this.bills.getAlerts(u.userId),
    ]);
    // Depois do getAlerts, que já cria as ocorrências até o próximo mês
    const [currentBills, ...upcomingBills] = await Promise.all(
      [month, ...upcoming].map((m) => this.monthBills(u.userId, m)),
    );

    const total = installments.reduce((sum, p) => sum + Number(p.valor), 0);
    const prev = Number(previousTotal._sum.valor ?? 0);

    const byCategory = new Map<string, number>();
    for (const p of installments) {
      byCategory.set(p.lancamento.categoria, (byCategory.get(p.lancamento.categoria) ?? 0) + Number(p.valor));
    }
    const top = [...byCategory.entries()].sort((a, b) => b[1] - a[1]).slice(0, 5);

    const lines = [`📊 <b>${F.monthName(month)}</b>`, '', t('Total do mês: <b>{valor}</b>', { valor: F.brl(total) })];
    if (prev > 0) {
      const diff = ((total - prev) / prev) * 100;
      const arrow = diff >= 0 ? '▲' : '▼';
      lines.push(`${arrow} ${Math.abs(diff).toFixed(0)}% ${t('vs')} ${F.monthName(previous).toLowerCase()} (${F.brl(prev)})`);
    }
    if (top.length) {
      lines.push('', t('<b>Categorias</b>'));
      for (const [name, value] of top) {
        const pct = total > 0 ? Math.round((value / total) * 100) : 0;
        lines.push(`• ${F.esc(name)}: ${F.brl(value)} (${pct}%)`);
      }
    }

    lines.push(...this.currentBillsLines(currentBills, month));
    lines.push('', ...this.futureLines(future, upcoming, upcomingBills));

    if (alerts.total > 0) {
      const overdue = alerts.atrasadas.length ? t(', {n} atrasada(s)', { n: alerts.atrasadas.length }) : '';
      lines.push('', t('🔔 {n} conta(s) precisando de atenção{atrasadas}. Veja em /contas', { n: alerts.total, atrasadas: overdue }));
    }

    const amountBtns = this.amountButtons(currentBills, upcomingBills[0], next);
    if (amountBtns.length) {
      lines.push('', t('<i>Chegou a conta de valor variável? Toque para informar o valor do mês.</i>'));
    }
    const hasPendingInMonth = currentBills.allItems.some(
      (o) => o.status !== 'PAGA' && (!o.meioPagamentoId || (o.valor ?? 0) > 0),
    );
    const buttons: BotButton[][] = [
      ...amountBtns,
      ...(hasPendingInMonth || alerts.total > 0
        ? [[{ label: t('🔔 Ver e pagar contas'), data: 'c::list' }]]
        : []),
    ];
    return [{ text: lines.join('\n'), ...(buttons.length ? { buttons } : {}) }];
  }

  private async monthBills(userId: string, month: string): Promise<MonthBills> {
    const { ocorrencias } = await this.bills.getOccurrences(userId, month);
    const fixedItems = ocorrencias.filter((o) => !o.meioPagamentoId);
    const cardByMethodId = new Map<string, BillOccurrenceView>();
    for (const o of ocorrencias) {
      if (o.meioPagamentoId) {
        cardByMethodId.set(o.meioPagamentoId, o);
      }
    }
    return {
      allItems: ocorrencias,
      fixedItems,
      cardByMethodId,
      fixedTotal: fixedItems.reduce((sum, o) => sum + (o.valor ?? 0), 0),
      fixedVariable: fixedItems.filter((o) => o.valor === null).length,
    };
  }

  /** Contas fixas e faturas de cartão do mês atual, uma a uma, com vencimento, situação e totais. */
  private currentBillsLines(bills: MonthBills, month: string): string[] {
    if (!bills.allItems.length) return [];
    const paid = bills.allItems.filter((o) => o.status === 'PAGA');
    const pending = bills.allItems.filter((o) => o.status !== 'PAGA');
    const sum = (list: BillOccurrenceView[]) => list.reduce((acc, o) => acc + (o.valor ?? 0), 0);

    const lines = ['', t('🧾 <b>Contas e faturas de {mes}</b>', { mes: F.monthName(month).toLowerCase() })];
    for (const o of bills.allItems) {
      const value = o.valor === null ? t('valor a informar') : F.brl(o.valor);
      const cardBadge = o.meioPagamentoId ? '💳 ' : '';
      lines.push(
        `${this.billIcon(o)} ${cardBadge}${F.esc(o.nome)} · ${F.dayMonth(o.dataVencimento)} · ${value} · ${this.billStatus(o)}`,
      );
    }
    const variable = pending.filter((o) => o.valor === null).length;
    const note = variable ? t(' ({n} sem valor)', { n: variable }) : '';
    lines.push(t('Pago: {pago} · Falta: <b>{falta}</b>{nota}', { pago: F.brl(sum(paid)), falta: F.brl(sum(pending)), nota: note }));
    return lines;
  }

  private billIcon(o: BillOccurrenceView): string {
    if (o.meioPagamentoId && o.status !== 'PAGA' && (o.valor ?? 0) <= 0) {
      return '⚪';
    }
    switch (o.status) {
      case 'PAGA':
        return '✅';
      case 'ATRASADA':
        return '🔴';
      case 'VENCE_HOJE':
        return '🟠';
      case 'PROXIMA':
        return '🟡';
      default:
        return '⚪';
    }
  }

  private billStatus(o: BillOccurrenceView): string {
    if (o.status === 'PAGA') {
      return o.pagoEm ? t('paga em {data}', { data: F.dayMonth(o.pagoEm) }) : t('paga');
    }
    if (o.meioPagamentoId && (o.valor ?? 0) <= 0) {
      return t('sem fatura');
    }
    switch (o.status) {
      case 'ATRASADA':
        return t('atrasada');
      case 'VENCE_HOJE':
        return t('vence hoje');
      case 'PROXIMA':
        return o.diasParaVencer === 1 ? t('vence amanhã') : t('vence em {n} dias', { n: o.diasParaVencer });
      default:
        return t('a pagar');
    }
  }

  /** "Informar/Alterar valor" das contas variáveis pendentes do mês atual e do próximo. */
  private amountButtons(current: MonthBills, next: MonthBills, nextMonth: string): BotButton[][] {
    const shortMonth = F.monthName(nextMonth).slice(0, 3).toLowerCase();
    const candidates = [
      ...current.fixedItems.filter((o) => o.status !== 'PAGA' && o.valorVariavel).map((o) => BillsFlow.amountButton(o)),
      ...next.fixedItems.filter((o) => o.status !== 'PAGA' && o.valorVariavel).map((o) => BillsFlow.amountButton(o, ` (${shortMonth})`)),
    ];
    return candidates.slice(0, MAX_AMOUNT_BUTTONS).map((b) => [b]);
  }

  /**
   * Próximo mês (parcelas por meio de pagamento + contas fixas, uma a uma), os dois
   * meses seguintes e o total de parcelas a partir do próximo mês (ele incluído).
   */
  private futureLines(future: FutureInstallment[], months: string[], bills: MonthBills[]): string[] {
    const [next] = months;
    const byMonth = new Map<string, number>();
    const nextByMethod = new Map<string, { id: string; nome: string; total: number }>();
    const openPlans = new Set<string>();
    let installmentsTotal = 0;
    let lastMonth = next;
    for (const p of future) {
      const value = Number(p.valor);
      installmentsTotal += value;
      byMonth.set(p.mesReferencia, (byMonth.get(p.mesReferencia) ?? 0) + value);
      if (p.mesReferencia === next) {
        const mp = p.lancamento.meioPagamento;
        const curr = nextByMethod.get(mp.id) ?? { id: mp.id, nome: mp.nome, total: 0 };
        curr.total += value;
        nextByMethod.set(mp.id, curr);
      }
      if (p.lancamento.tipo === TipoLancamento.PARCELADO) openPlans.add(p.lancamento.id);
      if (p.mesReferencia > lastMonth) lastMonth = p.mesReferencia;
    }

    if (!future.length && bills.every((b) => !b.fixedItems.length)) {
      return [t('🗓️ <b>Gastos futuros</b>'), t('Nada previsto a partir de {mes}.', { mes: F.monthName(next).toLowerCase() })];
    }

    const variableNote = (b: MonthBills) => (b.fixedVariable ? t(' · {n} de valor variável fora da soma', { n: b.fixedVariable }) : '');
    const lines = [t('🗓️ <b>Gastos futuros</b>')];

    // Próximo mês em detalhe
    const nextBills = bills[0];
    lines.push(`${F.monthName(next)}: <b>${F.brl((byMonth.get(next) ?? 0) + nextBills.fixedTotal)}</b>${variableNote(nextBills)}`);
    for (const mp of [...nextByMethod.values()].sort((a, b) => b.total - a.total)) {
      const cardBill = nextBills.cardByMethodId.get(mp.id);
      if (cardBill) {
        lines.push(
          `  • 💳 ${F.esc(mp.nome)} (${F.dayMonth(cardBill.dataVencimento)}): ${F.brl(mp.total)} · ${this.billStatus(cardBill)}`,
        );
      } else {
        lines.push(`  • ${F.esc(mp.nome)}: ${F.brl(mp.total)}`);
      }
    }
    if (nextBills.fixedItems.length) {
      lines.push(`  • ${t('Contas fixas: {valor} ({n})', { valor: F.brl(nextBills.fixedTotal), n: nextBills.fixedItems.length })}`);
      for (const o of nextBills.fixedItems.slice(0, MAX_LISTED_BILLS)) {
        const value = o.valor === null ? t('valor variável') : F.brl(o.valor);
        lines.push(`      ◦ ${F.esc(o.nome)} (${F.dayMonth(o.dataVencimento)}): ${value}`);
      }
      const hidden = nextBills.fixedItems.length - MAX_LISTED_BILLS;
      if (hidden > 0) lines.push(`      ◦ ${t('e mais {n}', { n: hidden })}`);
    }

    // Os dois meses seguintes, só os totais
    months.slice(1).forEach((m, i) => {
      const parcelas = byMonth.get(m) ?? 0;
      const b = bills[i + 1];
      if (parcelas + b.fixedTotal === 0 && !b.fixedVariable) return;
      const parts = [
        parcelas > 0 && t('parcelas {valor}', { valor: F.brl(parcelas) }),
        b.fixedItems.length && t('contas {valor}', { valor: F.brl(b.fixedTotal) }),
      ].filter(Boolean);
      lines.push(`${F.monthName(m)}: ${F.brl(parcelas + b.fixedTotal)} (${parts.join(' + ')})${variableNote(b)}`);
    });

    if (future.length) {
      lines.push('', t('Parcelas futuras (a partir de {mes}): <b>{valor}</b>', { mes: F.monthName(next).toLowerCase(), valor: F.brl(installmentsTotal) }));
      const plans = openPlans.size ? t('{n} parcelamento(s) em aberto, ', { n: openPlans.size }) : '';
      lines.push(t('{planos}última parcela em {mes}', { planos: plans, mes: F.monthName(lastMonth).toLowerCase() }));
    }
    return lines;
  }
}

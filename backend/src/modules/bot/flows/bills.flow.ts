import { Injectable } from '@nestjs/common';
import { BillScheduleHelper } from '../../../common/helpers/bill-schedule.helper';
import { BillOccurrenceView, BillsService } from '../../bills/bills.service';
import { BotLinkService } from '../bot-link.service';
import { BotFormat as F } from '../bot-format';
import { BotButton, BotReply, BotUser, ConversationState } from '../bot.types';
import { t } from '../../../common/i18n/translate';

type ContaValorState = Extract<ConversationState, { flow: 'conta-valor' | 'conta-previsto' }>;

/**
 * `/contas`: visão completa das contas e faturas de cartão do mês atual (pagas e pendentes),
 * mais atrasadas de meses anteriores, com botão "Confirmar pagamento" e "Informar valor"
 * para conta variável ainda sem valor no mês. Callbacks `c::<ação>:<id>`.
 */
@Injectable()
export class BillsFlow {
  constructor(
    private readonly bills: BillsService,
    private readonly link: BotLinkService,
  ) {}

  /** Botão para informar (ou alterar) o valor do mês de uma conta variável pendente. */
  static amountButton(o: BillOccurrenceView, suffix = ''): BotButton {
    const verb = o.valor === null ? t('✏️ Informar valor') : t('✏️ Alterar valor');
    return { label: F.label(`${verb} · ${o.nome}${suffix}`, 40), data: `c::amount:${o.id}` };
  }

  async list(u: BotUser): Promise<BotReply[]> {
    const month = BillScheduleHelper.currentMonth();
    const overview = await this.bills.getOccurrences(u.userId, month);
    const previousOverdue = overview.atrasadasAnteriores.filter(
      (o) => !o.meioPagamentoId || (o.valor ?? 0) > 0,
    );
    const monthItems = overview.ocorrencias;

    if (!previousOverdue.length && !monthItems.length) {
      return [{ text: t('🎉 Nenhuma conta ou fatura cadastrada neste mês.') }];
    }

    const lines: string[] = [];

    if (previousOverdue.length > 0) {
      lines.push(t('<b>Atrasadas de meses anteriores</b>'));
      for (const o of previousOverdue) {
        lines.push(this.formatOccurrenceLine(o));
      }
      lines.push('');
    }

    lines.push(
      `🧾 <b>${t('Contas e faturas de {mes}', { mes: F.monthName(month).toLowerCase() })}</b>`,
    );
    for (const o of monthItems) {
      lines.push(this.formatOccurrenceLine(o));
    }

    const variableCount = monthItems.filter((o) => o.status !== 'PAGA' && o.valor === null).length;
    const note = variableCount ? t(' ({n} sem valor)', { n: variableCount }) : '';
    lines.push(
      '',
      t('Pago: {pago} · Falta: <b>{falta}</b>{nota}', {
        pago: F.brl(overview.totais.pago),
        falta: F.brl(overview.totais.pendente),
        nota: note,
      }),
    );

    const actionablePending = [
      ...previousOverdue,
      ...monthItems.filter(
        (o) => o.status !== 'PAGA' && (!o.meioPagamentoId || (o.valor ?? 0) > 0),
      ),
    ];

    const buttons: BotButton[][] = [];
    for (const o of actionablePending.slice(0, 10)) {
      buttons.push([
        { label: F.label(`${t('✅ Confirmar pagamento')} · ${o.nome}`, 40), data: `c::pay:${o.id}` },
      ]);
      if (o.valorVariavel && o.valor === null) {
        buttons.push([BillsFlow.amountButton(o)]);
      }
    }

    if (buttons.length > 0) {
      lines.push('', t('<i>Já pagou alguma? Toque para confirmar o pagamento.</i>'));
    }

    return [
      {
        text: lines.join('\n'),
        ...(buttons.length ? { buttons } : {}),
      },
    ];
  }

  private formatOccurrenceLine(o: BillOccurrenceView): string {
    const cardBadge = o.meioPagamentoId ? '💳 ' : '';
    const amount = o.valor !== null ? F.brl(o.valor) : t('valor a informar');
    return `${this.icon(o)} ${cardBadge}<b>${F.esc(o.nome)}</b> · ${F.dayMonth(o.dataVencimento)} · ${amount} · ${this.when(o)}`;
  }

  async onCallback(u: BotUser, action: string, id?: string): Promise<BotReply[]> {
    if (action === 'list') return this.list(u);
    if (!id) return [{ text: t('Opção inválida.') }];

    if (action === 'unpay') {
      const view = await this.bills.unpay(u.userId, id);
      return [{ text: t('↩️ Confirmação de pagamento desfeita: <b>{nome}</b> voltou para pendente.', { nome: F.esc(view.nome) }) }];
    }

    const view = await this.findPending(u, id);
    if (!view) return [{ text: t('Essa conta não está mais pendente.'), buttons: [[{ label: t('📋 Ver contas'), data: 'c::list' }]] }];

    if (action === 'amount') {
      if (view.valorDaFatura) return [{ text: t('O valor dessa conta vem da fatura do cartão.') }];
      await this.link.setState(u.canal, u.externalUserId, {
        flow: 'conta-previsto',
        nonce: F.nonce(),
        occurrenceId: id,
        nome: view.nome,
      });
      const current = view.valor !== null ? `\n${t('Valor atual: {valor}', { valor: F.brl(view.valor) })}` : '';
      return [
        {
          text: `${t('💰 <b>Valor de {nome}</b> (vence {data})', { nome: F.esc(view.nome), data: F.dayMonth(view.dataVencimento) })}${current}\n${t('Digite o valor. <i>Exemplo: {exemplo} · /cancelar para sair</i>', { exemplo: F.amountExample() })}`,
        },
      ];
    }

    if (action === 'pay') {
      if (view.valor === null) {
        // Sem valor previsto: pergunta quanto foi pago
        await this.link.setState(u.canal, u.externalUserId, {
          flow: 'conta-valor',
          nonce: F.nonce(),
          occurrenceId: id,
          nome: view.nome,
        });
        return [{ text: `${t('💰 <b>Valor pago em {nome}</b>', { nome: F.esc(view.nome) })}\n${t('Digite o valor. <i>Exemplo: {exemplo} · /cancelar para sair</i>', { exemplo: F.amountExample() })}` }];
      }
      return this.pay(u, id);
    }
    return [{ text: t('Opção inválida.') }];
  }

  async onText(u: BotUser, state: ContaValorState, text: string): Promise<BotReply[]> {
    const valor = F.parseAmount(text);
    if (!valor) return [{ text: t('Não entendi o valor. Exemplo: <code>120,50</code> (ou /cancelar).') }];
    if (!(await this.link.consumeState(u.canal, u.externalUserId, state.nonce))) return [];
    if (state.flow === 'conta-previsto') return this.setAmount(u, state.occurrenceId, valor);
    return this.pay(u, state.occurrenceId, valor);
  }

  private async setAmount(u: BotUser, occurrenceId: string, valor: number): Promise<BotReply[]> {
    const view = await this.bills.setAmount(u.userId, occurrenceId, valor);
    return [
      {
        text: `${t('✏️ Valor registrado: <b>{nome}</b> · {valor} · vence {data}', { nome: F.esc(view.nome), valor: F.brl(valor), data: F.dayMonth(view.dataVencimento) })}\n${t('<i>Ele já entra no /resumo. Quando pagar, confirme aqui.</i>')}`,
        buttons: [[{ label: F.label(`${t('✅ Confirmar pagamento')} · ${view.nome}`, 40), data: `c::pay:${occurrenceId}` }]],
      },
    ];
  }

  private async pay(u: BotUser, occurrenceId: string, valorPago?: number): Promise<BotReply[]> {
    const view = await this.bills.pay(u.userId, occurrenceId, { valorPago });
    return [
      {
        text: t('✅ Pagamento confirmado: <b>{nome}</b> · {valor}', { nome: F.esc(view.nome), valor: F.brl(view.valorPago ?? 0) }),
        buttons: [[{ label: t('↩️ Desfazer'), data: `c::unpay:${occurrenceId}` }]],
      },
    ];
  }

  /** Ocorrência pendente do usuário (de qualquer mês), ou null se não existe ou já foi paga. */
  private async findPending(u: BotUser, id: string): Promise<BillOccurrenceView | null> {
    try {
      const view = await this.bills.getOccurrence(u.userId, id);
      return view.pagoEm ? null : view;
    } catch {
      return null;
    }
  }

  private icon(o: BillOccurrenceView) {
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

  private when(o: BillOccurrenceView) {
    if (o.status === 'PAGA') {
      return o.pagoEm ? t('paga em {data}', { data: F.dayMonth(o.pagoEm) }) : t('paga');
    }
    if (o.meioPagamentoId && (o.valor ?? 0) <= 0) {
      return t('sem fatura');
    }
    if (o.status === 'ATRASADA') return t('atrasada {n}d', { n: Math.abs(o.diasParaVencer) });
    if (o.status === 'VENCE_HOJE') return t('vence hoje');
    if (o.status === 'PROXIMA') {
      return o.diasParaVencer === 1 ? t('vence amanhã') : t('vence em {n} dias', { n: o.diasParaVencer });
    }
    return t('a pagar');
  }
}

import { CanalBot } from '@prisma/client';

/** Mensagem recebida de qualquer canal, já normalizada pelo adaptador. */
export interface BotIncoming {
  canal: CanalBot;
  externalUserId: string;
  chatId: string;
  username?: string;
  /** Idioma do app do usuário no canal (Telegram: from.language_code), usado se ele não escolheu no site */
  languageCode?: string;
  isPrivate: boolean;
  text?: string;
  callbackData?: string;
}

/** Botão: `data` volta como callback; `url` abre um link. */
export interface BotButton {
  label: string;
  data?: string;
  url?: string;
}

/** Resposta canal-agnóstica; `text` usa o subconjunto HTML do Telegram (<b>, <i>, <code>). */
export interface BotReply {
  text: string;
  buttons?: BotButton[][];
  /** Resposta a um botão: substitui a mensagem clicada (texto e botões) em vez de enviar outra */
  replace?: boolean;
  /** Não acrescenta o "Mais alguma coisa?" (menu, despedida, avisos de vínculo) */
  noFollowUp?: boolean;
}

export interface ExpenseItemDraft {
  nome: string;
  categoria: string;
  quantidade: number;
  valorUnitario: number;
}

/**
 * Rascunho do lançamento montado pelo assistente. Mesmos campos e ordem da
 * tela "Novo Lançamento" do site; nada vem preenchido sem perguntar
 * (os padrões do perfil só aparecem como sugestão).
 */
export interface ExpenseDraft {
  comprador?: string;
  compradorId?: string | null;
  loja?: string;
  lojaId?: string | null;
  data?: string; // YYYY-MM-DD
  meioPagamentoId?: string;
  meioNome?: string;
  modalidade?: string;
  tipo?: 'A_VISTA' | 'PARCELADO';
  parcelas?: number;
  /** Itens já adicionados a esta mesma compra */
  items?: ExpenseItemDraft[];
  /** Indica que o usuário pediu para adicionar mais um item à compra */
  addingItem?: boolean;
  /** Índice do item que está sendo editado (quando aplicável) */
  editingItemIndex?: number;
  nome?: string;
  categoria?: string;
  quantidade?: number;
  valorUnitario?: number;
  /** Loja digitada no atalho que ainda não está cadastrada: perguntada ao chegar na Loja */
  lojaSugerida?: string;
}

/** Perguntas do lançamento que aceitam cadastrar o item na hora. */
export type RegistrableStep = 'comprador' | 'loja' | 'meio' | 'categoria';

export type ExpenseStep =
  | 'comprador'
  | 'loja'
  | 'data'
  | 'meio'
  | 'tipo'
  | 'parcelas'
  | 'nome'
  | 'categoria'
  | 'quantidade'
  | 'valor'
  | 'confirmar';

/** Estado persistido da conversa em andamento. `nonce` invalida botões antigos. */
export type ConversationState =
  | {
      flow: 'gasto';
      nonce: string;
      step: ExpenseStep;
      draft: ExpenseDraft;
      options?: string[];
      /** Texto digitado que não existe no cadastro, aguardando a decisão (cadastrar / usar / voltar) */
      pending?: string;
    }
  | { flow: 'conta-valor'; nonce: string; occurrenceId: string; nome: string }
  /** Valor previsto do mês de uma conta (ex.: variável que chegou), antes de pagar */
  | { flow: 'conta-previsto'; nonce: string; occurrenceId: string; nome: string }
  /** Busca e análise histórica por item (/buscar ou /analise) */
  | { flow: 'buscar-item'; nonce: string; suggestions?: string[] }
  /** Busca e análise histórica por loja (/loja ou /buscarloja) */
  | { flow: 'buscar-loja'; nonce: string; suggestions?: string[] }
  | {
      flow: 'cadastro';
      nonce: string;
      form: FormKind;
      step: string;
      /** Valores já respondidos (chave do campo → valor) e rótulo exibido de cada escolha */
      values: Record<string, string | number | null>;
      labels: Record<string, string>;
      /** Campos já respondidos (inclui os pulados) */
      answered: string[];
      options?: string[];
      /** Cadastro aberto no meio de um lançamento: ao salvar ou cancelar, volta para ele */
      resume?: { draft: ExpenseDraft; step: RegistrableStep };
    };

/** Cadastros disponíveis pelo bot (os mesmos do site). */
export type FormKind = 'loja' | 'comprador' | 'meio' | 'categoria-item' | 'categoria-loja' | 'conta';

/** Contexto já resolvido de quem está falando com o bot. */
export interface BotUser {
  userId: string;
  canal: CanalBot;
  externalUserId: string;
}

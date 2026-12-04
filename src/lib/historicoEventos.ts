// src/lib/historicoEventos.ts
// Registro central de eventos para a aba "Histórico" do modal de negócio e a
// ficha do cliente (Clientes.tsx). Toda gravação é feita na collection
// 'historico_eventos' (migrations 0027 e 0060) e é "best effort": uma falha de
// rede nunca deve interromper a ação do usuário (envio de e-mail, movimentação
// de etapa etc.) — o erro vai para o console.
import pb from '@/lib/pocketbase/client'

export type TipoEventoHistorico =
  | 'email_enviado'
  | 'email_recebido'
  | 'mudanca_etapa'
  | 'mudanca_status'
  | 'tarefa_criada'
  | 'tarefa_concluida'
  | 'negocio_criado'
  | 'negocio_renomeado'
  | 'etapa_criada'
  | 'etapa_renomeada'
  | 'etapa_excluida'
  | 'negocio_remanejado'

export type EmailDirecao = 'enviada' | 'recebida'

export interface HistoricoEventTarget {
  /** Marca ativa (quando conhecida no contexto da chamada). */
  marcaId?: string | null
  /** Negócio aberto (quando houver). */
  oportunidadeId?: string | null
  /** Pessoa vinculada ao evento. */
  pessoaId?: string | null
  /** Organização vinculada ao evento. */
  organizacaoId?: string | null
}

export interface RegistrarEventoArgs extends HistoricoEventTarget {
  tipo_evento: TipoEventoHistorico
  /** Texto do e-mail, nomes origem → destino da etapa, título da tarefa etc. */
  conteudo?: string | null
  // --- Dados do sincronizador de e-mails (migration 0060) ---
  /** Id da mensagem no Outlook: base da deduplicação (nunca gravar 2x). */
  emailMessageId?: string | null
  emailDirecao?: EmailDirecao | null
  emailDe?: string | null
  emailPara?: string | null
  emailAssunto?: string | null
  /** ISO 8601 (data de envio/recebimento no provedor). */
  emailData?: string | null
  // --- Dados de movimentação de etapas do funil ---
  funilId?: string | null
  etapaOrigemNome?: string | null
  etapaDestinoNome?: string | null
}

export interface EventoHistorico {
  id: string
  tipo_evento: TipoEventoHistorico
  conteudo?: string
  created: string
  email_message_id?: string
  email_direcao?: EmailDirecao
  email_de?: string
  email_para?: string
  email_assunto?: string
  /** ISO 8601 — data de envio/recebimento no provedor (campo email_data). */
  email_data?: string
  etapa_origem_nome?: string
  etapa_destino_nome?: string
  autor_id?: string
  expand?: { autor_id?: { id: string; name?: string; email?: string } }
}

const camposEvent = (args: RegistrarEventoArgs): Record<string, unknown> => {
  const base: Record<string, unknown> = {
    marca_id: args.marcaId || null,
    oportunidade_id: args.oportunidadeId || null,
    pessoa_id: args.pessoaId || null,
    organizacao_id: args.organizacaoId || null,
    tipo_evento: args.tipo_evento,
    autor_id: pb.authStore.record?.id || null,
    conteudo: args.conteudo || null,
  }
  if (args.emailMessageId) base.email_message_id = args.emailMessageId
  if (args.emailDirecao) base.email_direcao = args.emailDirecao
  if (args.emailDe) base.email_de = args.emailDe
  if (args.emailPara) base.email_para = args.emailPara
  if (args.emailAssunto) base.email_assunto = args.emailAssunto
  if (args.emailData) base.email_data = args.emailData
  if (args.funilId) base.funil_id = args.funilId
  if (args.etapaOrigemNome) base.etapa_origem_nome = args.etapaOrigemNome
  if (args.etapaDestinoNome) base.etapa_destino_nome = args.etapaDestinoNome
  return base
}

/**
 * Registra um evento no histórico. Nunca lança: falha só aparece no console,
 * para não interromper a ação principal do usuário.
 */
export async function registrarEventoHistorico(args: RegistrarEventoArgs): Promise<void> {
  try {
    await pb.collection('historico_eventos').create(camposEvent(args))
  } catch (err) {
    console.warn('[Histórico] Falha ao registrar evento:', args.tipo_evento, err)
  }
}

/** Busca os eventos de um negócio, do mais recente para o mais antigo. */
export async function listarEventosOportunidade(
  oportunidadeId: string,
): Promise<EventoHistorico[]> {
  return pb.collection('historico_eventos').getFullList<EventoHistorico>({
    filter: `oportunidade_id = "${oportunidadeId}"`,
    sort: '-created',
    expand: 'autor_id',
  })
}

/**
 * Data do evento para ordenação: quando o evento tem data própria (e-mail:
 * data de envio/recebimento no provedor), usa essa data; senão, a data de
 * gravação (created). Retroativos inseridos por backfill têm created = data
 * real do evento, então entram na posição cronológica certa.
 */
export function dataOrdenacaoEvento(ev: EventoHistorico): string {
  return ev.email_data || ev.created || ''
}

/**
 * Eventos DO NEGÓCIO (oportunidade_id) + e-mails do cliente do negócio
 * (pessoa / organização) — cobre e-mails sincronizados da caixa Outlook, que
 * nascem vinculados ao contato (e não à oportunidade).
 *
 * Eventos da pessoa/organização só entram quando são e-mail enviado/recebido:
 * os demais tipos (negocio_criado, mudanca_etapa/status, tarefas, remanejo)
 * pertencem a UM negócio — sem esse recorte, negócios diferentes da mesma
 * organização mostravam o histórico uns dos outros.
 *
 * Ordenação: a query ordena por created e o complemento reordena pela DATA DO
 * EVENTO (email_data quando existir, senão created) — e-mails sincronizados
 * atrasados ficam na posição cronológica certa, não no topo.
 */
export async function listarEventosParaNegocio(
  oportunidadeId: string,
  opts: { pessoaId?: string | null; organizacaoId?: string | null } = {},
): Promise<EventoHistorico[]> {
  const partes = [`oportunidade_id = "${oportunidadeId}"`]
  const clientes = [
    opts.pessoaId ? `pessoa_id = "${opts.pessoaId}"` : null,
    opts.organizacaoId ? `organizacao_id = "${opts.organizacaoId}"` : null,
  ].filter(Boolean) as string[]
  if (clientes.length > 0) {
    const tipoEmail = '(tipo_evento = "email_enviado" || tipo_evento = "email_recebido")'
    partes.push(`(${clientes.join(' || ')} && ${tipoEmail})`)
  }
  const res = await pb.collection('historico_eventos').getFullList<EventoHistorico>({
    filter: partes.join(' || '),
    sort: '-created',
    expand: 'autor_id',
  })
  return res.sort(
    (a, b) => dataOrdenacaoEvento(b).localeCompare(dataOrdenacaoEvento(a)), // desc
  )
}

/** Histórico de e-mails (enviado × recebido) de um cliente, para a ficha. */
export async function listarEventosDeEmails(
  opts: { pessoaId?: string | null; organizacaoId?: string | null } = {},
): Promise<EventoHistorico[]> {
  const alvo = opts.pessoaId
    ? `pessoa_id = "${opts.pessoaId}"`
    : opts.organizacaoId
      ? `organizacao_id = "${opts.organizacaoId}"`
      : null
  if (!alvo) return []
  const tipoEmail = '(tipo_evento = "email_enviado" || tipo_evento = "email_recebido")'
  return pb.collection('historico_eventos').getFullList<EventoHistorico>({
    filter: `${alvo} && ${tipoEmail}`,
    sort: '-created',
    expand: 'autor_id',
  })
}

/** Monta o texto de registro para uma mudança de etapa. */
export function textoMudancaEtapa(de: string, para: string): string {
  const deTxt = de?.trim() || 'Sem etapa'
  const paraTxt = para?.trim() || 'Sem etapa'
  return `Etapa alterada: ${deTxt} → ${paraTxt}`
}

/** Monta o texto de registro para uma mudança de status. */
export function textoMudancaStatus(
  de: { is_won?: boolean; is_lost?: boolean; nome?: string },
  para: { is_won?: boolean; is_lost?: boolean; nome?: string },
): string {
  const rotulo = (s?: { is_won?: boolean; is_lost?: boolean; nome?: string }) =>
    s?.is_won ? 'Ganho' : s?.is_lost ? 'Perdido' : s?.nome || 'Aberto'
  return `Status alterado: ${rotulo(de)} → ${rotulo(para)}`
}

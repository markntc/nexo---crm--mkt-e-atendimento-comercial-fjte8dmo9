// src/lib/historicoEventos.ts
// Registro central de eventos para a aba "Histórico" do modal de negócio.
// Toda gravação é feita na collection 'historico_eventos' (migration 0027) e é
// "best effort": uma falha de rede nunca deve interromper a ação do usuário
// (envio de e-mail, movimentação de etapa etc.) — o erro vai para o console.
import pb from '@/lib/pocketbase/client'

export type TipoEventoHistorico =
  | 'email_enviado'
  | 'mudanca_etapa'
  | 'mudanca_status'
  | 'tarefa_criada'
  | 'tarefa_concluida'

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
}

/**
 * Registra um evento no histórico. Nunca lança: falha só aparece no console,
 * para não interromper a ação principal do usuário.
 */
export async function registrarEventoHistorico(args: RegistrarEventoArgs): Promise<void> {
  const autorId = pb.authStore.record?.id
  try {
    await pb.collection('historico_eventos').create({
      marca_id: args.marcaId || null,
      oportunidade_id: args.oportunidadeId || null,
      pessoa_id: args.pessoaId || null,
      organizacao_id: args.organizacaoId || null,
      tipo_evento: args.tipo_evento,
      autor_id: autorId || null,
      conteudo: args.conteudo || null,
    })
  } catch (err) {
    console.warn('[Histórico] Falha ao registrar evento:', args.tipo_evento, err)
  }
}

/** Busca os eventos de um negócio, do mais recente para o mais antigo. */
export async function listarEventosOportunidade(oportunidadeId: string) {
  return pb.collection('historico_eventos').getFullList<{
    id: string
    tipo_evento: TipoEventoHistorico
    conteudo?: string
    autor_id?: string
    created: string
    expand?: { autor_id?: { id: string; name?: string; email?: string } }
  }>({
    filter: `oportunidade_id = "${oportunidadeId}"`,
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

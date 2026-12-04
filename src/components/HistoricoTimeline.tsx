// src/components/HistoricoTimeline.tsx
// Linha do tempo da aba "Histórico" do modal de negócio.
// Eventos ordenados do mais recente no topo, com ícone distinto por tipo:
// e-mail enviado/recebido, mudança de etapa/status, tarefa criada/concluída,
// negócio criado/renomeado/remanejado, etapa criada/renomeada/excluída.
import { useEffect, useState } from 'react'
import {
  Loader2,
  Mail,
  MailOpen,
  GitBranch,
  Flag,
  ListPlus,
  CheckCircle2,
  History,
  PlusCircle,
  Pencil,
  MoveHorizontal,
  Layers,
  Tag,
  Trash2,
} from 'lucide-react'
import { formatDateBR } from '@/lib/formatters'
import {
  listarEventosParaNegocio,
  type EventoHistorico,
  type TipoEventoHistorico,
} from '@/lib/historicoEventos'

const ROTULOS: Record<TipoEventoHistorico, string> = {
  email_enviado: 'E-mail enviado',
  email_recebido: 'E-mail recebido',
  mudanca_etapa: 'Mudança de etapa',
  mudanca_status: 'Mudança de status',
  tarefa_criada: 'Tarefa criada',
  tarefa_concluida: 'Tarefa concluída',
  negocio_criado: 'Negócio criado',
  negocio_renomeado: 'Negócio renomeado',
  negocio_remanejado: 'Negócio remanejado',
  etapa_criada: 'Etapa criada no funil',
  etapa_renomeada: 'Etapa renomeada no funil',
  etapa_excluida: 'Etapa excluída do funil',
}

function IconeEvento({ tipo }: { tipo: TipoEventoHistorico }) {
  const cls = 'w-3.5 h-3.5'
  switch (tipo) {
    case 'email_enviado':
      return <Mail className={`${cls} text-emerald-600`} />
    case 'email_recebido':
      return <MailOpen className={`${cls} text-blue-600`} />
    case 'mudanca_etapa':
      return <GitBranch className={`${cls} text-blue-600`} />
    case 'mudanca_status':
      return <Flag className={`${cls} text-purple-600`} />
    case 'tarefa_criada':
      return <ListPlus className={`${cls} text-amber-600`} />
    case 'tarefa_concluida':
      return <CheckCircle2 className={`${cls} text-[#017848]`} />
    case 'negocio_criado':
      return <PlusCircle className={`${cls} text-[#017848]`} />
    case 'negocio_renomeado':
      return <Pencil className={`${cls} text-slate-600`} />
    case 'negocio_remanejado':
      return <MoveHorizontal className={`${cls} text-amber-600`} />
    case 'etapa_criada':
      return <Layers className={`${cls} text-[#017848]`} />
    case 'etapa_renomeada':
      return <Tag className={`${cls} text-slate-600`} />
    case 'etapa_excluida':
      return <Trash2 className={`${cls} text-red-600`} />
    default:
      return <History className={`${cls} text-slate-500`} />
  }
}

/** Indicador de direção do e-mail (enviado × recebido) ao lado do rótulo. */
function DirecaoEmail({ ev }: { ev: EventoHistorico }) {
  if (ev.tipo_evento !== 'email_enviado' && ev.tipo_evento !== 'email_recebido') return null
  const recebido = ev.tipo_evento === 'email_recebido' || ev.email_direcao === 'recebida'
  return (
    <span
      className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-medium ${
        recebido ? 'bg-blue-50 text-blue-700' : 'bg-emerald-50 text-emerald-700'
      }`}
    >
      {recebido ? (
        <MailOpen className="h-3 w-3" aria-hidden="true" />
      ) : (
        <Mail className="h-3 w-3" aria-hidden="true" />
      )}
      {recebido ? 'Recebido' : 'Enviado'}
    </span>
  )
}

function formatarDataHora(iso: string): string {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return formatDateBR(iso)
  return `${formatDateBR(iso)} ${d.toLocaleTimeString('pt-BR', {
    hour: '2-digit',
    minute: '2-digit',
  })}`
}

interface HistoricoTimelineProps {
  opportunityId: string
  /** Muda de valor para forçar recarga (ex.: evento recém-registrado). */
  refreshKey?: number
  /** Cliente vinculado ao negócio: traz também os e-mails sincronizados dele. */
  pessoaId?: string | null
  organizacaoId?: string | null
}

export function HistoricoTimeline({
  opportunityId,
  refreshKey = 0,
  pessoaId,
  organizacaoId,
}: HistoricoTimelineProps) {
  const [eventos, setEventos] = useState<EventoHistorico[]>([])
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    listarEventosParaNegocio(opportunityId, { pessoaId, organizacaoId })
      .then((res) => {
        if (!cancelled) setEventos(res)
      })
      .catch((err) => {
        console.error('Erro ao buscar histórico de eventos:', err)
        if (!cancelled) setEventos([])
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [opportunityId, refreshKey, pessoaId, organizacaoId])

  if (isLoading) {
    return (
      <div className="py-12 flex items-center justify-center text-[#5D6D7E]">
        <Loader2 className="w-5 h-5 animate-spin" />
      </div>
    )
  }

  if (eventos.length === 0) {
    return (
      <div className="py-12 text-center text-xs text-[#5D6D7E] border border-dashed border-[#D5DBDB] rounded-lg">
        <History className="w-8 h-8 mx-auto mb-2 text-slate-400 stroke-1" />
        <p>Nenhum evento registrado ainda</p>
        <p className="mt-1 text-[11px] text-slate-400">
          E-mails, mudanças de etapa/status e tarefas deste negócio aparecerão aqui.
        </p>
      </div>
    )
  }

  return (
    <ol className="relative space-y-3">
      {eventos.map((ev) => (
        <li
          key={ev.id}
          className="p-3 rounded-lg border border-[#D5DBDB] bg-white hover:bg-slate-50 transition-colors flex items-start space-x-3 text-xs"
        >
          <span
            aria-hidden="true"
            className="mt-0.5 w-7 h-7 rounded-full bg-slate-100 flex items-center justify-center shrink-0"
          >
            <IconeEvento tipo={ev.tipo_evento} />
          </span>
          <div className="flex-1 min-w-0">
            <div className="flex items-center justify-between gap-2">
              <span className="inline-flex items-center gap-2 flex-wrap">
                <span className="font-semibold text-[#1C2833]">{ROTULOS[ev.tipo_evento]}</span>
                <DirecaoEmail ev={ev} />
              </span>
              <time dateTime={ev.created} className="text-[11px] text-[#5D6D7E] shrink-0">
                {formatarDataHora(ev.email_data || ev.created)}
              </time>
            </div>
            {(ev.email_assunto || ev.conteudo) && (
              <p className="mt-1 text-[#1C2833] whitespace-pre-line break-words">
                {ev.email_assunto
                  ? `${ev.email_assunto}${ev.conteudo ? ` — ${ev.conteudo}` : ''}`
                  : ev.conteudo}
              </p>
            )}
            {(ev.email_de || ev.email_para) && (
              <p className="mt-1 text-[11px] text-[#5D6D7E] break-words">
                {ev.email_de ? `De: ${ev.email_de}` : ''}
                {ev.email_de && ev.email_para ? ' · ' : ''}
                {ev.email_para ? `Para: ${ev.email_para}` : ''}
              </p>
            )}
            {ev.expand?.autor_id?.name ? (
              <p className="mt-1 text-[11px] text-[#5D6D7E]">Por: {ev.expand.autor_id.name}</p>
            ) : (
              <p className="mt-1 text-[11px] text-[#5D6D7E]">Por: Sistema</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

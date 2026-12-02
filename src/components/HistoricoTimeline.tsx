// src/components/HistoricoTimeline.tsx
// Linha do tempo da aba "Histórico" do modal de negócio.
// Eventos ordenados do mais recente no topo, com ícone distinto por tipo:
// e-mail enviado, mudança de etapa, mudança de status, tarefa criada, tarefa concluída.
import { useEffect, useState } from 'react'
import { Loader2, Mail, GitBranch, Flag, ListPlus, CheckCircle2, History } from 'lucide-react'
import { formatDateBR } from '@/lib/formatters'
import { listarEventosOportunidade, type TipoEventoHistorico } from '@/lib/historicoEventos'

interface EventoHistorico {
  id: string
  tipo_evento: TipoEventoHistorico
  conteudo?: string
  created: string
  expand?: { autor_id?: { id: string; name?: string; email?: string } }
}

const ROTULOS: Record<TipoEventoHistorico, string> = {
  email_enviado: 'E-mail enviado',
  mudanca_etapa: 'Mudança de etapa',
  mudanca_status: 'Mudança de status',
  tarefa_criada: 'Tarefa criada',
  tarefa_concluida: 'Tarefa concluída',
}

function IconeEvento({ tipo }: { tipo: TipoEventoHistorico }) {
  const cls = 'w-3.5 h-3.5'
  switch (tipo) {
    case 'email_enviado':
      return <Mail className={`${cls} text-emerald-600`} />
    case 'mudanca_etapa':
      return <GitBranch className={`${cls} text-blue-600`} />
    case 'mudanca_status':
      return <Flag className={`${cls} text-purple-600`} />
    case 'tarefa_criada':
      return <ListPlus className={`${cls} text-amber-600`} />
    case 'tarefa_concluida':
      return <CheckCircle2 className={`${cls} text-[#017848]`} />
    default:
      return <History className={`${cls} text-slate-500`} />
  }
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
}

export function HistoricoTimeline({ opportunityId, refreshKey = 0 }: HistoricoTimelineProps) {
  const [eventos, setEventos] = useState<EventoHistorico[]>([])
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    listarEventosOportunidade(opportunityId)
      .then((res) => {
        if (!cancelled) setEventos(res as EventoHistorico[])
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
  }, [opportunityId, refreshKey])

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
              <span className="font-semibold text-[#1C2833]">{ROTULOS[ev.tipo_evento]}</span>
              <time dateTime={ev.created} className="text-[11px] text-[#5D6D7E] shrink-0">
                {formatarDataHora(ev.created)}
              </time>
            </div>
            {ev.conteudo && (
              <p className="mt-1 text-[#1C2833] whitespace-pre-line break-words">{ev.conteudo}</p>
            )}
            {ev.expand?.autor_id?.name && (
              <p className="mt-1 text-[11px] text-[#5D6D7E]">Por: {ev.expand.autor_id.name}</p>
            )}
          </div>
        </li>
      ))}
    </ol>
  )
}

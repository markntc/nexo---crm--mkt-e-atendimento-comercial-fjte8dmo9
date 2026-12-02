// src/components/EmailsClienteSection.tsx
// Bloco "E-mails (Outlook)" da ficha do cliente (Clientes.tsx): lista os
// e-mails sincronizados do contato (enviados por fora do app e recebidos de
// clientes) com indicador visual de direção enviado × recebido.
import { useEffect, useState } from 'react'
import { Loader2, Mail, MailOpen, Inbox } from 'lucide-react'
import { formatDateBR } from '@/lib/formatters'
import { listarEventosDeEmails, type EventoHistorico } from '@/lib/historicoEventos'

interface EmailsClienteSectionProps {
  pessoaId?: string | null
  organizacaoId?: string | null
  /** Refetch quando o valor muda (ex.: após envio pela ficha). */
  refreshKey?: number
}

function DataHoraEmail({ iso }: { iso: string }) {
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return <>{formatDateBR(iso)}</>
  return (
    <>
      {formatDateBR(iso)} {d.toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' })}
    </>
  )
}

export function EmailsClienteSection({
  pessoaId,
  organizacaoId,
  refreshKey = 0,
}: EmailsClienteSectionProps) {
  const [eventos, setEventos] = useState<EventoHistorico[]>([])
  const [isLoading, setIsLoading] = useState(true)

  useEffect(() => {
    let cancelled = false
    setIsLoading(true)
    listarEventosDeEmails({ pessoaId, organizacaoId })
      .then((res) => {
        if (!cancelled) setEventos(res)
      })
      .catch((err) => {
        console.warn('[E-mails] Falha ao carregar e-mails do cliente:', err)
        if (!cancelled) setEventos([])
      })
      .finally(() => {
        if (!cancelled) setIsLoading(false)
      })
    return () => {
      cancelled = true
    }
  }, [pessoaId, organizacaoId, refreshKey])

  return (
    <div className="space-y-3 pt-3 border-t border-[#E3E7EB]">
      <div className="flex items-center justify-between">
        <span className="text-xs font-bold uppercase tracking-wider text-slate-500">
          E-mails (Outlook) ({eventos.length})
        </span>
      </div>
      {isLoading ? (
        <div className="p-4 flex items-center justify-center text-slate-400">
          <Loader2 className="w-4 h-4 animate-spin" aria-label="Carregando e-mails" />
        </div>
      ) : eventos.length === 0 ? (
        <div className="p-4 text-center text-xs text-slate-500 border border-dashed border-[#E3E7EB] rounded-xl">
          <Inbox className="w-5 h-5 mx-auto mb-1.5 text-slate-400 stroke-1" aria-hidden="true" />
          Nenhum e-mail sincronizado com este contato ainda.
        </div>
      ) : (
        <div className="space-y-2">
          {eventos.map((ev) => {
            const recebido = ev.tipo_evento === 'email_recebido' || ev.email_direcao === 'recebida'
            return (
              <div
                key={ev.id}
                className="p-3 rounded-xl border border-[#E3E7EB] bg-white text-xs shadow-xs"
              >
                <div className="flex items-center justify-between gap-2">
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
                  <span className="text-[11px] text-slate-500 shrink-0">
                    <DataHoraEmail iso={ev.email_data || ev.created} />
                  </span>
                </div>
                <p className="mt-1.5 font-semibold text-slate-900 break-words">
                  {ev.email_assunto || '(sem assunto)'}
                </p>
                {ev.conteudo && (
                  <p className="mt-0.5 text-[11px] text-slate-600 whitespace-pre-line break-words line-clamp-3">
                    {ev.conteudo}
                  </p>
                )}
                {(ev.email_de || ev.email_para) && (
                  <p className="mt-1 text-[11px] text-slate-500 break-words">
                    {ev.email_de ? `De: ${ev.email_de}` : ''}
                    {ev.email_de && ev.email_para ? ' · ' : ''}
                    {ev.email_para ? `Para: ${ev.email_para}` : ''}
                  </p>
                )}
              </div>
            )
          })}
        </div>
      )}
    </div>
  )
}

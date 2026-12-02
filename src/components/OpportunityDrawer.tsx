// src/components/OpportunityDrawer.tsx
import React, { useState, useEffect, useRef } from 'react'
import pb from '@/lib/pocketbase/client'
import type { Oportunidade, Atividade, PreferenciaComunicacao, Organizacao, Pessoa } from '@/types'
import { getClientStatusSets } from '@/lib/relationshipStatus'
import {
  formatCurrencyBRL,
  formatDateBR,
  getFollowUpStatus,
  extractPureDate,
} from '@/lib/formatters'
import { maskCurrency, parseCurrencyToNumber, formatCurrencyString } from '@/lib/currencyMask'
import { cn } from '@/lib/utils'
import { Button } from '@/components/ui/button'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { Badge } from '@/components/ui/badge'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import {
  Dialog,
  DialogContent,
  DialogHeader,
  DialogTitle,
  DialogFooter,
} from '@/components/ui/dialog'
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from '@/components/ui/select'
import {
  Clock,
  CheckCircle2,
  AlertTriangle,
  Plus,
  Calendar,
  Building2,
  User,
  ShieldCheck,
  Briefcase,
  Loader2,
  Copy,
  Trash2,
  Paperclip,
  Download,
  FileText,
  UploadCloud,
} from 'lucide-react'
import { Mail } from 'lucide-react'
import { toast } from '@/hooks/use-toast'
import { AddDealModal } from '@/components/AddDealModal'
import { EmailComposerModal, type EmailComposerTarget } from '@/components/EmailComposerModal'
import { HistoricoTimeline } from '@/components/HistoricoTimeline'
import { registrarEventoHistorico, type HistoricoEventTarget } from '@/lib/historicoEventos'
import { useEnviarEmailFlow, MSG_SEM_EMAIL } from '@/hooks/useEnviarEmailFlow.tsx'
import type { AnexoOportunidade } from '@/types'
import {
  listarAnexosOportunidade,
  uploadAnexoOportunidade,
  excluirAnexo,
  getAnexoFileUrl,
  formatFileSize,
} from '@/services/anexos'

interface OpportunityDrawerProps {
  opportunityId: string | null
  onClose: () => void
  onUpdate: () => void
  onDuplicate?: (opportunity: Oportunidade) => void
}

export const OpportunityDrawer: React.FC<OpportunityDrawerProps> = ({
  opportunityId,
  onClose,
  onUpdate,
  onDuplicate,
}) => {
  const [opportunity, setOpportunity] = useState<Oportunidade | null>(null)
  const [atividades, setAtividades] = useState<Atividade[]>([])
  const [preferencias, setPreferencias] = useState<PreferenciaComunicacao[]>([])
  const [linkedPessoa, setLinkedPessoa] = useState<Pessoa | null>(null)
  const [wonOrgIds, setWonOrgIds] = useState<Set<string>>(new Set())
  const [wonPessoaIds, setWonPessoaIds] = useState<Set<string>>(new Set())
  const [isLoading, setIsLoading] = useState(false)

  // Anexos vinculados à oportunidade
  const [anexos, setAnexos] = useState<AnexoOportunidade[]>([])
  const [isLoadingAnexos, setIsLoadingAnexos] = useState(false)
  const [isUploadingAnexo, setIsUploadingAnexo] = useState(false)
  const [deletingAnexoId, setDeletingAnexoId] = useState<string | null>(null)
  const drawerFileInputRef = React.useRef<HTMLInputElement>(null)

  // Edição inline dos dados da oportunidade
  const [isEditing, setIsEditing] = useState(false)
  const [titulo, setTitulo] = useState('')
  const [valorEstimado, setValorEstimado] = useState<string>('')
  const [proximaAcaoData, setProximaAcaoData] = useState('')
  const [proximaAcaoDescricao, setProximaAcaoDescricao] = useState('')
  const [documentoFaturamento, setDocumentoFaturamento] = useState<'CPF' | 'CNPJ' | 'AMBOS' | ''>(
    '',
  )

  // Modal de edição completa (AddDealModal em modo edit)
  const [editDealModalOpen, setEditDealModalOpen] = useState(false)

  // Modal Nova Atividade
  const [newAtivOpen, setNewAtivOpen] = useState(false)
  const [ativTipo, setAtivTipo] = useState<Atividade['tipo']>('Ligação')
  const [ativDescricao, setAtivDescricao] = useState('')
  const [ativVencimento, setAtivVencimento] = useState(
    new Date(Date.now() + 24 * 3600 * 1000).toISOString().split('T')[0],
  )
  const [isSavingAtiv, setIsSavingAtiv] = useState(false)

  // Exclusão com confirmação
  const [deleteConfirmOpen, setDeleteConfirmOpen] = useState(false)
  const [isDeleting, setIsDeleting] = useState(false)

  // Envio de e-mail pela ficha do negócio (conta Outlook conectada do próprio usuário)
  // Botão SEMPRE clicável: sem conexão → login Microsoft na hora; sem e-mail → mensagem.
  const [isEmailModalOpen, setIsEmailModalOpen] = useState(false)
  const [emailTarget, setEmailTarget] = useState<EmailComposerTarget | null>(null)
  const [historicoRefresh, setHistoricoRefresh] = useState(0)
  // Lock de fechamento: impede que o drawer seja desmontado em cascata quando um
  // submodal (e-mail, edição, etc.) está aberto sobre ele.
  const isSubModalOpenRef = useRef(false)
  const subModalCloseTimestampRef = useRef<number>(0)
  const markSubModalOpen = () => {
    isSubModalOpenRef.current = true
  }
  const markSubModalClosed = () => {
    isSubModalOpenRef.current = false
    subModalCloseTimestampRef.current = Date.now()
  }

  const fetchDetail = async (id: string) => {
    setIsLoading(true)
    try {
      const [opp, statusSets] = await Promise.all([
        pb.collection('oportunidades').getOne<Oportunidade>(id, {
          expand: 'marca_id,funil_id,equipe_id,cliente_b2b_id,cliente_b2c_id,vendedor_id',
        }),
        getClientStatusSets(),
      ])
      setWonOrgIds(statusSets.wonOrgIds)
      setWonPessoaIds(statusSets.wonPessoaIds)
      setOpportunity(opp)
      setTitulo(opp.titulo)
      setValorEstimado(opp.valor_estimado ? formatCurrencyString(opp.valor_estimado) : '')
      setProximaAcaoData(opp.proxima_acao_data ? extractPureDate(opp.proxima_acao_data) || '' : '')
      setProximaAcaoDescricao(opp.proxima_acao_descricao || '')
      setDocumentoFaturamento(opp.documento_faturamento || '')
      // Atividades associadas
      const ativList = await pb.collection('atividades').getFullList<Atividade>({
        filter: `oportunidade_id = "${id}"`,
        sort: 'data_vencimento',
        expand: 'responsavel_id',
      })
      setAtividades(ativList)

      // Anexos vinculados à oportunidade
      try {
        const anexosList = await listarAnexosOportunidade(id)
        setAnexos(anexosList)
      } catch (errAnx) {
        console.warn('Aviso ao carregar anexos da oportunidade:', errAnx)
        setAnexos([])
      }
      // Preferências de comunicação do cliente vinculado
      let prefFilter = ''
      const b2bId = opp.cliente_b2b_id || opp.organizacao_id
      const b2cId = opp.cliente_b2c_id || opp.pessoa_id
      if (b2bId) {
        prefFilter = `cliente_b2b_id = "${b2bId}"`
        // Se houver b2c vinculado explicitamente ou se a organização tiver pessoas associadas
        if (opp.expand?.cliente_b2c_id || opp.expand?.pessoa_id) {
          setLinkedPessoa(opp.expand?.cliente_b2c_id || opp.expand?.pessoa_id || null)
        } else if (b2cId) {
          try {
            const p = await pb.collection('pessoas').getOne<Pessoa>(b2cId)
            setLinkedPessoa(p)
          } catch {
            setLinkedPessoa(null)
          }
        } else {
          // Busca primeira pessoa vinculada à organização
          try {
            const orgPessoas = await pb.collection('pessoas').getFullList<Pessoa>({
              filter: `organizacao_id = "${b2bId}"`,
              sort: 'nome_completo',
              limit: 1,
            })
            setLinkedPessoa(orgPessoas[0] || null)
          } catch {
            setLinkedPessoa(null)
          }
        }
      } else if (b2cId) {
        prefFilter = `cliente_b2c_id = "${b2cId}"`
        setLinkedPessoa(null)
      } else {
        setLinkedPessoa(null)
      }

      if (prefFilter) {
        const prefList = await pb
          .collection('preferencias_comunicacao')
          .getFullList<PreferenciaComunicacao>({
            filter: prefFilter,
            expand: 'marca_id',
          })
        setPreferencias(prefList)
      } else {
        setPreferencias([])
      }
    } catch (err) {
      console.error('Erro ao buscar detalhes da oportunidade:', err)
    } finally {
      setIsLoading(false)
    }
  }

  useEffect(() => {
    if (opportunityId) {
      fetchDetail(opportunityId)
    } else {
      setOpportunity(null)
    }
  }, [opportunityId])

  const clienteB2B = opportunity?.expand?.organizacao_id || opportunity?.expand?.cliente_b2b_id
  const clienteB2C = opportunity?.expand?.pessoa_id || opportunity?.expand?.cliente_b2c_id
  const clienteNome = clienteB2B
    ? clienteB2B.razao_social
    : clienteB2C
      ? clienteB2C.nome_completo
      : 'Sem vínculo'
  const followStatus = getFollowUpStatus(opportunity?.proxima_acao_data)

  // Destinatário do e-mail: e-mail principal do cliente vinculado
  // (Pessoa → email_principal; Organização → email_principal)
  const emailTargetEmail =
    (clienteB2B?.email_principal || clienteB2C?.email_principal || null) ?? null

  // Fluxo do botão "Enviar e-mail" (sempre clicável): conexão/redator/mensagem
  // centralizados no hook compartilhado com as fichas de Pessoa/Organização.
  const { handleEnviarEmail, isBusy: isEmailFlowBusy } = useEnviarEmailFlow({
    // Lido no momento do clique: nunca um alvo defasado do render anterior.
    getTarget: () => ({
      nome: clienteB2B?.razao_social || clienteB2C?.nome_completo || '',
      email: emailTargetEmail,
    }),
    onSuccess: (target) => {
      setEmailTarget(target)
      markSubModalOpen()
      setIsEmailModalOpen(true)
    },
  })

  // Dica visível (sem depender de tooltip/title, que navegadores não exibem):
  // o aviso NÃO bloqueia o clique — apenas orienta o usuário. A checagem real
  // da conexão acontece no clique (hook), que inicia o login se necessário.
  const emailDisabledReason = !emailTargetEmail ? MSG_SEM_EMAIL : null

  // Alvo de registro no Histórico: derivado da oportunidade aberta.
  // (A exceção já existente vale: abrir o redator NÃO fecha o modal de negócio,
  // então o modal continua montado e o registro sai vinculado ao negócio.)
  const getAlvoHistorico = (): HistoricoEventTarget => ({
    marcaId: opportunity?.marca_id ?? null,
    oportunidadeId: opportunity?.id ?? null,
    pessoaId: opportunity?.expand?.cliente_b2c_id?.id || null,
    organizacaoId: opportunity?.expand?.cliente_b2b_id?.id || null,
  })

  const registrarEmailEnviado = async () => {
    const alvo = getAlvoHistorico()
    await registrarEventoHistorico({
      ...alvo,
      tipo_evento: 'email_enviado',
      conteudo: `E-mail enviado para ${emailTarget?.email || ''}${
        emailTarget?.nome ? ` (${emailTarget.nome})` : ''
      }`,
    })
    // Atualiza a aba Histórico imediatamente (o redator não fecha o modal de negócio)
    setHistoricoRefresh((k) => k + 1)
  }

  if (!opportunityId) return null

  const handleSaveOpportunity = async () => {
    if (!opportunity) return
    try {
      let pureAcaoData: string | null = null
      if (proximaAcaoData && proximaAcaoData.trim()) {
        pureAcaoData = extractPureDate(proximaAcaoData.trim())
      }

      await pb.collection('oportunidades').update(opportunity.id, {
        titulo,
        valor_estimado: parseCurrencyToNumber(valorEstimado),
        documento_faturamento: documentoFaturamento || null,
        proxima_acao_data: pureAcaoData,
        proxima_acao_descricao: proximaAcaoDescricao,
      })
      toast({
        title: 'Oportunidade atualizada',
        description: 'Os dados foram salvos com sucesso.',
      })
      setIsEditing(false)
      fetchDetail(opportunity.id)
      onUpdate()
    } catch (err: unknown) {
      const errObj = err as any
      const serverData = errObj?.data || errObj?.response?.data || {}
      const isTrava =
        serverData?.data?.proxima_acao_data ||
        String(errObj?.message || '').includes('TRAVA DE FOLLOW-UP') ||
        String(JSON.stringify(serverData)).includes('TRAVA DE FOLLOW-UP')

      if (isTrava) {
        toast({
          variant: 'destructive',
          title: 'Trava de Follow-up Ativa',
          description:
            'Não é permitido avançar ou salvar a oportunidade de etapa sem agendar uma próxima ação de follow-up com data.',
        })
      } else {
        const msg = err instanceof Error ? err.message : 'Erro ao salvar oportunidade'
        toast({
          variant: 'destructive',
          title: 'Falha ao atualizar',
          description: msg,
        })
      }
    }
  }

  const handleToggleAtividade = async (at: Atividade) => {
    try {
      const ficouConcluida = !at.concluida
      await pb.collection('atividades').update(at.id, {
        concluida: ficouConcluida,
      })
      // Histórico: registra conclusão (ou reabertura) da tarefa vinculada ao negócio
      await registrarEventoHistorico({
        ...getAlvoHistorico(),
        tipo_evento: ficouConcluida ? 'tarefa_concluida' : 'tarefa_criada',
        conteudo: ficouConcluida
          ? `Tarefa concluída: ${at.descricao || at.tipo}`
          : `Tarefa reaberta: ${at.descricao || at.tipo}`,
      })
      setHistoricoRefresh((k) => k + 1)
      fetchDetail(opportunityId)
      onUpdate()
    } catch (err) {
      console.error('Erro ao alternar atividade:', err)
    }
  }

  const handleCreateAtividade = async (e: React.FormEvent) => {
    e.preventDefault()
    if (!opportunity) return
    setIsSavingAtiv(true)
    try {
      let pureAtivVencimento: string | null = null
      if (ativVencimento && ativVencimento.trim()) {
        pureAtivVencimento = extractPureDate(ativVencimento.trim())
      }

      await pb.collection('atividades').create({
        marca_id: opportunity.marca_id,
        oportunidade_id: opportunity.id,
        responsavel_id: pb.authStore.record?.id,
        tipo: ativTipo,
        descricao: ativDescricao,
        data_vencimento: pureAtivVencimento,
        concluida: false,
      })

      // Se a oportunidade estava sem follow-up, atualiza automaticamente a próxima ação
      if (!opportunity.proxima_acao_data && pureAtivVencimento) {
        await pb.collection('oportunidades').update(opportunity.id, {
          proxima_acao_data: pureAtivVencimento,
          proxima_acao_descricao: ativDescricao,
        })
      }

      setNewAtivOpen(false)
      setAtivDescricao('')
      // Histórico: registra a criação da tarefa vinculada ao negócio
      await registrarEventoHistorico({
        ...getAlvoHistorico(),
        tipo_evento: 'tarefa_criada',
        conteudo: ativDescricao,
      })
      setHistoricoRefresh((k) => k + 1)
      toast({
        title: 'Atividade agendada',
        description: 'Nova tarefa inserida na esteira comercial.',
      })
      fetchDetail(opportunity.id)
      onUpdate()
    } catch (err: unknown) {
      const msg = err instanceof Error ? err.message : 'Erro ao criar atividade'
      toast({
        variant: 'destructive',
        title: 'Falha ao cadastrar atividade',
        description: msg,
      })
    } finally {
      setIsSavingAtiv(false)
    }
  }

  const handleToggleConsent = async (pref: PreferenciaComunicacao) => {
    const novoStatus = pref.status_consentimento === 'Opt-in' ? 'Opt-out' : 'Opt-in'
    try {
      await pb.collection('preferencias_comunicacao').update(pref.id, {
        status_consentimento: novoStatus,
        data_atualizacao: new Date().toISOString(),
      })
      toast({
        title: `Consentimento alterado para ${novoStatus}`,
        description: `Canal ${pref.canal} atualizado de acordo com a LGPD.`,
      })
      fetchDetail(opportunityId)
    } catch (err) {
      console.error('Erro ao alternar consentimento:', err)
    }
  }

  const handleUploadFilesFromDrawer = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const files = e.target.files
    if (!files || files.length === 0 || !opportunity) return
    const fileList = Array.from(files)
    const maxSizeBytes = 50 * 1024 * 1024

    setIsUploadingAnexo(true)
    let successCount = 0
    const failedNames: string[] = []

    for (const file of fileList) {
      if (file.size > maxSizeBytes) {
        failedNames.push(`${file.name} (excede 50MB)`)
        continue
      }
      try {
        await uploadAnexoOportunidade({
          oportunidadeId: opportunity.id,
          marcaId: opportunity.marca_id,
          file,
          criadoPorId: pb.authStore.record?.id,
        })
        successCount++
      } catch (err: any) {
        console.error(`Erro ao subir anexo ${file.name}:`, err)
        failedNames.push(file.name)
      }
    }

    if (successCount > 0) {
      toast({
        title: 'Anexo(s) enviado(s)',
        description: `${successCount} arquivo(s) adicionado(s) com sucesso.`,
      })
      try {
        const updatedList = await listarAnexosOportunidade(opportunity.id)
        setAnexos(updatedList)
      } catch (reErr) {
        console.warn('Erro ao recarregar anexos:', reErr)
      }
    }

    if (failedNames.length > 0) {
      toast({
        variant: 'destructive',
        title: 'Falha no upload',
        description: `Não foi possível anexar: ${failedNames.join(', ')}`,
      })
    }

    if (drawerFileInputRef.current) {
      drawerFileInputRef.current.value = ''
    }
    setIsUploadingAnexo(false)
  }

  const handleDeleteAnexoFromDrawer = async (anexoId: string) => {
    try {
      setDeletingAnexoId(anexoId)
      await excluirAnexo(anexoId)
      setAnexos((prev) => prev.filter((a) => a.id !== anexoId))
      toast({
        title: 'Anexo excluído',
        description: 'Documento removido da oportunidade.',
      })
    } catch (err: any) {
      console.error('Erro ao excluir anexo:', err)
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir anexo',
        description: err?.message || 'Falha ao remover arquivo.',
      })
    } finally {
      setDeletingAnexoId(null)
    }
  }

  const handleDeleteOpportunity = async () => {
    if (!opportunity) return
    setIsDeleting(true)
    try {
      // (a) Tentar excluir primeiro as atividades vinculadas
      try {
        const ativs = await pb.collection('atividades').getFullList({
          filter: `oportunidade_id = "${opportunity.id}"`,
          requestKey: null,
        })
        for (const at of ativs) {
          try {
            await pb.collection('atividades').delete(at.id)
          } catch (errAtiv) {
            console.warn(`[Atividades] Aviso ao excluir atividade vinculada ${at.id}:`, errAtiv)
          }
        }
      } catch (errListAtiv) {
        console.warn('Aviso ao consultar atividades para pré-exclusão:', errListAtiv)
      }

      // (b) Excluir a oportunidade
      await pb.collection('oportunidades').delete(opportunity.id)

      // (c) Em caso de sucesso, toast de sucesso fechando modal e drawer
      toast({
        title: 'Oportunidade excluída com sucesso',
        description: 'Registro e suas atividades vinculadas foram removidos da base comercial.',
      })
      setDeleteConfirmOpen(false)
      onClose()
      onUpdate()
    } catch (err: unknown) {
      console.error('Erro ao excluir oportunidade:', err)
      const errObj = err as { data?: { message?: string }; message?: string }
      const errorMsg =
        errObj?.data?.message ||
        errObj?.message ||
        'Não foi possível excluir a oportunidade. Verifique se possui permissão ou se existem outros vínculos pendentes.'
      toast({
        variant: 'destructive',
        title: 'Erro ao excluir oportunidade',
        description: errorMsg,
      })
    } finally {
      setIsDeleting(false)
    }
  }

  return (
    <>
      <Dialog
        open={!!opportunityId}
        onOpenChange={(open) => {
          if (open) return
          if (isSubModalOpenRef.current) return
          if (Date.now() - subModalCloseTimestampRef.current < 500) return
          onClose()
        }}
      >
        <DialogContent className="max-w-3xl w-full p-0 overflow-hidden bg-white rounded-2xl shadow-2xl border border-[#E3E7EB] sm:max-h-[92vh] flex flex-col">
          {isLoading || !opportunity ? (
            <div className="flex-1 flex flex-col items-center justify-center p-8 space-y-3 min-h-[300px]">
              <Loader2 className="w-8 h-8 animate-spin text-[#1B4F72]" />
              <p className="text-xs text-[#5D6D7E]">Carregando dados da negociação...</p>
            </div>
          ) : (
            <>
              {/* TOP HEADER */}
              <DialogHeader className="p-5 border-b border-[#D5DBDB] bg-slate-50/70 text-left shrink-0">
                <div className="flex items-center justify-between gap-3">
                  <div className="flex items-center space-x-2">
                    <span
                      className="w-3 h-3 rounded-full"
                      style={{
                        backgroundColor: opportunity.expand?.marca_id?.cor_destaque || '#1B4F72',
                      }}
                    />
                    <Badge
                      variant="outline"
                      className="text-[10px] font-bold border-[#D5DBDB] uppercase tracking-wider"
                    >
                      {opportunity.expand?.marca_id?.nome || 'NTC'}
                    </Badge>
                  </div>
                </div>

                <DialogTitle className="text-lg font-bold text-[#1C2833] mt-2">
                  {opportunity.titulo}
                </DialogTitle>
                <div className="flex flex-wrap items-center gap-3 text-xs text-[#5D6D7E] mt-1">
                  <span className="flex items-center">
                    {clienteB2B ? (
                      <Building2 className="w-3.5 h-3.5 mr-1 text-blue-600" />
                    ) : (
                      <User className="w-3.5 h-3.5 mr-1 text-emerald-600" />
                    )}
                    <strong>{clienteNome}</strong>
                  </span>
                  <span>•</span>
                  <span>Funil: {opportunity.expand?.funil_id?.nome_funil}</span>
                  <span>•</span>
                  <span className="font-bold text-[#1C2833]">
                    {formatCurrencyBRL(opportunity.valor_estimado)}
                  </span>
                </div>
              </DialogHeader>

              {/* TABS: DETALHES, ATIVIDADES, ANEXOS, LGPD */}
              <Tabs defaultValue="detalhes" className="flex-1 flex flex-col min-h-0">
                <div className="px-5 border-b border-[#D5DBDB] bg-white">
                  <TabsList className="h-11 bg-transparent p-0 space-x-4">
                    <TabsTrigger
                      value="detalhes"
                      className="text-xs font-semibold data-[state=active]:border-b-2 data-[state=active]:border-[#1B4F72] rounded-none px-1 py-2.5"
                    >
                      Detalhes
                    </TabsTrigger>
                    <TabsTrigger
                      value="atividades"
                      className="text-xs font-semibold data-[state=active]:border-b-2 data-[state=active]:border-[#1B4F72] rounded-none px-1 py-2.5"
                    >
                      Tarefas ({atividades.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="historico"
                      className="text-xs font-semibold data-[state=active]:border-b-2 data-[state=active]:border-[#1B4F72] rounded-none px-1 py-2.5"
                    >
                      Histórico
                    </TabsTrigger>
                    <TabsTrigger
                      value="anexos"
                      className="text-xs font-semibold data-[state=active]:border-b-2 data-[state=active]:border-[#1B4F72] rounded-none px-1 py-2.5"
                    >
                      Anexos ({anexos.length})
                    </TabsTrigger>
                    <TabsTrigger
                      value="lgpd"
                      className="text-xs font-semibold data-[state=active]:border-b-2 data-[state=active]:border-[#1B4F72] rounded-none px-1 py-2.5"
                    >
                      Consentimento LGPD
                    </TabsTrigger>
                  </TabsList>
                </div>
                {/* ABA 1: DETALHES */}
                <TabsContent value="detalhes" className="flex-1 overflow-y-auto p-5 space-y-5 m-0">
                  <div className="space-y-4">
                    <div className="flex items-center justify-between gap-2 flex-wrap">
                      <span className="text-xs font-bold uppercase tracking-wider text-[#5D6D7E]">
                        Dados da Negociação
                      </span>
                      <div className="flex items-center space-x-1">
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setIsEditing(!isEditing)}
                          className="text-xs h-7 border-[#D5DBDB]"
                        >
                          {isEditing ? 'Cancelar Edição' : 'Editar Oportunidade'}
                        </Button>
                        <Button
                          variant="outline"
                          size="sm"
                          type="button"
                          onClick={handleEnviarEmail}
                          aria-busy={isEmailFlowBusy}
                          aria-disabled={!emailTargetEmail}
                          className={cn(
                            'text-xs h-7 border-[#D5DBDB] text-slate-700 hover:bg-slate-100 font-semibold',
                            isEmailFlowBusy && 'opacity-60 pointer-events-none',
                          )}
                          title={emailDisabledReason ?? 'Enviar e-mail pela sua conta Outlook'}
                        >
                          <Mail className="w-3.5 h-3.5 mr-1 text-[#1B4F72]" />
                          Enviar e-mail
                        </Button>
                        {onDuplicate && (
                          <Button
                            variant="outline"
                            size="sm"
                            onClick={() => onDuplicate(opportunity)}
                            className="text-xs h-7 border-[#D5DBDB] text-slate-700 hover:bg-slate-100 font-semibold"
                            title="Duplicar negócio como cópia editável não salva"
                          >
                            <Copy className="w-3.5 h-3.5 mr-1 text-[#017848]" />
                            Duplicar
                          </Button>
                        )}
                        <Button
                          variant="outline"
                          size="sm"
                          onClick={() => setDeleteConfirmOpen(true)}
                          className="text-xs h-7 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 font-semibold"
                          title="Excluir negócio"
                        >
                          <Trash2 className="w-3.5 h-3.5 mr-1" />
                          Excluir
                        </Button>
                      </div>
                      {emailDisabledReason && (
                        <p className="w-full text-xs text-slate-400 text-right">
                          {emailDisabledReason}
                        </p>
                      )}
                    </div>

                    {isEditing ? (
                      <div className="space-y-3.5 p-4 bg-slate-50 border border-[#D5DBDB] rounded-lg">
                        <div className="space-y-1">
                          <Label className="text-xs font-medium text-[#1C2833]">
                            Título da Oportunidade
                          </Label>
                          <Input
                            value={titulo}
                            onChange={(e) => setTitulo(e.target.value)}
                            className="h-9 text-xs bg-white"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs font-medium text-[#1C2833]">
                            Valor Estimado (R$)
                          </Label>
                          <Input
                            type="text"
                            inputMode="numeric"
                            placeholder="0,00"
                            value={valorEstimado}
                            onChange={(e) => setValorEstimado(maskCurrency(e.target.value))}
                            className="h-9 text-xs bg-white"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs font-medium text-[#1C2833]">
                            Documento Fiscal para Fechamento / Faturamento
                          </Label>
                          <Select
                            value={documentoFaturamento}
                            onValueChange={(v) =>
                              setDocumentoFaturamento(v as 'CPF' | 'CNPJ' | 'AMBOS' | '')
                            }
                          >
                            <SelectTrigger className="h-9 text-xs bg-white">
                              <SelectValue placeholder="Selecione o documento de fechamento..." />
                            </SelectTrigger>
                            <SelectContent>
                              <SelectItem value="CPF">Pessoa Física (CPF)</SelectItem>
                              <SelectItem value="CNPJ">Organização (CNPJ)</SelectItem>
                              <SelectItem value="AMBOS">Ambos vinculados (CPF e CNPJ)</SelectItem>
                            </SelectContent>
                          </Select>
                          <p className="text-[10px] text-slate-500">
                            A decisão do documento fiscal ocorre no fechamento da negociação.
                          </p>
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs font-medium text-[#1C2833]">
                            Próxima Ação - Data
                          </Label>
                          <Input
                            type="date"
                            value={proximaAcaoData}
                            onChange={(e) => setProximaAcaoData(e.target.value)}
                            className="h-9 text-xs bg-white"
                          />
                        </div>

                        <div className="space-y-1">
                          <Label className="text-xs font-medium text-[#1C2833]">
                            Próxima Ação - Descrição
                          </Label>
                          <Input
                            value={proximaAcaoDescricao}
                            onChange={(e) => setProximaAcaoDescricao(e.target.value)}
                            placeholder="ex: Apresentar proposta comercial revisada"
                            className="h-9 text-xs bg-white"
                          />
                        </div>

                        <Button
                          onClick={handleSaveOpportunity}
                          className="w-full h-8 text-xs font-semibold bg-[#1B4F72] hover:bg-[#154360] text-white"
                        >
                          Salvar Alterações
                        </Button>
                      </div>
                    ) : (
                      <div className="grid grid-cols-2 gap-4 text-xs">
                        <div className="p-3 bg-slate-50 rounded-lg border border-[#D5DBDB]/60">
                          <p className="text-[10px] uppercase font-bold text-[#5D6D7E]">
                            Valor da Venda
                          </p>
                          <p className="text-sm font-bold text-[#1C2833] mt-0.5">
                            {formatCurrencyBRL(opportunity.valor_estimado)}
                          </p>
                        </div>
                        <div className="p-3 bg-slate-50 rounded-lg border border-[#D5DBDB]/60">
                          <p className="text-[10px] uppercase font-bold text-[#5D6D7E]">
                            Vendedor Responsável
                          </p>
                          <p className="text-sm font-semibold text-[#1C2833] mt-0.5 truncate">
                            {opportunity.expand?.vendedor_id?.name || 'Administrador NTC'}
                          </p>
                        </div>
                        <div className="col-span-2 p-3 bg-slate-50 rounded-lg border border-[#D5DBDB]/60">
                          <p className="text-[10px] uppercase font-bold text-[#5D6D7E]">
                            Decisão Fiscal de Faturamento
                          </p>
                          <p className="text-xs font-semibold text-[#1C2833] mt-0.5">
                            {opportunity.documento_faturamento === 'CPF'
                              ? 'Emitir por Pessoa Física (CPF)'
                              : opportunity.documento_faturamento === 'CNPJ'
                                ? 'Emitir por Organização (CNPJ)'
                                : opportunity.documento_faturamento === 'AMBOS'
                                  ? 'Emitir referenciando Ambos (Pessoa + Organização)'
                                  : 'A definir no fechamento da transação'}
                          </p>
                        </div>
                        <div className="col-span-2 p-3 bg-slate-50 rounded-lg border border-[#D5DBDB]/60">
                          <div className="flex items-center justify-between">
                            <p className="text-[10px] uppercase font-bold text-[#5D6D7E]">
                              Próximo Follow-up
                            </p>
                            {followStatus === 'missing' && (
                              <Badge className="bg-red-50 text-red-700 text-[10px]">Sem data</Badge>
                            )}
                            {followStatus === 'overdue' && (
                              <Badge className="bg-red-50 text-red-700 text-[10px]">Vencido</Badge>
                            )}
                            {followStatus === 'soon' && (
                              <Badge className="bg-amber-50 text-amber-800 text-[10px]">
                                Em 48h
                              </Badge>
                            )}
                            {followStatus === 'ok' && (
                              <Badge className="bg-emerald-50 text-emerald-800 text-[10px]">
                                Em dia
                              </Badge>
                            )}
                          </div>
                          <p className="text-xs font-semibold text-[#1C2833] mt-1">
                            {formatDateBR(opportunity.proxima_acao_data)}
                          </p>
                          <p className="text-xs text-[#5D6D7E] mt-0.5">
                            {opportunity.proxima_acao_descricao || 'Nenhuma descrição adicionada.'}
                          </p>
                        </div>
                      </div>
                    )}

                    {/* Dados do Cliente Vinculado */}
                    <div className="pt-2 border-t border-[#D5DBDB]/60 space-y-3">
                      {/* Bloco Organização (se houver B2B) */}
                      {clienteB2B && (
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-[#5D6D7E] flex items-center gap-1.5">
                              <Building2 className="w-3.5 h-3.5 text-blue-600" />
                              Organização B2B
                            </span>
                            {wonOrgIds.has(clienteB2B.id) ? (
                              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold">
                                Cliente
                              </Badge>
                            ) : (
                              <Badge className="bg-blue-50 text-blue-700 border-blue-200 text-[10px] font-bold">
                                Prospect
                              </Badge>
                            )}
                          </div>
                          <div className="mt-2 p-3 rounded-lg border border-[#D5DBDB] bg-white space-y-1.5 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="text-[#5D6D7E]">Razão Social:</span>
                              <span className="font-bold text-[#1C2833]">
                                {clienteB2B.razao_social || '—'}
                              </span>
                            </div>
                            {clienteB2B.nome_fantasia && (
                              <div className="flex items-center justify-between">
                                <span className="text-[#5D6D7E]">Nome Fantasia:</span>
                                <span className="text-[#1C2833]">{clienteB2B.nome_fantasia}</span>
                              </div>
                            )}
                            <div className="flex items-center justify-between">
                              <span className="text-[#5D6D7E]">CNPJ:</span>
                              <span className="font-mono text-[#1C2833]">
                                {clienteB2B.cnpj || '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[#5D6D7E]">E-mail Corporativo:</span>
                              <span className="text-[#1C2833]">
                                {clienteB2B.email_principal || '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[#5D6D7E]">Telefone:</span>
                              <span className="text-[#1C2833]">{clienteB2B.telefone || '—'}</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Bloco Pessoa Vinculada à Organização */}
                      {clienteB2B && (
                        <div className="pt-2 border-t border-slate-200/70">
                          <div className="flex items-center justify-between">
                            <div>
                              <span className="text-xs font-bold uppercase tracking-wider text-[#5D6D7E] flex items-center gap-1.5">
                                <User className="w-3.5 h-3.5 text-emerald-600" />
                                Pessoa Vinculada
                              </span>
                              <p className="text-[11px] text-[#5D6D7E]">
                                Contato-chave ou comprador técnico associado
                              </p>
                            </div>
                            {linkedPessoa &&
                              (wonPessoaIds.has(linkedPessoa.id) ? (
                                <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold">
                                  Cliente
                                </Badge>
                              ) : (
                                <Badge className="bg-blue-50 text-blue-700 border-blue-200 text-[10px] font-bold">
                                  Prospect
                                </Badge>
                              ))}
                          </div>
                          {linkedPessoa ? (
                            <div className="mt-2 p-3 rounded-lg border border-[#D5DBDB] bg-white space-y-1.5 text-xs">
                              <div className="flex items-center justify-between">
                                <span className="text-[#5D6D7E]">Nome Completo:</span>
                                <span className="font-bold text-[#1C2833]">
                                  {linkedPessoa.nome_completo}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-[#5D6D7E]">Cargo:</span>
                                <span className="font-semibold text-slate-800">
                                  {linkedPessoa.cargo || 'Não especificado'}
                                  {linkedPessoa.departamento && ` • ${linkedPessoa.departamento}`}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-[#5D6D7E]">E-mail:</span>
                                <span className="text-[#1C2833]">
                                  {linkedPessoa.email_principal || '—'}
                                </span>
                              </div>
                              <div className="flex items-center justify-between">
                                <span className="text-[#5D6D7E]">Telefone:</span>
                                <span className="text-[#1C2833]">
                                  {linkedPessoa.telefone || '—'}
                                </span>
                              </div>
                              {linkedPessoa.cpf && (
                                <div className="flex items-center justify-between">
                                  <span className="text-[#5D6D7E]">CPF:</span>
                                  <span className="font-mono text-[#1C2833]">
                                    {linkedPessoa.cpf}
                                  </span>
                                </div>
                              )}
                            </div>
                          ) : (
                            <div className="mt-2 p-3 text-center text-xs text-[#5D6D7E] border border-dashed border-[#D5DBDB] rounded-lg bg-slate-50/50">
                              Nenhuma pessoa vinculada a este negócio ou organização.
                            </div>
                          )}
                        </div>
                      )}

                      {/* B2C puro (só pessoa, sem organização) */}
                      {!clienteB2B && clienteB2C && (
                        <div>
                          <div className="flex items-center justify-between">
                            <span className="text-xs font-bold uppercase tracking-wider text-[#5D6D7E] flex items-center gap-1.5">
                              <User className="w-3.5 h-3.5 text-emerald-600" />
                              Ficha do Contato (Pessoa B2C)
                            </span>
                            {wonPessoaIds.has(clienteB2C.id) ? (
                              <Badge className="bg-emerald-50 text-emerald-700 border-emerald-200 text-[10px] font-bold">
                                Cliente
                              </Badge>
                            ) : (
                              <Badge className="bg-blue-50 text-blue-700 border-blue-200 text-[10px] font-bold">
                                Prospect
                              </Badge>
                            )}
                          </div>
                          <div className="mt-2 p-3 rounded-lg border border-[#D5DBDB] bg-white space-y-1.5 text-xs">
                            <div className="flex items-center justify-between">
                              <span className="text-[#5D6D7E]">Nome Completo:</span>
                              <span className="font-bold text-[#1C2833]">
                                {clienteB2C.nome_completo || '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[#5D6D7E]">CPF:</span>
                              <span className="font-mono text-[#1C2833]">
                                {clienteB2C.cpf || '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[#5D6D7E]">E-mail Pessoal:</span>
                              <span className="text-[#1C2833]">
                                {clienteB2C.email_principal || '—'}
                              </span>
                            </div>
                            <div className="flex items-center justify-between">
                              <span className="text-[#5D6D7E]">Telefone:</span>
                              <span className="text-[#1C2833]">{clienteB2C.telefone || '—'}</span>
                            </div>
                          </div>
                        </div>
                      )}

                      {/* Sem vínculo nenhum */}
                      {!clienteB2B && !clienteB2C && (
                        <div>
                          <span className="text-xs font-bold uppercase tracking-wider text-[#5D6D7E]">
                            Ficha do Contato
                          </span>
                          <div className="mt-2 p-3 text-center text-xs text-[#5D6D7E] border border-dashed border-[#D5DBDB] rounded-lg">
                            Nenhum contato ou organização vinculado a esta oportunidade.
                          </div>
                        </div>
                      )}
                    </div>
                  </div>
                </TabsContent>
                {/* ABA 2: ATIVIDADES */}
                <TabsContent
                  value="atividades"
                  className="flex-1 overflow-y-auto p-5 space-y-4 m-0"
                >
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-[#5D6D7E]">
                      Linha do Tempo de Atividades
                    </span>
                    <Button
                      size="sm"
                      onClick={() => setNewAtivOpen(true)}
                      className="text-xs h-7 bg-[#1B4F72] hover:bg-[#154360] text-white"
                    >
                      <Plus className="w-3.5 h-3.5 mr-1" />
                      Nova Atividade
                    </Button>
                  </div>

                  {atividades.length === 0 ? (
                    <div className="py-12 text-center text-xs text-[#5D6D7E] border border-dashed border-[#D5DBDB] rounded-lg">
                      <Clock className="w-8 h-8 mx-auto mb-2 text-slate-400 stroke-1" />
                      <p>Nenhuma atividade ou tarefa vinculada a esta negociação.</p>
                      <Button
                        variant="outline"
                        size="sm"
                        onClick={() => setNewAtivOpen(true)}
                        className="mt-3 text-xs"
                      >
                        Agendar Primeira Tarefa
                      </Button>
                    </div>
                  ) : (
                    <div className="space-y-2.5">
                      {atividades.map((at) => (
                        <div
                          key={at.id}
                          className="p-3 rounded-lg border border-[#D5DBDB] bg-white hover:bg-slate-50 transition-colors flex items-start space-x-3 text-xs"
                        >
                          <button
                            type="button"
                            onClick={() => handleToggleAtividade(at)}
                            className="mt-0.5 w-4 h-4 rounded border border-[#5D6D7E] hover:border-emerald-600 hover:bg-emerald-50 flex items-center justify-center shrink-0"
                          >
                            {at.concluida && (
                              <CheckCircle2 className="w-3.5 h-3.5 text-emerald-600" />
                            )}
                          </button>
                          <div className="flex-1 min-w-0">
                            <div className="flex items-center justify-between gap-2">
                              <Badge
                                variant="outline"
                                className="text-[10px] border-[#D5DBDB] font-semibold"
                              >
                                {at.tipo}
                              </Badge>
                              <span className="text-[11px] text-[#5D6D7E]">
                                Vencimento: {formatDateBR(at.data_vencimento)}
                              </span>
                            </div>
                            <p
                              className={`mt-1 font-medium ${
                                at.concluida ? 'line-through text-[#5D6D7E]' : 'text-[#1C2833]'
                              }`}
                            >
                              {at.descricao}
                            </p>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </TabsContent>
                {/* ABA: HISTÓRICO (linha do tempo de eventos do negócio) */}
                <TabsContent value="historico" className="flex-1 overflow-y-auto p-5 space-y-4 m-0">
                  {opportunityId && (
                    <HistoricoTimeline
                      opportunityId={opportunityId}
                      refreshKey={historicoRefresh}
                      pessoaId={clienteB2C?.id || null}
                      organizacaoId={clienteB2B?.id || null}
                    />
                  )}
                </TabsContent>
                {/* ABA 3: ANEXOS (POSICIONADA ENTRE ATIVIDADES E LGPD) */}
                <TabsContent value="anexos" className="flex-1 overflow-y-auto p-5 space-y-4 m-0">
                  <div className="flex items-center justify-between">
                    <div>
                      <span className="text-xs font-bold uppercase tracking-wider text-[#5D6D7E]">
                        Documentos Anexados ({anexos.length})
                      </span>
                      <p className="text-[11px] text-[#5D6D7E] mt-0.5">
                        Propostas comerciais, plantas, laudos, contratos e imagens do negócio.
                      </p>
                    </div>
                    <Button
                      size="sm"
                      disabled={isUploadingAnexo}
                      onClick={() => drawerFileInputRef.current?.click()}
                      className="text-xs h-7 bg-[#1B4F72] hover:bg-[#154360] text-white flex items-center space-x-1"
                    >
                      {isUploadingAnexo ? (
                        <>
                          <Loader2 className="w-3.5 h-3.5 animate-spin mr-1" />
                          <span>Enviando...</span>
                        </>
                      ) : (
                        <>
                          <Plus className="w-3.5 h-3.5 mr-1" />
                          <span>Anexar Arquivo</span>
                        </>
                      )}
                    </Button>
                  </div>

                  {/* Input de arquivo invisível para a aba */}
                  <input
                    ref={drawerFileInputRef}
                    type="file"
                    multiple
                    onChange={handleUploadFilesFromDrawer}
                    className="hidden"
                    accept=".pdf,.png,.jpg,.jpeg,.webp,.doc,.docx,.xls,.xlsx,.csv,.txt"
                  />

                  {/* Área rápida de upload com drag/drop visual */}
                  <div
                    onClick={() => !isUploadingAnexo && drawerFileInputRef.current?.click()}
                    className="p-4 border-2 border-dashed border-[#D5DBDB] hover:border-[#1B4F72] hover:bg-slate-50/70 rounded-xl cursor-pointer transition-colors text-center text-xs text-slate-600 space-y-1"
                  >
                    <UploadCloud className="w-6 h-6 mx-auto text-[#1B4F72]" />
                    <p className="font-semibold text-slate-800">
                      Clique aqui para selecionar documentos do seu computador
                    </p>
                    <p className="text-[11px] text-slate-400">
                      Formatos aceitos: PDF, DOCX, XLSX, PNG, JPG e outros (limite de 50MB por
                      arquivo)
                    </p>
                  </div>

                  {anexos.length === 0 ? (
                    <div className="py-10 text-center text-xs text-[#5D6D7E] border border-dashed border-[#D5DBDB] rounded-lg">
                      <Paperclip className="w-8 h-8 mx-auto mb-2 text-slate-300 stroke-1" />
                      <p>Nenhum documento anexado a este negócio ainda.</p>
                      <p className="text-[11px] text-slate-400 mt-1">
                        Adicione orçamentos, contratos assinados ou imagens de visitas técnicas.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {anexos.map((anx) => {
                        const fileUrl = getAnexoFileUrl(anx, { download: true })
                        const viewUrl = getAnexoFileUrl(anx, { download: false })
                        const uploaderName =
                          anx.expand?.criado_por_id?.name ||
                          anx.expand?.criado_por_id?.email ||
                          'Usuário do CRM'

                        return (
                          <div
                            key={anx.id}
                            className="p-3 rounded-lg border border-[#D5DBDB] bg-white hover:bg-slate-50 transition-colors flex items-center justify-between text-xs gap-3"
                          >
                            <div className="flex items-start space-x-3 min-w-0 flex-1">
                              <div className="w-8 h-8 rounded-lg bg-blue-50 border border-blue-100 flex items-center justify-center shrink-0 mt-0.5">
                                <FileText className="w-4 h-4 text-[#1B4F72]" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <a
                                  href={viewUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="font-bold text-[#1C2833] hover:text-[#1B4F72] hover:underline truncate block"
                                  title={anx.nome_original || anx.arquivo}
                                >
                                  {anx.nome_original || anx.arquivo}
                                </a>
                                <div className="flex flex-wrap items-center gap-2 text-[11px] text-[#5D6D7E] mt-0.5">
                                  <span>{formatFileSize(anx.tamanho)}</span>
                                  <span>•</span>
                                  <span>Anexado em {formatDateBR(anx.created)}</span>
                                  <span>•</span>
                                  <span className="truncate">Por {uploaderName}</span>
                                </div>
                              </div>
                            </div>

                            <div className="flex items-center space-x-1 shrink-0">
                              <a
                                href={fileUrl}
                                download={anx.nome_original || anx.arquivo}
                                className="inline-flex items-center justify-center h-8 px-2.5 rounded-lg border border-[#D5DBDB] bg-white hover:bg-slate-100 text-slate-700 font-semibold text-xs transition-colors"
                                title="Baixar arquivo"
                              >
                                <Download className="w-3.5 h-3.5 mr-1 text-[#1B4F72]" />
                                <span>Baixar</span>
                              </a>

                              <Button
                                type="button"
                                variant="outline"
                                size="sm"
                                disabled={deletingAnexoId === anx.id}
                                onClick={() => handleDeleteAnexoFromDrawer(anx.id)}
                                className="h-8 px-2 border-red-200 text-red-600 hover:bg-red-50 hover:text-red-700 text-xs"
                                title="Excluir anexo"
                              >
                                {deletingAnexoId === anx.id ? (
                                  <Loader2 className="w-3.5 h-3.5 animate-spin" />
                                ) : (
                                  <Trash2 className="w-3.5 h-3.5" />
                                )}
                              </Button>
                            </div>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </TabsContent>
                {/* ABA 4: LGPD CONSENTIMENTO */}{' '}
                <TabsContent value="lgpd" className="flex-1 overflow-y-auto p-5 space-y-4 m-0">
                  <div className="p-3 bg-blue-50/70 border border-blue-200 rounded-lg text-xs text-[#1B4F72] flex items-start space-x-2.5">
                    <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#1B4F72]" />
                    <div>
                      <p className="font-bold">Segregação de Consentimento por Marca (LGPD)</p>
                      <p className="text-[11px] text-blue-900/80 mt-0.5">
                        A autorização concedida para uma marca NÃO permite comunicação promocional
                        em nome de outra unidade da NTC. O descadastramento (opt-out) tem efeito
                        estrito sobre a marca sinalizada.
                      </p>
                    </div>
                  </div>

                  <span className="text-xs font-bold uppercase tracking-wider text-[#5D6D7E]">
                    Preferências Registradas
                  </span>

                  {preferencias.length === 0 ? (
                    <div className="p-6 text-center text-xs text-[#5D6D7E] border border-dashed border-[#D5DBDB] rounded-lg">
                      <p>Nenhum consentimento explícito cadastrado ainda para este cliente.</p>
                      <p className="text-[11px] mt-1">
                        Consulte a aba de Preferências LGPD para adicionar novo consentimento
                        formal.
                      </p>
                    </div>
                  ) : (
                    <div className="space-y-2">
                      {preferencias.map((pref) => {
                        const isOptIn = pref.status_consentimento === 'Opt-in'
                        return (
                          <div
                            key={pref.id}
                            className="p-3 rounded-lg border border-[#D5DBDB] bg-white flex items-center justify-between text-xs"
                          >
                            <div>
                              <div className="flex items-center space-x-2">
                                <span className="font-bold text-[#1C2833]">{pref.canal}</span>
                                <Badge
                                  className={`text-[10px] ${
                                    isOptIn
                                      ? 'bg-emerald-50 text-emerald-700 border-emerald-200'
                                      : 'bg-red-50 text-red-700 border-red-200'
                                  }`}
                                >
                                  {pref.status_consentimento}
                                </Badge>
                              </div>
                              <p className="text-[11px] text-[#5D6D7E] mt-0.5">
                                Marca: {pref.expand?.marca_id?.nome || 'Marca Ativa'} • Atualizado
                                em: {formatDateBR(pref.data_atualizacao || pref.updated)}
                              </p>
                            </div>
                            <Button
                              variant="outline"
                              size="sm"
                              onClick={() => handleToggleConsent(pref)}
                              className="text-[11px] h-7 border-[#D5DBDB]"
                            >
                              Alternar para {isOptIn ? 'Opt-out' : 'Opt-in'}
                            </Button>
                          </div>
                        )
                      })}
                    </div>
                  )}
                </TabsContent>
              </Tabs>
            </>
          )}
        </DialogContent>
      </Dialog>

      {/* MODAL NOVA ATIVIDADE */}
      <Dialog open={newAtivOpen} onOpenChange={setNewAtivOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-[#1C2833]">
              Nova Atividade Comercial
            </DialogTitle>
          </DialogHeader>
          <form onSubmit={handleCreateAtividade} className="space-y-3.5">
            <div className="space-y-1">
              <Label className="text-xs font-semibold text-[#5D6D7E]">Tipo de Atividade</Label>
              <Select value={ativTipo} onValueChange={(v) => setAtivTipo(v as Atividade['tipo'])}>
                <SelectTrigger className="h-9 text-xs">
                  <SelectValue />
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="Ligação">Ligação</SelectItem>
                  <SelectItem value="Reunião">Reunião</SelectItem>
                  <SelectItem value="Visita">Visita</SelectItem>
                  <SelectItem value="E-mail">E-mail</SelectItem>
                  <SelectItem value="WhatsApp">WhatsApp</SelectItem>
                  <SelectItem value="Outro">Outro</SelectItem>
                </SelectContent>
              </Select>
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold text-[#5D6D7E]">
                Descrição do Compromisso{' '}
                <span className="text-slate-400 font-normal">(opcional)</span>
              </Label>
              <Input
                value={ativDescricao}
                onChange={(e) => setAtivDescricao(e.target.value)}
                placeholder="ex: Apresentação de laudo técnico ou alinhamento (opcional)"
                className="h-9 text-xs"
              />
            </div>

            <div className="space-y-1">
              <Label className="text-xs font-semibold text-[#5D6D7E]">
                Data de Vencimento <span className="text-slate-400 font-normal">(opcional)</span>
              </Label>
              <Input
                type="date"
                value={ativVencimento}
                onChange={(e) => setAtivVencimento(e.target.value)}
                className="h-9 text-xs"
              />
            </div>

            <DialogFooter className="pt-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => setNewAtivOpen(false)}
                className="text-xs border-[#D5DBDB]"
              >
                Cancelar
              </Button>
              <Button
                type="submit"
                size="sm"
                disabled={isSavingAtiv}
                className="text-xs font-semibold bg-[#1B4F72] hover:bg-[#154360] text-white"
              >
                {isSavingAtiv ? 'Agendando...' : 'Agendar Atividade'}
              </Button>
            </DialogFooter>
          </form>
        </DialogContent>
      </Dialog>

      {/* CONFIRMAÇÃO DE EXCLUSÃO */}
      <Dialog open={deleteConfirmOpen} onOpenChange={setDeleteConfirmOpen}>
        <DialogContent className="sm:max-w-md">
          <DialogHeader>
            <DialogTitle className="text-base font-bold text-red-600">
              Excluir Oportunidade?
            </DialogTitle>
          </DialogHeader>
          <p className="text-xs text-[#5D6D7E]">
            Tem certeza de que deseja remover permanentemente esta oportunidade e seus vínculos
            comerciais? Esta ação será registrada no log de auditoria corporativo.
          </p>
          <DialogFooter className="pt-3">
            <Button
              variant="outline"
              size="sm"
              onClick={() => setDeleteConfirmOpen(false)}
              className="text-xs border-[#D5DBDB]"
            >
              Cancelar
            </Button>
            <Button
              variant="destructive"
              size="sm"
              disabled={isDeleting}
              onClick={handleDeleteOpportunity}
              className="text-xs font-semibold"
            >
              {isDeleting ? 'Excluindo...' : 'Sim, Excluir Oportunidade'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>

      {/* MODAL DE EDIÇÃO COMPLETA DO NEGÓCIO */}
      {opportunity && editDealModalOpen && (
        <AddDealModal
          open={editDealModalOpen}
          onOpenChange={(val) => {
            setEditDealModalOpen(val)
            if (val) markSubModalOpen()
            else markSubModalClosed()
          }}
          mode="edit"
          dealId={opportunity.id}
          defaultFunilId={opportunity.funil_id}
          defaultEtapaId={opportunity.etapa_id}
          defaultEtapaNome={opportunity.etapa_atual}
          initialValues={{
            titulo: opportunity.titulo,
            valor: opportunity.valor_estimado,
            funil_id: opportunity.funil_id,
            etapa_id: opportunity.etapa_id,
            etapa_atual: opportunity.etapa_atual,
            cliente_b2b_id: opportunity.cliente_b2b_id,
            cliente_b2c_id: opportunity.cliente_b2c_id,
            vendedor_id: opportunity.vendedor_id,
            documento_faturamento: opportunity.documento_faturamento,
            observacoes: opportunity.observacoes,
            origem: opportunity.origem,
            id_canal_origem: opportunity.id_canal_origem,
            cidade: opportunity.cidade,
            estado: opportunity.estado,
            pais: opportunity.pais,
            cidade_entrega: opportunity.cidade_entrega,
            estado_entrega: opportunity.estado_entrega,
            pais_entrega: opportunity.pais_entrega,
            proxima_acao_data: opportunity.proxima_acao_data,
            proxima_acao_descricao: opportunity.proxima_acao_descricao,
            data_fechamento_esperada: opportunity.data_fechamento_esperada,
            tipo_cliente: opportunity.tipo_cliente,
          }}
          onSuccess={() => {
            markSubModalClosed()
            fetchDetail(opportunity.id)
            onUpdate()
          }}
        />
      )}

      {/* MODAL ENVIO DE E-MAIL (conta Outlook conectada do próprio usuário) */}
      <EmailComposerModal
        open={isEmailModalOpen}
        onOpenChange={(val) => {
          setIsEmailModalOpen(val)
          if (!val) markSubModalClosed()
        }}
        target={emailTarget}
        onEmailEnviado={registrarEmailEnviado}
      />
    </>
  )
}

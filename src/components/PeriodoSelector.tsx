// src/components/PeriodoSelector.tsx
// Seletor de período da página de Relatórios (padrão Pipedrive): dropdown com busca interna.
import { useMemo, useState } from 'react'
import { Check, ChevronDown, Search } from 'lucide-react'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { cn } from '@/lib/utils'
import {
  PERIODO_OPCOES,
  personalizadoValido,
  type PeriodoCustom,
  type PeriodoKey,
} from '@/lib/periodoRelatorio'

interface PeriodoSelectorProps {
  value: PeriodoKey
  onChange: (value: PeriodoKey) => void
  custom: PeriodoCustom
  onCustomChange: (custom: PeriodoCustom) => void
}

const normalizarTexto = (s: string) =>
  s
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()

export function PeriodoSelector({ value, onChange, custom, onCustomChange }: PeriodoSelectorProps) {
  const [open, setOpen] = useState(false)
  const [busca, setBusca] = useState('')

  const labelAtual = PERIODO_OPCOES.find((o) => o.value === value)?.label ?? ''

  const opcoesFiltradas = useMemo(() => {
    const termo = normalizarTexto(busca.trim())
    return PERIODO_OPCOES.filter((o) => normalizarTexto(o.label).includes(termo))
  }, [busca])

  const customInvalido = value === 'personalizar' && !personalizadoValido(custom)

  return (
    <div className="flex flex-wrap items-end gap-3">
      <div className="flex flex-col gap-1">
        <Label htmlFor="relatorio-periodo" className="text-xs font-semibold text-[#5D6D7E]">
          Período
        </Label>
        <Popover
          open={open}
          onOpenChange={(o) => {
            setOpen(o)
            if (!o) setBusca('')
          }}
        >
          <PopoverTrigger asChild>
            <button
              id="relatorio-periodo"
              type="button"
              aria-haspopup="listbox"
              aria-expanded={open}
              className="flex h-9 w-56 items-center justify-between gap-2 rounded-md border border-[#D5DBDB] bg-white px-3 text-xs font-semibold text-[#1C2833] shadow-xs hover:bg-slate-50 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4F72]/40"
            >
              <span className="truncate">{labelAtual}</span>
              <ChevronDown className="w-3.5 h-3.5 text-[#5D6D7E] shrink-0" aria-hidden="true" />
            </button>
          </PopoverTrigger>
          <PopoverContent align="start" className="w-64 p-2 rounded-xl border-[#D5DBDB]">
            <div className="relative mb-2">
              <Search
                className="absolute left-2.5 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-[#5D6D7E]"
                aria-hidden="true"
              />
              <Input
                type="search"
                placeholder="Buscar..."
                aria-label="Buscar período"
                autoComplete="off"
                value={busca}
                onChange={(e) => setBusca(e.target.value)}
                className="h-8 pl-8 text-xs"
              />
            </div>
            <div role="listbox" aria-label="Opções de período" className="max-h-72 overflow-y-auto">
              {opcoesFiltradas.map((o) => {
                const ativo = o.value === value
                return (
                  <button
                    key={o.value}
                    type="button"
                    role="option"
                    aria-selected={ativo}
                    onClick={() => {
                      onChange(o.value)
                      setOpen(false)
                      setBusca('')
                    }}
                    className={cn(
                      'flex w-full items-center justify-between gap-2 rounded-md px-2.5 py-2 text-left text-xs focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#1B4F72]/40',
                      ativo
                        ? 'bg-sky-100 font-semibold text-[#1B4F72]'
                        : 'text-[#1C2833] hover:bg-slate-50',
                    )}
                  >
                    <span>{o.label}</span>
                    {ativo && <Check className="w-3.5 h-3.5 shrink-0" aria-hidden="true" />}
                  </button>
                )
              })}
              {opcoesFiltradas.length === 0 && (
                <p className="px-2.5 py-2 text-xs text-[#5D6D7E]">Nenhum período encontrado</p>
              )}
            </div>
          </PopoverContent>
        </Popover>
      </div>

      {value === 'personalizar' && (
        <>
          <div className="flex flex-col gap-1">
            <Label
              htmlFor="relatorio-periodo-inicio"
              className="text-xs font-semibold text-[#5D6D7E]"
            >
              Data inicial
            </Label>
            <Input
              id="relatorio-periodo-inicio"
              type="date"
              autoComplete="off"
              value={custom.inicio}
              onChange={(e) => onCustomChange({ ...custom, inicio: e.target.value })}
              className="h-9 w-44 text-xs bg-white"
            />
          </div>
          <div className="flex flex-col gap-1">
            <Label htmlFor="relatorio-periodo-fim" className="text-xs font-semibold text-[#5D6D7E]">
              Data final
            </Label>
            <Input
              id="relatorio-periodo-fim"
              type="date"
              autoComplete="off"
              value={custom.fim}
              onChange={(e) => onCustomChange({ ...custom, fim: e.target.value })}
              className="h-9 w-44 text-xs bg-white"
            />
          </div>
          {customInvalido && (
            <p role="alert" className="text-[11px] text-red-600 self-center">
              Informe as duas datas, com a inicial anterior ou igual à final.
            </p>
          )}
        </>
      )}
    </div>
  )
}

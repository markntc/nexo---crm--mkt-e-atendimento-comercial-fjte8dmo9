// src/components/InfoHint.tsx
import { Info } from 'lucide-react'
import { Tooltip, TooltipContent, TooltipProvider, TooltipTrigger } from '@/components/ui/tooltip'

interface InfoHintProps {
  /** Título do card, usado no nome acessível do botão. */
  titulo: string
  /** Descrição de como o número/lista é calculado. */
  texto: string
}

/** Ícone ⓘ com tooltip de descrição, padrão visual dos cards do sistema. */
export function InfoHint({ titulo, texto }: InfoHintProps) {
  return (
    <TooltipProvider>
      <Tooltip>
        <TooltipTrigger asChild>
          <button
            type="button"
            aria-label={`Como é calculado: ${titulo}`}
            className="inline-flex shrink-0 rounded-full text-slate-400 hover:text-slate-600 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[#017848]"
          >
            <Info className="w-3.5 h-3.5" />
          </button>
        </TooltipTrigger>
        <TooltipContent side="top" align="start" avoidCollisions className="text-xs max-w-xs">
          {texto}
        </TooltipContent>
      </Tooltip>
    </TooltipProvider>
  )
}

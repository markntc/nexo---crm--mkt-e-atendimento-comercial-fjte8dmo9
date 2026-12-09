// src/lib/periodoRelatorio.ts
// Períodos do seletor da página de Relatórios (padrão Pipedrive).

export type PeriodoKey =
  | 'hoje'
  | 'este_mes'
  | 'mes_passado'
  | 'este_trimestre'
  | 'trimestre_anterior'
  | 'este_ano'
  | 'personalizar'

export const PERIODO_OPCOES: ReadonlyArray<{ value: PeriodoKey; label: string }> = [
  { value: 'hoje', label: 'Hoje' },
  { value: 'este_mes', label: 'Este mês' },
  { value: 'mes_passado', label: 'Mês passado' },
  { value: 'este_trimestre', label: 'Este trimestre' },
  { value: 'trimestre_anterior', label: 'Trimestre anterior' },
  { value: 'este_ano', label: 'Este ano' },
  { value: 'personalizar', label: 'Personalizar' },
]

export const PERIODO_PADRAO: PeriodoKey = 'este_ano'

/** Datas do modo "Personalizar" no formato YYYY-MM-DD (campo type="date"). */
export interface PeriodoCustom {
  inicio: string
  fim: string
}

export interface IntervaloPeriodo {
  inicio: Date
  fim: Date
}

const pad = (n: number) => String(n).padStart(2, '0')

const paraISO = (d: Date) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`

const inicioDoDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 0, 0, 0, 0)

const fimDoDia = (d: Date) => new Date(d.getFullYear(), d.getMonth(), d.getDate(), 23, 59, 59, 999)

export function periodoCustomPadrao(agora: Date = new Date()): PeriodoCustom {
  return {
    inicio: paraISO(new Date(agora.getFullYear(), agora.getMonth(), 1)),
    fim: paraISO(agora),
  }
}

/** Converte o intervalo do período escolhido em datas locais (início e fim inclusivos). */
export function resolverIntervalo(
  key: PeriodoKey,
  custom: PeriodoCustom,
  agora: Date = new Date(),
): IntervaloPeriodo {
  const y = agora.getFullYear()
  const m = agora.getMonth()

  switch (key) {
    case 'hoje':
      return { inicio: inicioDoDia(agora), fim: fimDoDia(agora) }
    case 'este_mes':
      return { inicio: new Date(y, m, 1), fim: fimDoDia(new Date(y, m + 1, 0)) }
    case 'mes_passado':
      return { inicio: new Date(y, m - 1, 1), fim: fimDoDia(new Date(y, m, 0)) }
    case 'este_trimestre': {
      const q = Math.floor(m / 3) * 3
      return { inicio: new Date(y, q, 1), fim: fimDoDia(new Date(y, q + 3, 0)) }
    }
    case 'trimestre_anterior': {
      const q = Math.floor(m / 3) * 3 - 3
      return { inicio: new Date(y, q, 1), fim: fimDoDia(new Date(y, q + 3, 0)) }
    }
    case 'este_ano':
      return { inicio: new Date(y, 0, 1), fim: fimDoDia(new Date(y, 11, 31)) }
    case 'personalizar':
    default:
      // Datas vazias ou invertidas resultam em NaN/intervalo vazio: nenhum registro entra
      return {
        inicio: custom.inicio ? new Date(`${custom.inicio}T00:00:00`) : new Date(NaN),
        fim: custom.fim ? new Date(`${custom.fim}T23:59:59.999`) : new Date(NaN),
      }
  }
}

/** Personalizar só é válido com as duas datas preenchidas e início <= fim. */
export function personalizadoValido(custom: PeriodoCustom): boolean {
  return !!custom.inicio && !!custom.fim && custom.inicio <= custom.fim
}

/** Verifica se uma data (string do PocketBase) cai dentro do intervalo. */
export function dentroDoIntervalo(
  valor: string | null | undefined,
  intervalo: IntervaloPeriodo,
): boolean {
  if (!valor) return false
  const t = new Date(valor.includes('T') ? valor : valor.replace(' ', 'T')).getTime()
  if (Number.isNaN(t)) return false
  return t >= intervalo.inicio.getTime() && t <= intervalo.fim.getTime()
}

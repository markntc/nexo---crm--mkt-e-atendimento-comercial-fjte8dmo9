// pocketbase/migrations/0029_backfill_historico_e_datas_status.js
// Backfill retroativo do histórico de negócios (histórico completo do CRM):
//
// 1) Cria evento 'negocio_criado' na collection historico_eventos para TODOS os
//    negócios existentes que ainda não o tenham, com a data de criação real do
//    registro (created). Idempotente: em banco vazio não faz nada.
// 2) Adiciona os campos data_ganho / data_perda na collection oportunidades.
//    Negócios já ganhos/perdidos sem essas datas recebem a data da última
//    atualização (aproximação — a data exata nunca foi guardada) e ganham um
//    evento 'mudanca_status' ("Ganho"/"Perdido") no histórico com essa data.
//
// Idempotente: re-executar não duplica eventos nem reescreve datas existentes.
migrate(
  (app) => {
    const oppCol = app.findCollectionByNameOrId('oportunidades')
    let colunaNova = false

    // --- 1. Campos data_ganho / data_perda -------------------------------------
    if (!oppCol.fields.getByName('data_ganho')) {
      oppCol.fields.add(new DateField({ name: 'data_ganho' }))
      colunaNova = true
    }
    if (!oppCol.fields.getByName('data_perda')) {
      oppCol.fields.add(new DateField({ name: 'data_perda' }))
      colunaNova = true
    }
    if (colunaNova) {
      app.save(oppCol)
      console.log('[migracao_0029] Campos data_ganho/data_perda adicionados a oportunidades')
    }

    const etapasCache = {} // funilId -> [{ id, nome, is_won, is_lost, ordem }]
    const etapasDoFunil = (funilId) => {
      if (etapasCache[funilId]) return etapasCache[funilId]
      let lista = []
      try {
        lista = app.findRecordsByFilter('etapas_funil', `funil_id = "${funilId}"`, 'ordem', 500, 0)
      } catch (_) {}
      etapasCache[funilId] = lista
      return lista
    }

    // Heurística idêntica à de relationshipStatus.ts (fallback quando o negócio
    // não tem etapa_id ou a etapa não existe mais).
    const nomesWon = new Set([
      'ganho',
      'fechado',
      'fechado ganho',
      'pedido efetivado',
      'venda ganha',
      'concluído',
      'faturado',
    ])
    const nomesLost = new Set(['perdido', 'fechado perdido', 'perdido', 'cancelado', 'descartado'])

    // --- 2. Backfill dos negócios existentes -----------------------------------
    let criadosCount = 0
    let statusCount = 0
    const opps = app.findRecordsByFilter('oportunidades', '1=1', 'created', 0, 0)
    console.log(`[migracao_0029] Backfill: ${opps.length} negócio(s) para processar`)

    for (const opp of opps) {
      const oppId = opp.id
      const marcaId = opp.getString('marca_id') || null
      const clienteB2bId = opp.getString('cliente_b2b_id') || null
      const clienteB2cId = opp.getString('cliente_b2c_id') || null

      // Busca eventos já existentes para o negócio (dedup por tipo)
      let tiposExistentes = new Set()
      try {
        const evs = app.findRecordsByFilter(
          'historico_eventos',
          `oportunidade_id = "${oppId}"`,
          'created',
          500,
          0,
        )
        for (const ev of evs) tiposExistentes.add(ev.getString('tipo_evento'))
      } catch (_) {}

      // --- 2a. Evento negocio_criado (data real de criação do registro) ------
      if (!tiposExistentes.has('negocio_criado')) {
        const ev = new Record(app.findCollectionByNameOrId('historico_eventos'))
        ev.set('marca_id', marcaId)
        ev.set('oportunidade_id', oppId)
        ev.set('pessoa_id', clienteB2cId)
        ev.set('organizacao_id', clienteB2bId)
        ev.set('tipo_evento', 'negocio_criado')
        ev.set('conteudo', `Negócio criado: "${opp.getString('titulo') || 'Sem título'}"`)
        ev.set('created', opp.getDateTime('created'))
        app.save(ev)
        criadosCount++
      }

      // --- 2b. Negócios ganhos/perdidos sem data: backfill de data + evento ---
      const funilId = opp.getString('funil_id') || ''
      const etapas = funilId ? etapasDoFunil(funilId) : []

      // Resolve etapa atual do negócio (por etapa_id ou pelo nome)
      let etapaAtualRec = null
      const etapaId = opp.getString('etapa_id') || ''
      const etapaNome = String(opp.getString('etapa_atual') || '')
        .toLowerCase()
        .trim()
      if (etapaId) {
        for (const et of etapas) {
          if (et.id === etapaId) {
            etapaAtualRec = et
            break
          }
        }
      }
      if (!etapaAtualRec && etapaNome) {
        for (const et of etapas) {
          if (
            String(et.getString('nome') || '')
              .toLowerCase()
              .trim() === etapaNome
          ) {
            etapaAtualRec = et
            break
          }
        }
      }

      const isWon =
        Boolean(opp.getBool('is_won')) ||
        Boolean(etapaAtualRec?.getBool('is_won')) ||
        nomesWon.has(etapaNome)
      const isLost =
        Boolean(opp.getBool('is_lost')) ||
        Boolean(etapaAtualRec?.getBool('is_lost')) ||
        nomesLost.has(etapaNome)
      if (!isWon && !isLost) continue

      // Data de ganho/perda: a data exata nunca foi guardada — aproximação com a
      // última atualização do registro.
      const dataRef = opp.getDateTime('updated')
      const campoData = isWon ? 'data_ganho' : 'data_perda'

      const precisaData = isWon ? !opp.getDateTime('data_ganho') : !opp.getDateTime('data_perda')
      const precisaEvento = isWon
        ? !tiposExistentes.has('mudanca_status_ganho')
        : !tiposExistentes.has('mudanca_status_perdido')

      if (!precisaData && !precisaEvento) continue

      // Releitura: evita sobrepor evento criado pela 2a (mesma passada)
      if (precisaData) {
        opp.set(campoData, dataRef)
        // Limpa o campo complementar para o negócio ficar coerente
        const campoOposto = isWon ? 'data_perda' : 'data_ganho'
        if (opp.getDateTime(campoOposto)) opp.set(campoOposto, null)
        app.save(opp)
      }

      if (precisaEvento) {
        const colHist = app.findCollectionByNameOrId('historico_eventos')
        const ev = new Record(colHist)
        ev.set('marca_id', marcaId)
        ev.set('oportunidade_id', oppId)
        ev.set('pessoa_id', clienteB2cId)
        ev.set('organizacao_id', clienteB2bId)
        ev.set('tipo_evento', 'mudanca_status')
        ev.set(
          'conteudo',
          isWon ? 'Status alterado: Aberto → Ganho' : 'Status alterado: Aberto → Perdido',
        )
        ev.set('created', dataRef)
        app.save(ev)
        statusCount++
      }
    }

    console.log(
      `[migracao_0029] Backfill concluído: ${criadosCount} evento(s) negocio_criado; ${statusCount} evento(s) mudanca_status`,
    )
  },
  (app) => {
    // Down: remove os campos (os eventos retroativos ficam — são histórico)
    const oppCol = app.findCollectionByNameOrId('oportunidades')
    if (oppCol.fields.getByName('data_ganho')) oppCol.fields.removeByName('data_ganho')
    if (oppCol.fields.getByName('data_perda')) oppCol.fields.removeByName('data_perda')
    app.save(oppCol)
  },
)

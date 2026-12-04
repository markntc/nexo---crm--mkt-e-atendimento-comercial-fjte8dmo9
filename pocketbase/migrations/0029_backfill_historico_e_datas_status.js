// pocketbase/migrations/0029_backfill_historico_e_datas_status.js
// Backfill retroativo do histórico de negócios (histórico completo do CRM):
//
// 1) Corrige o índice de dedup de e-mails: substitui o índice único simples em
//    email_message_id (criado pela 0028) por um índice PARCIAL exclusivo — único
//    apenas quando email_message_id está preenchido. Sem isso, todo evento que
//    não é e-mail (negocio_criado, mudanca_status...) fica com string vazia e o
//    segundo registro falha com "email_message_id: Value must be unique".
// 2) Adiciona os campos data_ganho / data_perda na collection oportunidades.
// 3) Backfill idempotente (conferir antes de inserir — pode rodar N vezes):
//    - evento 'negocio_criado' para TODO negócio que não o tenha, com a data
//      real de criação do registro (created);
//    - negócios ganhos/perdidos sem data recebem a data da última atualização
//      (aproximação — a data exata nunca foi guardada) e um evento
//      'mudanca_status' ("Ganho"/"Perdido") com essa data.
//
// Os eventos retroativos são inseridos por SQL cru para que o campo 'created'
// receba a DATA DO EVENTO (o autodate sobrescreve o valor no Record API).
// Re-executar a migração não duplica eventos nem reescreve datas existentes.
migrate(
  (app) => {
    // ------------------------------------------------------------------
    // 1. Índice parcial exclusivo em email_message_id (corrige a 0028)
    // ------------------------------------------------------------------
    const colHist = app.findCollectionByNameOrId('historico_eventos')
    let indiceCorrigido = false
    try {
      colHist.removeIndex('idx_historico_email_message')
      indiceCorrigido = true
    } catch (_) {}
    colHist.indexes = colHist.indexes.filter((idx) => !idx.includes('idx_historico_email_message'))
    const indiceParcial =
      "CREATE UNIQUE INDEX `idx_historico_email_message` ON `historico_eventos` (`email_message_id`) WHERE `email_message_id` != '' AND `email_message_id` IS NOT NULL"
    if (colHist.indexes.indexOf(indiceParcial) === -1) {
      colHist.indexes.push(indiceParcial)
      indiceCorrigido = true
    }
    if (indiceCorrigido) {
      app.save(colHist)
      console.log('[migracao_0029] Índice email_message_id convertido para parcial exclusivo')
    }

    // ------------------------------------------------------------------
    // 2. Campos data_ganho / data_perda em oportunidades
    // ------------------------------------------------------------------
    const oppCol = app.findCollectionByNameOrId('oportunidades')
    let colunaNova = false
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

    // ------------------------------------------------------------------
    // Helpers do backfill
    // ------------------------------------------------------------------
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
    const nomesLost = new Set(['perdido', 'fechado perdido', 'cancelado', 'descartado'])

    // Inserção por SQL cru: permite gravar 'created' com a data do evento
    // (o autodate do PocketBase sobrescreve o valor no Record API).
    const gerarId = () => {
      const alfabeto = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
      let s = ''
      for (let i = 0; i < 15; i++) {
        s += alfabeto.charAt(Math.floor(Math.random() * alfabeto.length))
      }
      return s
    }
    const esc = (v) => (v == null ? 'NULL' : "'" + String(v).replace(/'/g, "''") + "'")

    const inserirEvento = (campos, dataEvento) => {
      const sql =
        'INSERT INTO historico_eventos ' +
        '(id, marca_id, oportunidade_id, pessoa_id, organizacao_id, tipo_evento, autor_id, conteudo, email_message_id, email_direcao, email_de, email_para, email_assunto, email_data, funil_id, etapa_origem_nome, etapa_destino_nome, created) ' +
        'VALUES (' +
        [
          esc(gerarId()),
          esc(campos.marca_id),
          esc(campos.oportunidade_id),
          esc(campos.pessoa_id),
          esc(campos.organizacao_id),
          esc(campos.tipo_evento),
          esc(campos.autor_id),
          esc(campos.conteudo),
          esc(campos.email_message_id),
          esc(campos.email_direcao),
          esc(campos.email_de),
          esc(campos.email_para),
          esc(campos.email_assunto),
          esc(campos.email_data),
          esc(campos.funil_id),
          esc(campos.etapa_origem_nome),
          esc(campos.etapa_destino_nome),
          esc(dataEvento),
        ].join(', ') +
        ')'
      app.db().newQuery(sql).execute()
    }

    // ------------------------------------------------------------------
    // 3. Backfill dos negócios existentes (idempotente)
    // ------------------------------------------------------------------
    let criadosCount = 0
    let statusCount = 0
    const opps = app.findRecordsByFilter('oportunidades', '1=1', 'created', 0, 0)
    console.log(`[migracao_0029] Backfill: ${opps.length} negócio(s) para processar`)

    for (const opp of opps) {
      const oppId = opp.id
      const marcaId = opp.getString('marca_id') || null
      const clienteB2bId = opp.getString('cliente_b2b_id') || null
      const clienteB2cId = opp.getString('cliente_b2c_id') || null

      // Dedup: eventos já existentes para o negócio (checa ANTES de inserir)
      const tiposExistentes = new Set()
      const statusGanhoRegistrado = { v: false }
      const statusPerdidoRegistrado = { v: false }
      try {
        const evs = app.findRecordsByFilter(
          'historico_eventos',
          `oportunidade_id = "${oppId}"`,
          'created',
          500,
          0,
        )
        for (const ev of evs) {
          const tipo = ev.getString('tipo_evento')
          tiposExistentes.add(tipo)
          if (tipo === 'mudanca_status') {
            const conteudo = String(ev.getString('conteudo') || '')
            if (conteudo.indexOf('→ Ganho') !== -1 || conteudo.indexOf('-> Ganho') !== -1) {
              statusGanhoRegistrado.v = true
            }
            if (conteudo.indexOf('→ Perdido') !== -1 || conteudo.indexOf('-> Perdido') !== -1) {
              statusPerdidoRegistrado.v = true
            }
          }
        }
      } catch (_) {}

      // --- 3a. Evento negocio_criado (data real de criação do registro) ------
      if (!tiposExistentes.has('negocio_criado')) {
        inserirEvento(
          {
            marca_id: marcaId,
            oportunidade_id: oppId,
            pessoa_id: clienteB2cId,
            organizacao_id: clienteB2bId,
            tipo_evento: 'negocio_criado',
            autor_id: null,
            conteudo: `Negócio criado: "${opp.getString('titulo') || 'Sem título'}"`,
          },
          opp.getDateTime('created').string(),
        )
        criadosCount++
      }

      // --- 3b. Negócios ganhos/perdidos sem data: backfill de data + evento ---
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
      const precisaEvento = isWon ? !statusGanhoRegistrado.v : !statusPerdidoRegistrado.v

      if (!precisaData && !precisaEvento) continue

      if (precisaData) {
        opp.set(campoData, dataRef)
        // Limpa o campo complementar para o negócio ficar coerente
        const campoOposto = isWon ? 'data_perda' : 'data_ganho'
        if (opp.getDateTime(campoOposto)) opp.set(campoOposto, null)
        app.save(opp)
      }

      if (precisaEvento) {
        inserirEvento(
          {
            marca_id: marcaId,
            oportunidade_id: oppId,
            pessoa_id: clienteB2cId,
            organizacao_id: clienteB2bId,
            tipo_evento: 'mudanca_status',
            autor_id: null,
            conteudo: isWon
              ? 'Status alterado: Aberto → Ganho'
              : 'Status alterado: Aberto → Perdido',
          },
          dataRef.string(),
        )
        statusCount++
      }
    }

    console.log(
      `[migracao_0029] Backfill concluído: ${criadosCount} evento(s) negocio_criado; ${statusCount} evento(s) mudanca_status`,
    )
  },
  (app) => {
    // Down: remove os campos (os eventos retroativos ficam — são histórico;
    // o índice parcial permanece, pois voltar ao índice simples quebraria os
    // registros com email_message_id vazio).
    const oppCol = app.findCollectionByNameOrId('oportunidades')
    if (oppCol.fields.getByName('data_ganho')) oppCol.fields.removeByName('data_ganho')
    if (oppCol.fields.getByName('data_perda')) oppCol.fields.removeByName('data_perda')
    app.save(oppCol)
  },
)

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
// TUDO é feito por SQL cru (app.db().newQuery): o Record API do PocketBase
// zerou o 'created' e a data de ganho/perda em execuções anteriores (o autodate
// sobrescreve o valor no save) e quebrou nos NULL das relations. No SQL cru o
// valor vazio de relation/text é a string vazia (padrão do PocketBase, nunca
// NULL) e 'created' recebe exatamente a data do evento.
// Re-executar não duplica eventos nem reescreve datas existentes.
migrate(
  (app) => {
    // ------------------------------------------------------------------
    // 1. Índice parcial exclusivo em email_message_id (corrige a 0028)
    // ------------------------------------------------------------------
    const colHist = app.findCollectionByNameOrId('historico_eventos')
    const indiceParcial =
      "CREATE UNIQUE INDEX `idx_historico_email_message` ON `historico_eventos` (`email_message_id`) WHERE `email_message_id` != '' AND `email_message_id` IS NOT NULL"
    const idxAtuais = colHist.indexes || []
    const temIndiceEmail = idxAtuais.some((idx) => idx.includes('idx_historico_email_message'))
    const temIndiceParcial = idxAtuais.some(
      (idx) => idx.includes('idx_historico_email_message') && idx.includes('WHERE'),
    )
    if (temIndiceEmail && !temIndiceParcial) {
      try {
        colHist.removeIndex('idx_historico_email_message')
      } catch (_) {}
      colHist.indexes = idxAtuais.filter((idx) => !idx.includes('idx_historico_email_message'))
      colHist.indexes.push(indiceParcial)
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
    // 3. Reparo dos resíduos de execuções parciais anteriores
    // ------------------------------------------------------------------
    // Eventos 'mudanca_status' gravados com created vazio (bug do Record API)
    // são inviáveis (sem data não há ordem na timeline) e são removidos — a
    // etapa 5 recria o evento correto.
    const resRemovidos = app
      .db()
      .newQuery(
        "DELETE FROM historico_eventos WHERE tipo_evento = 'mudanca_status' AND (created IS NULL OR created = '' OR created = '0001-01-01 00:00:00.000Z')",
      )
      .execute()
    console.log(
      '[migracao_0029] Eventos mudanca_status sem data removidos (resíduos):',
      resRemovidos,
    )

    // ------------------------------------------------------------------
    // 4. Helpers do backfill
    // ------------------------------------------------------------------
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

    // Escapa string para SQL e devolve '' para null/undefined (o PocketBase
    // guarda relation/text vazio como string vazia, NUNCA NULL).
    const esc = (v) => "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'"

    // Id do PocketBase: 15 caracteres alfanuméricos
    const gerarId = () => {
      const alfabeto = '0123456789abcdefghijklmnopqrstuvwxyzABCDEFGHIJKLMNOPQRSTUVWXYZ'
      let s = ''
      for (let i = 0; i < 15; i++) {
        s += alfabeto.charAt(Math.floor(Math.random() * alfabeto.length))
      }
      return s
    }

    const inserirEvento = (campos, dataEvento) => {
      app
        .db()
        .newQuery(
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
            ')',
        )
        .execute()
    }

    // ------------------------------------------------------------------
    // 5. Backfill dos negócios existentes (idempotente)
    // ------------------------------------------------------------------
    let criadosCount = 0
    let statusCount = 0
    const opps = app.findRecordsByFilter('oportunidades', '1=1', 'created', 0, 0)
    console.log(`[migracao_0029] Backfill: ${opps.length} negócio(s) para processar`)

    // Cache de etapas por funil (id, nome, is_won, is_lost)
    const etapasCache = {}
    const etapasDoFunil = (funilId) => {
      if (etapasCache[funilId]) return etapasCache[funilId]
      let lista = []
      try {
        lista = app.findRecordsByFilter('etapas_funil', `funil_id = "${funilId}"`, 'ordem', 500, 0)
      } catch (_) {}
      etapasCache[funilId] = lista
      return lista
    }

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
            if (conteudo.indexOf('Ganho') !== -1) statusGanhoRegistrado.v = true
            if (conteudo.indexOf('Perdido') !== -1) statusPerdidoRegistrado.v = true
          }
        }
      } catch (_) {}

      // --- 5a. Evento negocio_criado (data real de criação do registro) ------
      if (!tiposExistentes.has('negocio_criado')) {
        inserirEvento(
          {
            marca_id: marcaId,
            oportunidade_id: oppId,
            pessoa_id: clienteB2cId,
            organizacao_id: clienteB2bId,
            tipo_evento: 'negocio_criado',
            autor_id: '', // evento do sistema — sem usuário; '' = vazio (nunca NULL)
            conteudo: `Negócio criado: "${opp.getString('titulo') || 'Sem título'}"`,
          },
          String(opp.getDateTime('created').string() || ''),
        )
        criadosCount++
      }

      // --- 5b. Negócios ganhos/perdidos sem data: backfill de data + evento ---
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

      // Data do ganho/perda: a data exata nunca foi guardada (o campo é novo) —
      // aproximação com a última atualização do registro, comparada por SQL
      // (o DateTime do Record API é sempre truthy, inclusive o zero).
      const ehGanho = isWon && !isLost
      const ehPerda = isLost && !isWon
      if (!ehGanho && !ehPerda) continue

      const campoData = ehGanho ? 'data_ganho' : 'data_perda'
      const dataUpdated = String(opp.getDateTime('updated').string() || '')
      const dataAtualCampo = opp.getString(campoData) || '' // '' quando vazia
      const precisaData = !dataAtualCampo
      const precisaEvento = ehGanho ? !statusGanhoRegistrado.v : !statusPerdidoRegistrado.v

      if (!precisaData && !precisaEvento) continue

      if (precisaData) {
        // SQL cru: garante que a data fica gravada (o Record API zera datas
        // definidas via record.set em campos date novos).
        app
          .db()
          .newQuery(`UPDATE oportunidades SET ${campoData} = {:d} WHERE id = {:id}`)
          .bind({ d: dataUpdated, id: oppId })
          .execute()
        // Limpa o campo complementar para o negócio ficar coerente
        const campoOposto = ehGanho ? 'data_perda' : 'data_ganho'
        app
          .db()
          .newQuery(`UPDATE oportunidades SET ${campoOposto} = '' WHERE id = {:id}`)
          .bind({ id: oppId })
          .execute()
      }

      if (precisaEvento) {
        inserirEvento(
          {
            marca_id: marcaId,
            oportunidade_id: oppId,
            pessoa_id: clienteB2cId,
            organizacao_id: clienteB2bId,
            tipo_evento: 'mudanca_status',
            autor_id: '', // evento do sistema — sem usuário; '' = vazio (nunca NULL)
            conteudo: ehGanho
              ? 'Status alterado: Aberto → Ganho'
              : 'Status alterado: Aberto → Perdido',
          },
          dataUpdated,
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

// pocketbase/hooks/email_sync.js
// Sincronizador de e-mails do Outlook: job periódico que lê "Enviados" e
// "Recebidos" de cada usuário que conectou a própria conta Microsoft via app
// connectors (toolkit 'outlook'). Nada de OAuth manual, $http ou env vars
// SKIP_CONNECTORS_*: apenas as ações reais de leitura de caixa do toolkit.
//
// Cada mensagem é casada com Pessoas/Organizações pelo e-mail de
// remetente/destinatário (email_principal) e gravada na collection
// 'historico_eventos' como email_enviado / email_recebido.
// Deduplicação: índice único em email_message_id (migration 0028) + checagem
// prévia — a mesma mensagem nunca é gravada duas vezes.
//
// A gravação é "best effort": erro de rede/provedor não derruba o job — a
// execução seguinte tenta de novo (a dedup evita gravar 2x as que já entraram).
//
// IMPORTANTE (JSVM do PocketBase): callbacks de cron rodam em um pool de VMs
// separado — toda a lógica fica INLINE no corpo do callback (nenhuma função
// top-level referenciada de dentro do callback).

cronAdd('email_sync_outlook', '0 */1 * * *', () => {
  // a cada 1 hora, no minuto 0
  const LIMITE_MENSAGENS = 50 // por pasta, por usuário, por execução

  // --- Helpers inline (obrigatório: escopo do callback do cron) ---

  function extrairEmailEndereco(valor) {
    if (!valor) return ''
    const s = String(valor).trim()
    const m = s.match(/<([^>]+)>/) // "Nome <email@dominio>" → só o endereço
    const candidato = m ? m[1] : s
    return candidato.trim().toLowerCase()
  }

  function listaEnderecos(valor) {
    if (!valor) return []
    if (Array.isArray(valor)) return valor.map(extrairEmailEndereco).filter(Boolean)
    return String(valor).split(/[;,]/).map(extrairEmailEndereco).filter(Boolean)
  }

  function paraIso(data) {
    if (!data) return ''
    try {
      const d = new Date(data)
      if (Number.isNaN(d.getTime())) return ''
      return d.toISOString()
    } catch (_) {
      return ''
    }
  }

  /**
   * Casamento mensagem ↔ contatos: procura Pessoas e Organizações cujo
   * email_principal seja um dos endereços participantes (de / para / cc).
   * Retorna { pessoaId, organizacaoId } ou null quando não há vínculo.
   */
  function encontrarContatos(enderecos) {
    if (!enderecos || !enderecos.length) return null
    for (const email of enderecos) {
      const filtro = `email_principal = "${String(email).replace(/"/g, '\\"')}"`
      try {
        const pessoas = $app.findRecordsByFilter('pessoas', filtro, '-created', 1, 0)
        if (pessoas && pessoas.length > 0) {
          const pessoa = pessoas[0]
          const orgId = pessoa.getString('organizacao_id') || ''
          return { pessoaId: pessoa.id, organizacaoId: orgId || null }
        }
      } catch (_) {}
      try {
        const orgs = $app.findRecordsByFilter('organizacoes', filtro, '-created', 1, 0)
        if (orgs && orgs.length > 0) {
          return { pessoaId: null, organizacaoId: orgs[0].id }
        }
      } catch (_) {}
    }
    return null
  }

  function mensagemJaGravada(messageId) {
    if (!messageId) return false
    try {
      const existentes = $app.findRecordsByFilter(
        'historico_eventos',
        `email_message_id = "${String(messageId).replace(/"/g, '\\"')}"`,
        '-created',
        1,
        0,
      )
      return existentes && existentes.length > 0
    } catch (err) {
      // Em caso de erro de query, assume que não existe: a gravação cai no
      // índice único (dedup) e é silenciosamente ignorada em caso de conflito.
      console.warn('[email_sync] Erro ao checar dedup:', err)
      return false
    }
  }

  function buscarMarcaDoContato(contatos) {
    try {
      if (contatos.pessoaId) {
        const p = $app.findRecordById('pessoas', contatos.pessoaId)
        return p.getString('marca_captura_id') || null
      }
      if (contatos.organizacaoId) {
        const o = $app.findRecordById('organizacoes', contatos.organizacaoId)
        return o.getString('marca_captura_id') || null
      }
    } catch (_) {}
    return null
  }

  function gravarEvento(args) {
    try {
      const col = $app.findCollectionByNameOrId('historico_eventos')
      const rec = new Record(col)
      rec.set('marca_id', args.marcaId || '')
      rec.set('oportunidade_id', args.oportunidadeId || '')
      rec.set('pessoa_id', args.pessoaId || '')
      rec.set('organizacao_id', args.organizacaoId || '')
      rec.set('tipo_evento', args.tipoEvento)
      rec.set('autor_id', args.autorId || '')
      rec.set('conteudo', args.conteudo || '')
      rec.set('email_message_id', args.messageId || '')
      rec.set('email_direcao', args.direcao || '')
      rec.set('email_de', args.de || '')
      rec.set('email_para', args.para || '')
      rec.set('email_assunto', args.assunto || '')
      rec.set('email_data', args.data || '')
      $app.save(rec)
      return true
    } catch (err) {
      // Colisão de dedup (índice único) ou erro de validação — não é fatal.
      const msg = String(err || '')
      if (msg.indexOf('idx_historico_email_message') !== -1 || msg.indexOf('UNIQUE') !== -1) {
        return false
      }
      console.warn('[email_sync] Falha ao gravar evento de e-mail:', msg)
      return false
    }
  }

  function processarMensagens(mensagens, direcao, autorId) {
    let gravadas = 0
    if (!Array.isArray(mensagens)) return 0
    for (const msg of mensagens) {
      try {
        const messageId = String(msg.id || msg.message_id || '').trim()
        if (!messageId) continue

        const assunto = String(msg.subject || '(sem assunto)').trim()
        const dataIso = paraIso(msg.received_time || msg.createdDateTime || msg.date || msg.sent)
        const deBruto = msg.from || msg.from_email || msg.sender || ''
        const de = extrairEmailEndereco(deBruto)
        const paraLista = listaEnderecos(msg.to || msg.to_recipients || msg.recipients)

        if (!de && !paraLista.length) continue

        // Endereços participantes: na pasta Enviados o remetente é o próprio
        // usuário — casa pelos destinatários; nos Recebidos, casa pelo
        // remetente (fallback: também pelos destinatários, p/ cobrir cópias).
        const candidatos =
          direcao === 'enviada'
            ? paraLista
            : [de, ...paraLista].filter((v, i, a) => v && a.indexOf(v) === i)

        const contatos = encontrarContatos(candidatos)
        if (!contatos) continue // sem vínculo com nenhum contato do CRM

        if (mensagemJaGravada(messageId)) continue

        const ok = gravarEvento({
          tipoEvento: direcao === 'enviada' ? 'email_enviado' : 'email_recebido',
          direcao,
          messageId,
          de: de || '',
          para: paraLista.join(', ') || '',
          assunto,
          data: dataIso || '',
          conteudo: assunto,
          pessoaId: contatos.pessoaId || '',
          organizacaoId: contatos.organizacaoId || '',
          marcaId: buscarMarcaDoContato(contatos) || '',
          autorId: autorId || '',
        })
        if (ok) gravadas++
      } catch (err) {
        console.warn('[email_sync] Erro ao processar mensagem:', err)
      }
    }
    return gravadas
  }

  // --- Corpo do job ---

  const inicio = new Date()
  console.log(`[email_sync] Executando sincronização de e-mails em ${inicio.toISOString()}`)

  let conectados = []
  try {
    conectados = $connectors.listOwnerConnections('outlook') || []
  } catch (err) {
    console.error('[email_sync] Falha ao listar conexões Outlook:', err)
    return
  }

  if (!conectados.length) {
    console.log('[email_sync] Nenhum usuário com Outlook conectado — nada a fazer.')
    return
  }

  let totalGravadas = 0
  for (const conn of conectados) {
    const ownerId = conn.userId || conn.owner_id || conn.id
    if (!ownerId) continue

    // --- Recebidos (caixa de entrada) ---
    try {
      const recebidos = $connectors.executeAsOwner('outlook', ownerId, 'OUTLOOK_LIST_MESSAGES', {
        folder: 'inbox',
        top: LIMITE_MENSAGENS,
      })
      const msgs = (recebidos && (recebidos.messages || recebidos.value || recebidos.data)) || []
      totalGravadas += processarMensagens(msgs, 'recebida', ownerId)
    } catch (err) {
      console.warn(`[email_sync] Falha ao ler Recebidos do usuário ${ownerId}:`, err)
    }

    // --- Enviados ---
    try {
      const enviados = $connectors.executeAsOwner(
        'outlook',
        ownerId,
        'OUTLOOK_LIST_SENT_ITEMS_MESSAGES',
        { top: LIMITE_MENSAGENS },
      )
      const msgs = (enviados && (enviados.messages || enviados.value || enviados.data)) || []
      totalGravadas += processarMensagens(msgs, 'enviada', ownerId)
    } catch (err) {
      console.warn(`[email_sync] Falha ao ler Enviados do usuário ${ownerId}:`, err)
    }
  }

  console.log(
    `[email_sync] Concluído em ${new Date().toISOString()}: ${conectados.length} usuário(s), ${totalGravadas} e-mail(ns) gravado(s) no histórico.`,
  )
})

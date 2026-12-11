// pocketbase/hooks/webhook_site_ntc_agro.js
// Webhook público do formulário de contato do site NTC Agro (WordPress + Gravity Forms,
// add-on Webhooks). Recebe o POST do Gravity e cria, na marca NTC Agro:
//   1. um LEAD (pré-qualificação, status 'Novo'), e
//   2. o NEGÓCIO no funil 'Vendas - Pisos e vigas para suínos' (funil id 66019ny50iah726),
//      na PRIMEIRA etapa do funil ('Aguardando atendimento', ordem 0).
// O negócio referencia o lead via lead_origem_id — a conversão lead -> negócio fica
// rastreada no CRM (mesmo mecanismo do fluxo manual de conversão).
//
// Regras decididas com o usuário:
// - Título comum a lead e negócio: "Site NTC Agro #{entry_id} – Nome" usando o entry_id
//   do próprio Gravity Forms; sem entry_id no POST, registra o fato no log e usa fallback
//   visível ("Site NTC Agro – Nome").
// - Canal de origem: opção do campo "Como chegou até nós" (13 opções) -> campo `origem`
//   do lead e campo `origem` do negócio; o texto exato escolhido no site fica nas observações.
// - Consentimento LGPD vindo do checkbox obrigatório do formulário -> registrado nas observações.
// - Cidade + Estado chegam juntos no POST -> separados (inclusive "CidadeUF" colado,
//   ex. "Trajano de MoraesRJ") e gravados em cidade/estado do lead e do negócio
//   (herdam na conversão lead -> pessoa -> negócio, regra já existente no CRM).
// - "Como gostaria de ser atendido" (E-mail/Telefone/WhatsApp) + data/horário preferidos +
//   mensagem do formulário -> observações (do lead e do negócio).
// - O arquivo NÃO viaja no webhook: se o POST indicar anexo, marca "anexo disponível no Gravity Forms".
// - Campos honeypot do Gravity (Phone e Comments) são ignorados.
// - Newsletter do site está fora do escopo (módulo Marketing, Fase 2). O e-mail de notificação
//   que o Gravity já envia para a vendedora Roberta continua em paralelo — não alterado.
//
// NOTA JSVM: toda a lógica vive DENTRO do callback da rota — o pool de VMs do PocketBase
// não enxerga declarações de nível superior.

routerAdd('POST', '/backend/v1/webhooks/site-ntc-agro', (e) => {
  const body = e.requestInfo().body || {}

  const normalizarTexto = (v) =>
    String(v == null ? '' : v)
      .trim()
      .toUpperCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')

  // Primeira chave presente e não vazia no body
  const valor = (...chaves) => {
    for (const k of chaves) {
      if (body[k] !== undefined && body[k] !== null && String(body[k]).trim() !== '') {
        return String(body[k]).trim()
      }
    }
    return ''
  }

  // ---- honeypot do Gravity Forms (Phone e Comments) — apenas avisa e segue ----
  const honeypot = valor('honeypot_phone', 'honeypot_comments', 'phone', 'comments')
  if (honeypot) {
    console.warn(
      '[webhook-site-ntc-agro] Honeypot preenchido — provável spam; seguindo mesmo assim.',
    )
  }

  // ---- Nome do contato (obrigatório) ----
  const nome = valor('nome', 'nome_completo', 'Nome', 'name', 'Name', 'your-name')
  if (!nome) {
    return e.json(400, {
      error: 'nome_obrigatorio',
      message: 'Campo "nome" não informado — o lead não pode ser criado sem contato.',
    })
  }

  // ---- entry_id (número da solicitação do Gravity Forms) ----
  const entryId = valor('entry_id', 'entry-id', 'entryId', 'id')
  const titulo = entryId ? `Site NTC Agro #${entryId} – ${nome}` : `Site NTC Agro – ${nome}`
  if (!entryId) {
    console.warn('[webhook-site-ntc-agro] POST sem entry_id — fallback visível aplicado no título.')
  }

  // ---- Como chegou até nós (canal de origem; 13 opções do formulário) ----
  // O select `origem` do lead tem valores fixos; a opção exata do site fica nas observações.
  const mapaComoChegou = {
    ANUNCIO_GOOGLE: 'Formulário Web',
    EMAIL_NEWSLETTER: 'Formulário Web',
    FACEBOOK: 'Formulário Web',
    FEIRAS_E_EVENTOS: 'Feira',
    INDICACAO: 'Indicação',
    REVENDEDOR_REPRESENTANTE: 'Outro',
    JA_SOU_CLIENTE: 'Outro',
    JORNAL: 'Outro',
    OUTROS_SITES: 'Formulário Web',
    REVISTA: 'Outro',
    VIU_PRODUTO_EM_CLIENTE: 'Outro',
    YOUTUBE: 'Formulário Web',
    INSTAGRAM: 'Formulário Web',
  }
  const comoChegou = valor('como_chegou_ate_nos', 'como_chegou', 'Como chegou até nós')
  let origem = 'Formulário Web'
  if (comoChegou) {
    origem = mapaComoChegou[normalizarTexto(comoChegou).replace(/[\s/]+/g, '_')] || 'Outro'
  }

  // ---- Consentimento LGPD (checkbox obrigatório no site) ----
  const consentRaw = valor(
    'consentimento_lgpd',
    'consentimento',
    'lgpd',
    'aceite_lgpd',
    'Consentimento LGPD',
  )
  const consentAceito = /^(1|true|sim|yes|on|aceito|concordo)/i.test(consentRaw)
  const consentTexto = consentAceito
    ? 'Consentimento LGPD: aceito no formulário do site.'
    : 'Consentimento LGPD: não marcado no POST.'

  // ---- Contatos ----
  const email = valor('email', 'Email', 'e-mail', 'your-email', 'email_principal')
  const telefone = valor('telefone', 'Telefone', 'celular', 'whatsapp', 'phone_contato')

  // ---- Cidade + Estado (chegam juntos; separar cidade/estado) ----
  // Casos cobertos (com e sem separador, acentos e caixa preservados na cidade):
  //   "Trajano de Moraes - RJ" / "Trajano de MoraesRJ" (colado) / "VilhenaRO"
  //   "Cachoeiro de Itapemirim, Espírito Santo" (estado por extenso)
  //   "RJ" (só UF) -> cidade vazia
  const cidadeEstadoRaw = valor('cidade_estado', 'cidade-estado', 'cidade', 'Cidade - Estado')
  const semAcentos = (v) =>
    String(v == null ? '' : v)
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
  const separarCidadeEstado = (cru) => {
    const texto = String(cru == null ? '' : cru).trim()
    if (!texto) return { cidade: '', estado: '' }
    const upper = semAcentos(texto).toUpperCase()
    // Mapa índice-normalizado -> índice-original, para cortar a cidade do texto CRU
    // (mantém acentos e caixa: "Trajano de Moraes", não "TRAJANO DE MORAES")
    const mapaIdx = []
    for (let i = 0; i < texto.length; i++) {
      const norm = semAcentos(texto[i]).toUpperCase()
      for (let j = 0; j < norm.length; j++) mapaIdx.push(i)
    }
    const cortarCidade = (fimNorm) => {
      const idx = mapaIdx[Math.max(0, fimNorm - 1)]
      return (idx === undefined ? texto : texto.slice(0, idx + 1)).trim()
    }
    if (/^[A-Z]{2}$/.test(upper)) {
      return { cidade: '', estado: upper }
    }
    // UFs válidas (evita capturar "TO" de "...Santo" ou "LO" de "...Paulo")
    const ufs = new Set([
      'AC',
      'AL',
      'AP',
      'AM',
      'BA',
      'CE',
      'DF',
      'ES',
      'GO',
      'MA',
      'MT',
      'MS',
      'MG',
      'PA',
      'PB',
      'PR',
      'PE',
      'PI',
      'RJ',
      'RN',
      'RS',
      'RO',
      'RR',
      'SC',
      'SP',
      'SE',
      'TO',
    ])
    // Estado por extenso no fim, ANTES da regex de UF: "Espírito Santo" e "Espírito
    // SantoES" terminam em "TO"/"TOES" e a regex de UF colharia errado o "TO".
    const mapaEstados = {
      ACRE: 'AC',
      ALAGOAS: 'AL',
      AMAPA: 'AP',
      AMAZONAS: 'AM',
      BAHIA: 'BA',
      CEARA: 'CE',
      'DISTRITO FEDERAL': 'DF',
      'ESPIRITO SANTO': 'ES',
      GOIAS: 'GO',
      MARANHAO: 'MA',
      'MATO GROSSO': 'MT',
      'MATO GROSSO DO SUL': 'MS',
      'MINAS GERAIS': 'MG',
      PARA: 'PA',
      PARAIBA: 'PB',
      PARANA: 'PR',
      PERNAMBUCO: 'PE',
      PIAUI: 'PI',
      'RIO DE JANEIRO': 'RJ',
      'RIO GRANDE DO NORTE': 'RN',
      'RIO GRANDE DO SUL': 'RS',
      RONDONIA: 'RO',
      RORAIMA: 'RR',
      'SANTA CATARINA': 'SC',
      'SAO PAULO': 'SP',
      SERGIPE: 'SE',
      TOCANTINS: 'TO',
    }
    for (const [nomeEstado, uf] of Object.entries(mapaEstados)) {
      const mm = upper.match(new RegExp('^(.+?)\\s*[-/,]?\\s*' + nomeEstado + '$'))
      if (mm) {
        return { cidade: cortarCidade(mm[1].length), estado: uf }
      }
    }
    // UF de 2 letras no fim, com separador ou colada ("Trajano de Moraes - RJ",
    // "Trajano de MoraesRJ", "VilhenaRO") — depois do extenso, porque "…Santo"
    // também termina em "TO".
    let m = upper.match(/^(.+?)\s*[-/,]\s*([A-Z]{2})$/)
    if (!m) m = upper.match(/^(.+?)\s*([A-Z]{2})$/)
    if (m && ufs.has(m[2])) {
      return { cidade: cortarCidade(m[1].length), estado: m[2] }
    }
    // Sem UF reconhecível: tudo vira cidade
    return { cidade: texto, estado: '' }
  }
  const separacao = separarCidadeEstado(cidadeEstadoRaw)
  const cidade = separacao.cidade
  const estado = separacao.estado

  // ---- Como gostaria de ser atendido + data/horário preferidos + mensagem ----
  const preferenciaAtendimento = valor(
    'como_gostaria_de_ser_atendido',
    'preferencia_atendimento',
    'Como gostaria de ser atendido',
  )
  const dataPreferida = valor('data_preferida', 'data_preferencia', 'Data preferida')
  const horarioPreferido = valor('horario_preferido', 'horario_preferencia', 'Horário preferido')
  const mensagem = valor('mensagem', 'message', 'observacoes_form', 'Mensagem')

  // ---- Anexo (o arquivo NÃO viaja no webhook) ----
  const anexoIndicado = valor('anexo', 'Anexo', 'arquivo', 'anexos', 'file_upload', 'tem_anexo')
  const temAnexo = Boolean(anexoIndicado)

  // ---- Observações (lead e negócio) ----
  const partesObs = []
  if (comoChegou) partesObs.push(`Como chegou até nós: ${comoChegou}`)
  partesObs.push(consentTexto)
  if (preferenciaAtendimento) {
    partesObs.push(`Como gostaria de ser atendido: ${preferenciaAtendimento}`)
  }
  if (dataPreferida || horarioPreferido) {
    partesObs.push(
      `Melhor data/horário: ${[dataPreferida, horarioPreferido].filter(Boolean).join(' às ')}`,
    )
  }
  if (mensagem) partesObs.push(`Mensagem: ${mensagem}`)
  if (temAnexo) partesObs.push('Anexo: anexo disponível no Gravity Forms')
  if (!entryId) partesObs.push('Aviso interno: POST sem entry_id do Gravity Forms.')
  const observacoes = partesObs.join(' | ')

  // ---- Marca NTC Agro ----
  let marcaId = ''
  let marcaNome = ''
  try {
    const marcas = $app.findRecordsByFilter('marcas', 'ativo = true', 'created', 50, 0)
    const alvo = marcas.find((m) =>
      /NTC\s*AGRO/.test(
        normalizarTexto(m.getString('slug')) + ' ' + normalizarTexto(m.getString('nome')),
      ),
    )
    if (alvo) {
      marcaId = alvo.id
      marcaNome = alvo.getString('nome')
    }
  } catch (errMarca) {
    console.warn('[webhook-site-ntc-agro] Erro ao buscar marca NTC Agro:', errMarca)
  }
  if (!marcaId) {
    return e.json(500, {
      error: 'marca_nao_encontrada',
      message: 'Marca "NTC Agro" não encontrada/ativa no CRM — lead não criado.',
    })
  }

  // ---- Funil 'Vendas - Pisos e vigas para suínos' + PRIMEIRA etapa (ordem 0) ----
  // Prioridade: funil alvo por id fixo (66019ny50iah726) -> primeiro funil ativo da marca.
  // Se o funil alvo não estiver disponível na marca ativa, cai para o primeiro funil
  // encontrado (comportamento antigo preservado) e o fato é logado.
  const FUNIL_ALVO_ID = '66019ny50iah726'
  const FUNIL_ALVO_NOME = 'Vendas - Pisos e vigas para suínos'
  let funilId = ''
  let etapaNome = ''
  let etapaId = ''
  let etapaIsWon = false
  let etapaIsLost = false
  let funilNome = ''
  try {
    let funilRec = null
    try {
      funilRec = $app.findRecordById('funis', FUNIL_ALVO_ID)
      // O funil alvo tem que pertencer à marca NTC Agro; se pertencer a outra marca,
      // trata como não encontrado e cai no fallback abaixo.
      if (funilRec && funilRec.getString('marca_id') !== marcaId) funilRec = null
    } catch (_) {
      funilRec = null
    }
    if (!funilRec) {
      const funis = $app.findRecordsByFilter('funis', `marca_id = "${marcaId}"`, 'created', 1, 0)
      if (funis && funis.length > 0) {
        funilRec = funis[0]
        console.warn(
          `[webhook-site-ntc-agro] Funil alvo ${FUNIL_ALVO_ID} indisponível na marca — usando fallback do primeiro funil da marca.`,
        )
      }
    }
    if (funilRec) {
      funilId = funilRec.id
      funilNome = funilRec.getString('nome_funil') || FUNIL_ALVO_NOME
      // Etapa de menor ordem do funil ("Aguardando atendimento", ordem 0)
      const etapas = $app.findRecordsByFilter(
        'etapas_funil',
        `funil_id = "${funilId}"`,
        'ordem',
        1,
        0,
      )
      if (etapas && etapas.length > 0) {
        etapaNome = etapas[0].getString('nome')
        etapaId = etapas[0].id
        etapaIsWon = etapas[0].getBool('is_won')
        etapaIsLost = etapas[0].getBool('is_lost')
      }
    }
  } catch (errFunil) {
    console.warn('[webhook-site-ntc-agro] Erro ao buscar funil/etapa NTC Agro:', errFunil)
  }
  if (!funilId) {
    return e.json(500, {
      error: 'funil_nao_encontrado',
      message: 'Nenhum funil encontrado para a marca NTC Agro — lead não criado.',
    })
  }

  // ---- Inserção via SQL cru ----
  // Regra do projeto: o Record API do PocketBase zera o autodate 'created' e grava NULL
  // em relations vazias (causa de NOT NULL constraint failed). No SQL cru o valor vazio
  // de relation é a string '' e 'created' recebe a data exata.
  const esc = (v) => "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'"
  const dadosContato = [nome, email, telefone].filter(Boolean).join(' | ')
  const agora = new Date().toISOString()

  let leadId = ''
  let negocioId = ''
  try {
    $app.runInTransaction((txApp) => {
      // 1. LEAD
      txApp
        .db()
        .newQuery(
          'INSERT INTO leads ' +
            '(marca_id, origem, dados_contato, status_qualificacao, criado_por_id, ' +
            'cidade, estado, pais, observacoes, id_origem_externa, created) ' +
            'VALUES (' +
            [
              esc(marcaId),
              esc(origem),
              esc(dadosContato),
              esc('Novo'),
              esc(''),
              esc(cidade),
              esc(estado),
              esc('Brasil'),
              esc(observacoes),
              esc(entryId ? `gravity_forms:${entryId}` : ''),
              esc(agora),
            ].join(', ') +
            ')',
        )
        .execute()

      // Recupera o id do lead recém-criado (mesma conexão/tx, entry_id único por entry
      // do Gravity; desempate pela criação mais recente)
      const leadsNovos = txApp.findRecordsByFilter(
        'leads',
        `id_origem_externa = "${entryId ? 'gravity_forms:' + entryId : ''}" && marca_id = "${marcaId}"`,
        '-created',
        1,
        0,
      )
      if (leadsNovos && leadsNovos.length > 0) leadId = leadsNovos[0].id

      // 2. NEGÓCIO (oportunidade) no funil NTC Agro, primeira etapa
      txApp
        .db()
        .newQuery(
          'INSERT INTO oportunidades ' +
            '(marca_id, funil_id, equipe_id, cliente_b2b_id, cliente_b2c_id, titulo, ' +
            'valor_estimado, etapa_atual, vendedor_id, proxima_acao_data, ' +
            'proxima_acao_descricao, campos_exportacao, documento_faturamento, lead_origem_id, ' +
            'data_fechamento_esperada, tipo_cliente, cidade, estado, pais, ' +
            'cidade_entrega, estado_entrega, pais_entrega, origem, id_canal_origem, ' +
            'observacoes, status, etapa_id, is_won, is_lost, data_ganho, data_perda, created) ' +
            'VALUES (' +
            [
              esc(marcaId),
              esc(funilId),
              esc(''),
              esc(''),
              esc(''),
              esc(titulo),
              esc('0'),
              esc(etapaNome),
              esc(''),
              esc(''),
              esc(''),
              esc(''),
              esc(''),
              esc(leadId),
              esc(''),
              esc('Cliente novo'),
              esc(cidade),
              esc(estado),
              esc('Brasil'),
              esc(cidade),
              esc(estado),
              esc('Brasil'),
              esc(origem),
              esc(''),
              esc(observacoes),
              esc('aberto'),
              esc(etapaId),
              esc(etapaIsWon ? '1' : '0'),
              esc(etapaIsLost ? '1' : '0'),
              esc(''),
              esc(''),
              esc(agora),
            ].join(', ') +
            ')',
        )
        .execute()

      // Recupera o id do negócio recém-criado pelo par (titulo, marca) — mesmo padrão
      // do lead. Desempate pela criação mais recente.
      const negociosNovos = txApp.findRecordsByFilter(
        'oportunidades',
        `titulo = "${titulo}" && marca_id = "${marcaId}"`,
        '-created',
        1,
        0,
      )
      if (negociosNovos && negociosNovos.length > 0) negocioId = negociosNovos[0].id
    })
  } catch (errSql) {
    console.error('[webhook-site-ntc-agro] Erro ao gravar lead/negócio:', errSql)
    return e.json(500, { error: 'erro_gravacao', message: String(errSql) })
  }

  // 3. Evento 'negocio_criado' no histórico (best effort, padrão da rota criar-completo)
  //    SQL cru com autor_id='' e created explícito; idempotente por negócio.
  if (negocioId) {
    try {
      $app
        .db()
        .newQuery(
          'INSERT INTO historico_eventos ' +
            '(marca_id, oportunidade_id, pessoa_id, organizacao_id, tipo_evento, autor_id, conteudo, email_message_id, email_direcao, email_de, email_para, email_assunto, email_data, funil_id, etapa_origem_nome, etapa_destino_nome, created) ' +
            'VALUES (' +
            [
              esc(marcaId),
              esc(negocioId),
              esc(''),
              esc(''),
              esc('negocio_criado'),
              esc(''),
              esc(
                `Negócio criado: "${titulo || 'Novo negócio'}" (etapa "${etapaNome || 'Primeiro contato'}")`,
              ),
              esc(''),
              esc(''),
              esc(''),
              esc(''),
              esc(''),
              esc(''),
              esc(funilId),
              esc(''),
              esc(etapaNome),
              esc(agora),
            ].join(', ') +
            ')',
        )
        .execute()
    } catch (errHist) {
      console.warn(
        '[webhook-site-ntc-agro] Falha ao registrar negocio_criado (best effort):',
        errHist,
      )
    }
  }

  console.log(
    `[webhook-site-ntc-agro] Lead "${leadId || 'sem id'}" e negócio "${negocioId || 'sem id'}" criados: "${titulo}" ` +
      `(marca ${marcaNome}, funil ${funilId} "${funilNome}", etapa "${etapaNome}", origem "${origem}"` +
      `${entryId ? `, entry ${entryId}` : ', SEM entry_id'})`,
  )
  return e.json(201, {
    ok: true,
    titulo,
    marca: marcaNome,
    funil_id: funilId,
    etapa: etapaNome || 'Primeira etapa',
    entry_id: entryId || null,
    lead_id: leadId || null,
    negocio_id: negocioId || null,
    cidade,
    estado,
    origem,
    dados_contato: dadosContato,
    observacoes,
  })
})

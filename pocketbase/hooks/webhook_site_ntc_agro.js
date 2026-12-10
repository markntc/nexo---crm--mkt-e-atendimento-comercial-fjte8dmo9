// pocketbase/hooks/webhook_site_ntc_agro.js
// Webhook público do formulário de contato do site NTC Agro (WordPress + Gravity Forms,
// add-on Webhooks). Recebe o POST do Gravity, cria um LEAD na marca NTC Agro, pronto para
// entrar na PRIMEIRA etapa do funil NTC Agro via fluxo de conversão lead -> pessoa -> negócio.
//
// Regras decididas com o usuário:
// - Título "Site NTC Agro #{entry_id} – Nome" usando o entry_id do próprio Gravity Forms;
//   sem entry_id no POST, registra o fato no log e usa fallback visível ("Site NTC Agro – Nome").
// - Canal de origem: opção do campo "Como chegou até nós" (13 opções) -> campo `origem` do lead;
//   o texto exato escolhido no site fica preservado nas observações.
// - Consentimento LGPD vindo do checkbox obrigatório do formulário -> registrado nas observações.
// - Cidade + Estado chegam juntos no POST -> separados e gravados em cidade/estado do lead
//   (herdam na conversão lead -> pessoa -> negócio, regra já existente no CRM).
// - "Como gostaria de ser atendido" (E-mail/Telefone/WhatsApp) + data/horário preferidos +
//   mensagem do formulário -> observações do lead.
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

  // ---- honeypot do Gravity Forms (Phone e Comments) — apenas ignora ----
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
  const cidadeEstadoRaw = valor('cidade_estado', 'cidade-estado', 'cidade', 'Cidade - Estado')
  let cidade = ''
  let estado = ''
  if (cidadeEstadoRaw) {
    const normalizado = normalizarTexto(cidadeEstadoRaw)
    // Padrões "Cidade - UF", "Cidade/UF", "Cidade, UF" ou "Cidade UF" (UF com 2 letras)
    let m = normalizado.match(/^(.+?)\s*[-/,]\s*([A-Z]{2})$/)
    if (!m) m = normalizado.match(/^(.+?)\s+([A-Z]{2})$/)
    if (m) {
      cidade = m[1].trim()
      estado = m[2]
    } else {
      // Nome de estado por extenso
      const mapaUf = {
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
      let achouUf = ''
      for (const [nomeUf, uf] of Object.entries(mapaUf)) {
        const padrao = new RegExp('^(.+?)\\s*[-/,]?\\s*' + nomeUf + '$')
        const mm = normalizado.match(padrao)
        if (mm) {
          cidade = mm[1].trim()
          achouUf = uf
          break
        }
      }
      estado = achouUf
      if (!achouUf) cidade = cidadeEstadoRaw.trim()
    }
  }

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

  // ---- Observações do lead ----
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

  // ---- Funil da marca + PRIMEIRA etapa (ordem) ----
  let funilId = ''
  let etapaNome = ''
  try {
    const funis = $app.findRecordsByFilter('funis', `marca_id = "${marcaId}"`, 'created', 1, 0)
    if (funis && funis.length > 0) {
      funilId = funis[0].id
      const etapas = $app.findRecordsByFilter(
        'etapas_funil',
        `funil_id = "${funilId}"`,
        'ordem',
        1,
        0,
      )
      if (etapas && etapas.length > 0) etapaNome = etapas[0].getString('nome')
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

  // ---- Criação do lead (SQL cru: autodate 'created' e relation vazia como '') ----
  const esc = (v) => "'" + String(v == null ? '' : v).replace(/'/g, "''") + "'"
  const dadosContato = [nome, email, telefone].filter(Boolean).join(' | ')
  const agora = new Date().toISOString()

  try {
    $app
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
  } catch (errSql) {
    console.error('[webhook-site-ntc-agro] Erro ao gravar lead:', errSql)
    return e.json(500, { error: 'erro_gravacao', message: String(errSql) })
  }

  console.log(
    `[webhook-site-ntc-agro] Lead criado: "${titulo}" (marca ${marcaNome}, funil ${funilId}` +
      `, etapa "${etapaNome}", origem "${origem}"` +
      `${entryId ? `, entry ${entryId}` : ', SEM entry_id'})`,
  )
  return e.json(201, {
    ok: true,
    titulo,
    marca: marcaNome,
    funil_id: funilId,
    etapa: etapaNome || 'Primeira etapa',
    entry_id: entryId || null,
    cidade,
    estado,
    origem,
    dados_contato: dadosContato,
    observacoes,
  })
})

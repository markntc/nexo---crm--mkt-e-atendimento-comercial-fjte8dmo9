/// <reference path="../pb_data/types.d.ts" />

migrate(
  (app) => {
    // Idempotência: não recria se já existir
    let col
    try {
      col = app.findCollectionByNameOrId('historico_eventos')
      return
    } catch (_) {}

    const oppCol = app.findCollectionByNameOrId('oportunidades')
    const marcasCol = app.findCollectionByNameOrId('marcas')
    const pessoasCol = app.findCollectionByNameOrId('pessoas')
    const orgCol = app.findCollectionByNameOrId('organizacoes')

    // Collection 'historico_eventos': linha do tempo de eventos do negócio
    // (aba "Histórico" do modal de negócio). Tipos de evento:
    //   email_enviado, mudanca_etapa, mudanca_status, tarefa_criada, tarefa_concluida
    // Vínculos: oportunidade (exigida quando o evento nasce no modal do negócio;
    // opcional para e-mails enviados pela ficha de Pessoa/Organização sem negócio aberto),
    // pessoa e organização. autor_id = usuário que disparou a ação.
    col = new Collection({
      name: 'historico_eventos',
      type: 'base',
      // Mesmo padrão de acesso das demais collections do projeto: usuários autenticados
      listRule: "@request.auth.id != ''",
      viewRule: "@request.auth.id != ''",
      createRule: "@request.auth.id != ''",
      updateRule: null, // eventos são imutáveis após criados
      deleteRule: null,
      fields: [
        {
          name: 'marca_id',
          type: 'relation',
          required: false,
          collectionId: marcasCol.id,
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'oportunidade_id',
          type: 'relation',
          required: false,
          collectionId: oppCol.id,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'pessoa_id',
          type: 'relation',
          required: false,
          collectionId: pessoasCol.id,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'organizacao_id',
          type: 'relation',
          required: false,
          collectionId: orgCol.id,
          maxSelect: 1,
          cascadeDelete: true,
        },
        {
          name: 'tipo_evento',
          type: 'select',
          required: true,
          maxSelect: 1,
          values: [
            'email_enviado',
            'mudanca_etapa',
            'mudanca_status',
            'tarefa_criada',
            'tarefa_concluida',
          ],
        },
        {
          name: 'autor_id',
          type: 'relation',
          required: false,
          collectionId: '_pb_users_auth_',
          maxSelect: 1,
          cascadeDelete: false,
        },
        {
          name: 'conteudo',
          type: 'text',
          required: false,
          maxSize: 6000,
        },
        {
          name: 'created',
          type: 'autodate',
          onCreate: true,
          onUpdate: false,
        },
      ],
      indexes: [
        'CREATE INDEX idx_historico_oportunidade ON historico_eventos (oportunidade_id)',
        'CREATE INDEX idx_historico_marca ON historico_eventos (marca_id)',
        'CREATE INDEX idx_historico_pessoa ON historico_eventos (pessoa_id)',
        'CREATE INDEX idx_historico_organizacao ON historico_eventos (organizacao_id)',
      ],
    })

    app.save(col)
  },
  (app) => {
    try {
      const col = app.findCollectionByNameOrId('historico_eventos')
      app.delete(col)
    } catch (_) {}
  },
)

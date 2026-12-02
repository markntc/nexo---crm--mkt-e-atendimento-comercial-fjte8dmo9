// pocketbase/migrations/0028_historico_eventos_email_sync.js
// Expande a collection 'historico_eventos' para o sincronizador de e-mails e
// para os eventos de configuração de funil/criação do negócio:
//  - novos valores no select tipo_evento (email_recebido, negocio_criado,
//    negocio_renomeado, negocio_remanejado, etapa_criada, etapa_renomeada,
//    etapa_excluida);
//  - campos de e-mail (message id da dedup, direção, de/para, assunto, data);
//  - campos de remanejo de etapa (funil_id, etapa_origem_nome,
//    etapa_destino_nome);
//  - índice único de deduplicação por email_message_id.
migrate(
  (app) => {
    const col = app.findCollectionByNameOrId('historico_eventos')

    const campoTipo = col.fields.getByName('tipo_evento')
    if (campoTipo) {
      const atuais = campoTipo.values || []
      const novos = [
        'email_enviado',
        'email_recebido',
        'mudanca_etapa',
        'mudanca_status',
        'tarefa_criada',
        'tarefa_concluida',
        'negocio_criado',
        'negocio_renomeado',
        'negocio_remanejado',
        'etapa_criada',
        'etapa_renomeada',
        'etapa_excluida',
      ]
      campoTipo.values = novos
    }

    const adicionar = (ctor, props) => {
      if (!col.fields.getByName(props.name)) {
        col.fields.add(new ctor(props))
      }
    }

    adicionar(TextField, { name: 'email_message_id' })
    adicionar(SelectField, { name: 'email_direcao', values: ['enviada', 'recebida'], maxSelect: 1 })
    adicionar(TextField, { name: 'email_de' })
    adicionar(TextField, { name: 'email_para' })
    adicionar(TextField, { name: 'email_assunto' })
    adicionar(DateField, { name: 'email_data' })
    adicionar(RelationField, {
      name: 'funil_id',
      collectionId: app.findCollectionByNameOrId('funis').id,
      maxSelect: 1,
    })
    adicionar(TextField, { name: 'etapa_origem_nome' })
    adicionar(TextField, { name: 'etapa_destino_nome' })

    col.addIndex('idx_historico_email_message', true, 'email_message_id', '')

    app.save(col)
  },
  (app) => {
    const col = app.findCollectionByNameOrId('historico_eventos')
    col.removeIndex('idx_historico_email_message')
    ;[
      'email_message_id',
      'email_direcao',
      'email_de',
      'email_para',
      'email_assunto',
      'email_data',
      'funil_id',
      'etapa_origem_nome',
      'etapa_destino_nome',
    ].forEach((nome) => {
      const f = col.fields.getByName(nome)
      if (f) col.fields.removeByName(nome)
    })
    app.save(col)
  },
)

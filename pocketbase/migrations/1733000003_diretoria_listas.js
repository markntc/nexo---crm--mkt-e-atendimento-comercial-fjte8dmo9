migrate(
  (app) => {
    // Perfil Diretoria tem visão consolidada de todas as marcas no NTC
    // (decisão de produto: agregação além da marca é exclusiva de Administrador e Diretoria).
    // Esta migração apenas acrescenta perfil_global = 'Diretoria' às listRules já definidas
    // em 1733000002_restringir_listas.js; o restante da regra permanece igual.
    // - Usuário comum continua vendo só registros da marca em suas marcas_permitidas.
    // - Campo vazio ('') nunca casa, para não liberar registros sem marca.

    const duplicidades = app.findCollectionByNameOrId('duplicidades')
    duplicidades.listRule =
      "@request.auth.id != '' && (@request.auth.perfil_global = 'Administrador' || @request.auth.perfil_global = 'Diretoria' || @request.auth.email = 'skip.adm@ntc.ind.br' || (cliente_b2b_id_1.marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ cliente_b2b_id_1.marca_captura_id) || (cliente_b2c_id_1.marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ cliente_b2c_id_1.marca_captura_id) || (cliente_b2b_id_2.marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ cliente_b2b_id_2.marca_captura_id) || (cliente_b2c_id_2.marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ cliente_b2c_id_2.marca_captura_id))"
    app.save(duplicidades)

    const pessoas = app.findCollectionByNameOrId('pessoas')
    pessoas.listRule =
      "@request.auth.id != '' && (@request.auth.perfil_global = 'Administrador' || @request.auth.perfil_global = 'Diretoria' || @request.auth.email = 'skip.adm@ntc.ind.br' || (marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ marca_captura_id))"
    app.save(pessoas)

    const organizacoes = app.findCollectionByNameOrId('organizacoes')
    organizacoes.listRule =
      "@request.auth.id != '' && (@request.auth.perfil_global = 'Administrador' || @request.auth.perfil_global = 'Diretoria' || @request.auth.email = 'skip.adm@ntc.ind.br' || (marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ marca_captura_id))"
    app.save(organizacoes)
  },
  (app) => {
    // Reverte para a regra definida em 1733000002_restringir_listas.js (sem Diretoria).
    const duplicidades = app.findCollectionByNameOrId('duplicidades')
    duplicidades.listRule =
      "@request.auth.id != '' && (@request.auth.perfil_global = 'Administrador' || @request.auth.email = 'skip.adm@ntc.ind.br' || (cliente_b2b_id_1.marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ cliente_b2b_id_1.marca_captura_id) || (cliente_b2c_id_1.marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ cliente_b2c_id_1.marca_captura_id) || (cliente_b2b_id_2.marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ cliente_b2b_id_2.marca_captura_id) || (cliente_b2c_id_2.marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ cliente_b2c_id_2.marca_captura_id))"
    app.save(duplicidades)

    const pessoas = app.findCollectionByNameOrId('pessoas')
    pessoas.listRule =
      "@request.auth.id != '' && (@request.auth.perfil_global = 'Administrador' || @request.auth.email = 'skip.adm@ntc.ind.br' || (marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ marca_captura_id))"
    app.save(pessoas)

    const organizacoes = app.findCollectionByNameOrId('organizacoes')
    organizacoes.listRule =
      "@request.auth.id != '' && (@request.auth.perfil_global = 'Administrador' || @request.auth.email = 'skip.adm@ntc.ind.br' || (marca_captura_id != '' && @request.auth.permissoes.marcas_permitidas ~ marca_captura_id))"
    app.save(organizacoes)
  },
)

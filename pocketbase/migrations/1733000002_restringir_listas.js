migrate(
  (app) => {
    // Escopo de marca na listagem (listRule) de duplicidades, pessoas e organizacoes.
    // - Administrador (e o e-mail do administrador do sistema) vê tudo.
    // - Demais usuários veem apenas registros cuja marca_captura_id está em
    //   @request.auth.permissoes.marcas_permitidas (array JSON de ids de marca).
    // - Campo vazio ('') nunca casa, para não liberar registros sem marca.
    // duplicidades não tem marca própria: a marca vem dos clientes relacionados (b2b/b2c, 1 e 2).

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
  (app) => {
    // Reverte para a regra anterior: qualquer usuário autenticado lista.
    const duplicidades = app.findCollectionByNameOrId('duplicidades')
    duplicidades.listRule = "@request.auth.id != ''"
    app.save(duplicidades)

    const pessoas = app.findCollectionByNameOrId('pessoas')
    pessoas.listRule = "@request.auth.id != ''"
    app.save(pessoas)

    const organizacoes = app.findCollectionByNameOrId('organizacoes')
    organizacoes.listRule = "@request.auth.id != ''"
    app.save(organizacoes)
  },
)

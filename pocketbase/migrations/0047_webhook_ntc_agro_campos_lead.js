// pocketbase/migrations/0047_webhook_ntc_agro_campos_lead.js
// Adiciona campos ao lead para o webhook do site NTC Agro (Gravity Forms):
// - observacoes: texto com atendimento preferido, mensagem, consentimento LGPD e aviso de anexo
// - id_origem_externa: "gravity_forms:{entry_id}" — rastreabilidade com o Gravity Forms
// Idempotente: só altera a collection quando um dos campos não existe.

migrate(
  (app) => {
    const leads = app.findCollectionByNameOrId('leads')
    let alterou = false

    if (!leads.fields.getByName('observacoes')) {
      leads.fields.add(new TextField({ name: 'observacoes' }))
      alterou = true
    }
    if (!leads.fields.getByName('id_origem_externa')) {
      leads.fields.add(new TextField({ name: 'id_origem_externa' }))
      alterou = true
    }
    if (alterou) {
      app.save(leads)
    }
  },
  (app) => {
    const leads = app.findCollectionByNameOrId('leads')
    let alterou = false
    if (leads.fields.getByName('observacoes')) {
      leads.fields.removeByName('observacoes')
      alterou = true
    }
    if (leads.fields.getByName('id_origem_externa')) {
      leads.fields.removeByName('id_origem_externa')
      alterou = true
    }
    if (alterou) {
      app.save(leads)
    }
  },
)

# Webhook Site NTC Agro (Gravity Forms → Nexo CRM)

Documentação para configuração do add-on **Webhooks** do Gravity Forms no WordPress.

## URL do webhook

```
POST https://analise-de-arquitetura-de-projeto-5c7c1.shrd03.internal.goskip.dev/backend/v1/webhooks/site-ntc-agro
```

- Método: **POST**
- Autenticação: **nenhuma** (endpoint público, sem sessão)
- Formato do corpo: **JSON** (no add-on Webhooks: _Request URL_ acima + _Request Method_ `POST`, _Request Format_ `JSON`)
- Resposta de sucesso: **201** com `{ ok, titulo, marca, funil_id, etapa, entry_id, cidade, estado, origem }`
- Erros: `400 nome_obrigatorio`, `500 marca_nao_encontrada`, `500 funil_nao_encontrado`, `500 erro_gravacao`

O que o endpoint faz: cria um **lead** na marca **NTC Agro**, status `Novo`, país `Brasil`,
com `dados_contato` no formato `Nome | e-mail | telefone`. O lead fica pronto para
conversão lead → pessoa → negócio no funil da marca (o funil/etapa é aplicado no fluxo
de conversão existente do CRM). **Não gera contador próprio no Nexo** — o número do
título é o `entry_id` do próprio Gravity Forms.

## Mapeamento de campos (Gravity Forms → Nexo)

Configure cada campo no add-on Webhooks enviando a **chave JSON** indicada abaixo.
Os nomes de chave são sugestões — o que importa é enviar exatamente essas chaves no JSON.

| Campo no formulário (Gravity Forms) | Chave JSON a enviar             | Campo no Nexo                                                                                          | Observação                                                                                                                                                                    |
| ----------------------------------- | ------------------------------- | ------------------------------------------------------------------------------------------------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Nome (campo 1)                      | `nome`                          | Título do lead + `dados_contato`                                                                       | Obrigatório. Sem ele o POST retorna 400                                                                                                                                       |
| Número da solicitação (Entry ID)    | `entry_id`                      | Título do lead (`Site NTC Agro #{entry_id} – Nome`) + `id_origem_externa` (`gravity_forms:{entry_id}`) | Obrigatório para o formato do título. Sem `entry_id`: título vira `Site NTC Agro – Nome` (fallback visível) e o fato é registrado no log do backend e nas observações do lead |
| E-mail                              | `email`                         | `dados_contato` (parte 2)                                                                              | —                                                                                                                                                                             |
| Telefone / WhatsApp                 | `telefone`                      | `dados_contato` (parte 3)                                                                              | —                                                                                                                                                                             |
| Como chegou até nós                 | `como_chegou_ate_nos`           | `origem` do lead                                                                                       | Mapeamento das 13 opções abaixo                                                                                                                                               |
| Consentimento LGPD (checkbox)       | `consentimento_lgpd`            | Observações do lead (`Consentimento LGPD: aceito/não marcado`)                                         | Obrigatório no site                                                                                                                                                           |
| Cidade + Estado (juntos)            | `cidade_estado`                 | `cidade` + `estado` do lead                                                                            | Aceita `Cidade - UF`, `Cidade/UF`, `Cidade, UF`, `Cidade UF` ou `Cidade - Estado por extenso`. Herda na conversão lead → pessoa → negócio                                     |
| Como gostaria de ser atendido       | `como_gostaria_de_ser_atendido` | Observações do lead                                                                                    | E-mail / Telefone / WhatsApp                                                                                                                                                  |
| Data preferida                      | `data_preferida`                | Observações do lead (`Melhor data/horário: ... às ...`)                                                | —                                                                                                                                                                             |
| Horário preferido                   | `horario_preferido`             | Observações do lead                                                                                    | —                                                                                                                                                                             |
| Mensagem                            | `mensagem`                      | Observações do lead (`Mensagem: ...`)                                                                  | —                                                                                                                                                                             |
| Anexo (indicador)                   | `anexo`                         | Observações do lead (`Anexo: anexo disponível no Gravity Forms`)                                       | O arquivo NÃO viaja no webhook — envie apenas um indicador (ex.: nome do arquivo). Sem anexo, nada é marcado                                                                  |
| Honeypot Phone                      | —                               | ignorado                                                                                               | Campo anti-spam do Gravity, nunca enviar dados reais aqui                                                                                                                     |
| Honeypot Comments                   | —                               | ignorado                                                                                               | Campo anti-spam do Gravity, nunca enviar dados reais aqui                                                                                                                     |

### Mapeamento "Como chegou até nós" (13 opções)

O campo `origem` do lead é um select com valores fixos no CRM; a opção exata do
formulário é preservada nas observações do lead (`Como chegou até nós: ...`).

| Opção no formulário      | Valor no Nexo (`origem`) |
| ------------------------ | ------------------------ |
| Anúncio Google           | Formulário Web           |
| E-mail/Newsletter        | Formulário Web           |
| Facebook                 | Formulário Web           |
| Feiras e Eventos         | Feira                    |
| Indicação                | Indicação                |
| Revendedor/Representante | Outro                    |
| Já sou Cliente           | Outro                    |
| Jornal                   | Outro                    |
| Outros Sites             | Formulário Web           |
| Revista                  | Outro                    |
| Viu produto em cliente   | Outro                    |
| Youtube                  | Formulário Web           |
| Instagram                | Formulário Web           |

Opção fora dessa lista → `Outro` (texto original preservado nas observações).

## Exemplo de payload JSON

```json
{
  "entry_id": "875",
  "nome": "Marcos Oliveira de Abreu",
  "email": "marcos@exemplo.com.br",
  "telefone": "(66) 99999-0000",
  "como_chegou_ate_nos": "Anúncio Google",
  "consentimento_lgpd": "1",
  "cidade_estado": "Sorriso - MT",
  "como_gostaria_de_ser_atendido": "WhatsApp",
  "data_preferida": "2026-12-15",
  "horario_preferido": "14:00",
  "mensagem": "Preciso de orçamento para pulverizador.",
  "anexo": "orcamento_atual.pdf"
}
```

Resposta 201:

```json
{
  "ok": true,
  "titulo": "Site NTC Agro #875 – Marcos Oliveira de Abreu",
  "marca": "NTC Agro",
  "funil_id": "66019ny50iah726",
  "etapa": "Primeiro contato",
  "entry_id": "875",
  "cidade": "Sorriso",
  "estado": "MT",
  "origem": "Formulário Web"
}
```

## Fora do escopo (decidido)

- **Newsletter do site**: módulo de Marketing (Fase 2), não passa por este webhook.
- **E-mail de notificação**: o e-mail que o Gravity Forms já envia para a vendedora
  Roberta continua existindo em paralelo — este webhook não interfere nele.

# Webhook do site NTC Agro (WordPress + Gravity Forms)

Rota pública (sem autenticação): **POST `/backend/v1/webhooks/site-ntc-agro`**

Arquivo: `pocketbase/hooks/webhook_site_ntc_agro.js` — registrado por `routerAdd` no boot do PocketBase (sem migration associada; a antiga 0047 foi removida no rollback e a rota volta com o deploy do hook).

Zapier é o remetente: Gravity Forms → Zapier → este webhook. Nada muda no WordPress.

## O que o webhook cria

Ao receber o POST, o webhook cria **DOIS registros** na marca NTC Agro, numa única transação (ambos ou nada):

1. **LEAD** — pré-qualificação, status `Novo`, origem `Formulário Web` (ou canal mapeado), com `id_origem_externa = "gravity_forms:{entry_id}"`.
2. **NEGÓCIO** (oportunidade) — no funil **"Vendas - Pisos e vigas para suínos"** (funil id `66019ny50iah726`), na **primeira etapa do funil ("Aguardando atendimento", ordem 0)**, com:
   - mesmo título do lead: `Site NTC Agro #875 – Nome` (entry_id do Gravity Forms);
   - vínculo `lead_origem_id` apontando para o lead criado — a conversão lead → negócio fica rastreada no CRM (mesmo mecanismo do fluxo manual);
   - `cidade`/`estado`/`pais` de faturamento e `cidade_entrega`/`estado_entrega`/`pais_entrega` herdadas do POST (mesma separação de cidade+estado do lead);
   - `origem` igual ao canal mapeado do lead; `status` = `aberto`; `is_won`/`is_lost` = `0`;
   - observações idênticas às do lead.

Se o funil `66019ny50iah726` não existir ou não pertencer à marca NTC Agro, o webhook cai no comportamento antigo (primeiro funil da marca) e registra o fato no log — e a etapa continua sendo a de menor `ordem`.

## Comportamento do POST

- **Nome (obrigatório):** chaves `nome`, `nome_completo`, `Nome`, `name`, `Name`, `your-name`. Sem nome → **400** `{error: "nome_obrigatorio"}` e nada é criado.
- **entry_id:** chaves `entry_id`, `entry-id`, `entryId`, `id`. Vai no título de lead e negócio (`Site NTC Agro #{entry_id} – Nome`) e em `id_origem_externa` do lead. Sem entry_id, o webhook loga o aviso e usa o fallback visível `Site NTC Agro – Nome`; a observação ganha o aviso interno "POST sem entry_id do Gravity Forms".
- **Como chegou até nós:** chaves `como_chegou_ate_nos`, `como_chegou`, `Como chegou até nós`. Mapeamento normalizado das 13 opções do formulário:

  | Opção no site            | Campo `origem` (lead e negócio) |
  | ------------------------ | ------------------------------- |
  | Anúncio no Google        | Formulário Web                  |
  | Email/Newsletter         | Formulário Web                  |
  | Facebook                 | Formulário Web                  |
  | Feiras e eventos         | Feira                           |
  | Indicação                | Indicação                       |
  | Revendedor/Representante | Outro                           |
  | Já sou cliente           | Outro                           |
  | Jornal                   | Outro                           |
  | Outros sites             | Formulário Web                  |
  | Revista                  | Outro                           |
  | Viu produto em cliente   | Outro                           |
  | YouTube                  | Formulário Web                  |
  | Instagram                | Formulário Web                  |

  A opção exata escolhida no site fica nas observações (`Como chegou até nós: ...`). Opção não mapeada → `Outro`.

- **Consentimento LGPD:** chaves `consentimento_lgpd`, `consentimento`, `lgpd`, `aceite_lgpd`, `Consentimento LGPD`. Valores aceitos: `1/true/sim/yes/on/aceito/concordo` (case-insensitive). Registrado nas observações de lead e negócio.
- **Cidade + Estado (juntos, um único campo):** chaves `cidade_estado`, `cidade-estado`, `cidade`, `Cidade - Estado`. O webhook separa cidade e UF e grava em `cidade`/`estado` do lead e do negócio (herdam na conversão lead → pessoa → negócio, regra já existente no CRM). Formatos aceitos:
  - com separador: `Cidade - UF`, `Cidade/UF`, `Cidade, UF`, `Cidade UF` (ex.: `Trajano de Moraes - RJ`);
  - **colado:** `CidadeUF` (ex.: `Trajano de MoraesRJ` → cidade `Trajano de Moraes`, UF `RJ`);
  - estado por extenso: `Cidade - Rio de Janeiro` etc.;
  - sem UF reconhecível: o texto inteiro fica em `cidade`.
- **Como gostaria de ser atendido** (`como_gostaria_de_ser_atendido`, `preferencia_atendimento`), **data/horário preferidos** (`data_preferida`, `horario_preferido`) e **mensagem** (`mensagem`, `message`) → observações de lead e negócio.
- **Anexo:** o arquivo NÃO viaja no webhook. Se o POST indicar anexo (`anexo`, `arquivo`, `file_upload`, `tem_anexo`...), as observações de lead e negócio recebem "Anexo: anexo disponível no Gravity Forms". O arquivo continua sendo baixado do Gravity Forms pela equipe.
- **Honeypot** (`honeypot_phone`, `honeypot_comments`) é apenas ignorado (log de aviso; Gravity Forms já filtra spam antes).
- **Newsletter do site** está fora do escopo deste webhook (entra no módulo Marketing, Fase 2).
- O **e-mail de notificação** que o Gravity Forms já envia à vendedora Roberta continua em paralelo (não é o webhook).

## Resposta

### 201 (sucesso)

```json
{
  "ok": true,
  "titulo": "Site NTC Agro #875 – Marcos Oliveira de Abreu",
  "marca": "NTC Agro",
  "funil_id": "66019ny50iah726",
  "etapa": "Aguardando atendimento",
  "entry_id": "875",
  "lead_id": "<id do lead criado>",
  "negocio_id": "<id do negócio criado>",
  "cidade": "Trajano de Moraes",
  "estado": "RJ",
  "origem": "Formulário Web",
  "dados_contato": "Nome | email | telefone",
  "observacoes": "..."
}
```

### Erros

| Código                     | Quando                                      |
| -------------------------- | ------------------------------------------- |
| 400 `nome_obrigatorio`     | POST sem nome — nada é criado               |
| 500 `marca_nao_encontrada` | Marca "NTC Agro" não encontrada/ativa       |
| 500 `funil_nao_encontrado` | Marca existe mas nenhum funil ativo         |
| 500 `erro_gravacao`        | Falha no INSERT — nada é criado (transação) |

## Notas de implementação

- **Toda a lógica vive dentro do callback da rota** — o pool de VMs do PocketBase não enxerga declarações de nível superior do arquivo.
- **INSERTS em SQL cru** (`app.db().newQuery`), dentro de `runInTransaction`: o Record API do PocketBase zera o autodate `created` e grava `NULL` em relations vazias (causa de "NOT NULL constraint failed" na 0029). No SQL cru, relation vazia é string `''` e `created` recebe a data explícita — mesma convenção dos backfills do projeto.
- O evento `negocio_criado` é gravado em `historico_eventos` (best effort, SQL cru, `autor_id=''`, `created` explícito) — mesmo padrão da rota `criar-completo`.
- Os ids do lead e do negócio criados são recuperados por filtro (entry_id / titulo + marca, desempate por `created` mais recente) na mesma transação.

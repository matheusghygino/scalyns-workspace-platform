# Relatórios diários, separação de páginas e correções de execução — v1.13.0-rc.22

## O que mudou

### Workflows e IA de comunicação separados

O menu de automação agora tem duas páginas:

- **Workflows** (`?page=automations`): somente workflows, templates, construtor visual e execuções de workflow.
- **IA de comunicação** (`?page=ai`): relatórios, plano de ação, execuções e configurações de IA.

A página de Workflows não renderiza mais varreduras ou conexões de IA.

### Relatório diário executivo

Nova área **Relatórios** na página de IA, com:

- geração manual por receita e período;
- agendamento diário do dia anterior;
- consolidação de Sales e Operações;
- inclusão de conversas sem lead e de clientes existentes;
- métricas de mensagens, ligações, chamadas perdidas, identidades externas, diálogo identificado e pendências;
- seções executivas com evidências e vínculos para conversas e leads;
- cobertura da coleta, incluindo sync Quo, transcrições disponíveis e ligações sem conteúdo;
- exportação em **PDF**;
- histórico com filtros, cancelamento, retomada de falhas e arquivamento.

O relatório usa o idioma configurado na receita e o fuso configurado para os relatórios.

### Plano de ação do relatório

Cada achado acionável pode propor:

- atividade de follow-up;
- solicitação de trabalho;
- avanço de etapa do lead.

Na aba **Plano de ação** é possível selecionar até 50 sugestões, revisar responsável, prazo e quadro, aplicar ou descartar. As ações guardam:

- trechos exatos de evidência;
- conversa e relatório de origem;
- vínculo com o registro criado no CRM;
- prevenção de duplicidade quando o relatório é gerado novamente.

Mudanças de etapa continuam sujeitas às transições/mapeamentos autorizados e são revalidadas no momento da aplicação.

### Execuções e histórico de varreduras

O painel **Execuções** agora separa:

- **Varreduras** e **Análises recentes**;
- estado real da análise: **Na fila**, **Processando**, **Pronta para revisão**, **Aplicada** ou **Falhou**;
- progresso por varredura, incluindo análises pendentes e falhas;
- detalhes dos itens com lead, conversa e link direto;
- filtros por estado;
- varreduras **canceladas ocultas por padrão**;
- ação **Arquivar** para varreduras finalizadas.

### Correções de execução

- Jobs de reconciliação agora usam a origem `reconciliation`, separada do botão de “novo conteúdo importado”.
- O worker renova o lease durante o sync Quo e não fica mais preso em “Na fila”.
- A rotina diária recupera a execução se o worker iniciar depois do horário configurado.
- Relatórios pausados por limite de tokens podem ser retomados após ajustar o orçamento.
- Relatórios com falha de evidência ou conteúdo de ligação indisponível ficam **parciais**, sem inventar fatos ou concluir serviços.
- O worker acelera a fila: quando há trabalho, o próximo poll ocorre em 250 ms em vez de esperar 15 s.

### Migração

`0060_ai_daily_reports` cria as tabelas de relatórios, itens, ações, efeitos e uso compartilhado da LLM. Também adiciona arquivamento de varreduras e recupera análises antigas que haviam sido bloqueadas pelo controle de “novo conteúdo importado”.

## Como testar na JSM

1. Faça o deploy da rc.22.
2. Abra **Automação → IA de comunicação**.
3. Confirme que **Workflows** e **IA de comunicação** são páginas separadas no menu.
4. Na aba **Relatórios**, clique em **Gerar relatório agora**:
   - escolha a receita;
   - escolha o dia anterior completo;
   - confirme os números Quo incluídos;
   - clique em **Gerar agora**.
5. Acompanhe as etapas:
   - Coletando Quo;
   - Analisando atendimentos;
   - Consolidando relatório;
   - Pronto ou Pronto com cobertura parcial.
6. Abra as seções e os itens para conferir evidências e links.
7. Baixe o **PDF**.
8. Abra **Plano de ação**, selecione, revise responsável/prazo e aplique.
9. Em **Execuções**, confira varreduras ativas, canceladas ocultas e o botão **Arquivar**.

Para a rotina automática, habilite **Gerar automaticamente o relatório do dia anterior** na receita e configure o horário e o fuso em **Relatório diário executivo**.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.22`
  - digest `sha256:404f8d49010ecce8ce0072e7242ded16249d8aa78caa23bc5fc3c7a9835c3bc5`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.22`
  - digest `sha256:458577b6fb071e3e7b1cf533e9893a1c83afe656dc4d02586739865784ca8bdf`

Manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` atualizados.

## Deploy

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=200 scalyns_api scalyns_worker
```

A migração `0060_ai_daily_reports` deve aparecer no log da API. Depois recarregue o CRM com `Ctrl+Shift+R`.

## Verificação técnica

- `pnpm --filter @scalyns/api typecheck`, lint e build.
- `pnpm --filter @scalyns/crm-web typecheck`, lint e build.
- `pnpm --filter @scalyns/api test`: 153 testes, 142 passando, 0 falhas e 11 integrações dependentes de banco skipadas.
- `node scripts/test-integrations.mjs --ai --browser`: 36/36, incluindo:
  - relatório com contato sem lead;
  - métricas determinísticas;
  - cobertura parcial;
  - PDF;
  - aplicação idempotente de ações;
  - separação Workflows/IA;
  - histórico de canceladas;
  - idiomas pt-BR/en e responsividade 320/768/1440 px.
- `node scripts/test-integration-images.mjs`: migrações, API, sessão/CSRF, criptografia, Hub/runtime, OpenAI, CRM/Workspace e worker nas imagens rc.22.

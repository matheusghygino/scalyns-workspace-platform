# Ciclos de aquisição e relatório executivo — v1.13.0-rc.27

## Política dos indicadores

Versão da política: `customer-cycle-v1`.

- **Novos leads:** clientes únicos por ciclo de aquisição, pela data original da solicitação. Cards em Sales e Clientes/Follow-up com o mesmo contato ou linhagem não geram duas aquisições.
- **Reativados:** nova solicitação após **mais de 90 dias de calendário sem serviço**, no fuso do relatório. Já estão incluídos em Novos leads.
- Exatamente 90 dias continua recorrente. Uma solicitação no dia 89 com limpeza no dia 95 continua no ciclo original.
- Contatos repetidos antes da primeira limpeza de uma reativação não abrem vários ciclos.
- **Ganhos:** primeira limpeza efetivamente concluída de cada ciclo, pela data em que ocorreu. Agendamento, relato em conversa e movimentação para Won não comprovam execução.
- **Clientes atendidos novamente:** clientes com limpeza posterior à primeira do ciclo no período. Uma primeira limpeza de reativação entra como ganho do novo ciclo.
- **Valores ganhos:** valores comerciais conhecidos, por moeda, dos ciclos que chegaram à primeira limpeza. Uma reativação só usa o valor confirmado do próprio serviço; não herda a venda anterior. Valores desconhecidos ficam fora do ticket médio.

O histórico completo é classificado antes do recorte de período. Um serviço antigo importado hoje pode corrigir a classificação atual, sem virar lead de hoje. Os ciclos são reconstruídos em uma leitura consistente do histórico; as solicitações genuínas e sua proveniência ficam em `crm_acquisition_requests`.

O dashboard, as exportações e os KPIs comerciais do relatório de IA usam esse mesmo modelo. O dashboard e cada exportação compartilham um snapshot entre seus indicadores. Os estoques operacionais de cards abertos e a operação dos pipelines continuam com suas próprias finalidades.

## Datas e identidade

- Datas `YYYY-MM-DD` abrangem todo o último dia no fuso selecionado: início inclusivo e fim exclusivo. O padrão é `America/New_York`, com horário de verão considerado.
- CSV aceita `created_at`, `acquired_at`, `updated_at`, `closed_at` e `record_kind`; dados inválidos são rejeitados antes da criação do contato.
- Jobber preserva a data original de requests e jobs. Serviços têm `occurred_at` separado do instante de sincronização/conclusão administrativa.
- Quo usa a interação original. O primeiro inbound conhecido, por mensagem ou ligação, pode recuperar a entrada histórica de um card existente, sem criar um novo ciclo a cada contato.
- Criação/reabertura por relatório de IA usa a data da evidência. Solicitações comerciais revisadas em cards existentes também são registradas nessa data, com deduplicação.
- Importações sem data comprovada não recebem a data atual como aquisição. A auditoria informa datas ausentes, serviços concluídos sem data e identificadores ambíguos.
- Telefone/e-mail só resolvem automaticamente um contato único. Correspondências ambíguas da fonte aguardam revisão e não fabricam novos clientes.
- A visibilidade segue os recursos e concessões das integrações. A projeção do ciclo não copia nome, origem, tags ou valores de cards não autorizados.

## Conciliação da contagem de leads

No dashboard, abrir **Conferir contagem de leads**. A consulta também está disponível em:

```http
GET /dashboard/acquisition-audit?from=2026-11-01&to=2026-11-05&timezone=America%2FNew_York
```

A resposta contém:

- Novos ciclos, reativações, ganhos, recorrência e serviços realizados.
- Chegadas importadas por origem **separadas** dos novos ciclos únicos.
- Cards criados no período para comparação com a antiga contagem.
- Eventos com motivo de inclusão/exclusão, data de negócio/proveniência, limpeza anterior e primeira limpeza do ciclo.
- Versão da política, fuso, instante do snapshot e pendências de qualidade dos dados.

O modal exporta os eventos em CSV e usa os mesmos filtros de origem, pipeline, etapa, responsável e tag das consultas. Cada ciclo contabilizado tem uma linha de conciliação; quando a origem é um evento restrito, é usada a projeção autorizada do ciclo.

### Referência Google Local Services

Os **29 leads entre os dias 1 e 5** informados na plataforma devem ser comparados com **Chegadas importadas da fonte**, no mesmo mês/ano e fuso. Esse total pode conter contatos recorrentes ou repetidos; não é automaticamente o número de novos clientes.

Comparar depois as outras origens, os ciclos únicos, os cards duplicados e as pendências. Não há meta fixa de 29/31 nem ajuste artificial para converter 72 em um número predeterminado. A conciliação dos dados reais deve ser feita após o deploy e a sincronização correspondente.

## Edição executiva de IA

- Visão padrão para a equipe com resumo gerencial, oito KPIs, pontos fortes, atenção, melhorias e práticas a manter.
- **PDF de duas páginas**, independentemente do número de achados técnicos.
- Evidências, transcrições, ações e detalhes por cliente ficam em **Detalhes técnicos internos** e no plano de ação.
- A narrativa fornece observações qualitativas; os números vêm do snapshot comercial e das métricas de comunicação. Números inventados pela narrativa não substituem os KPIs.
- Seções antigas/literais, IDs, telefones e nomes identificados de clientes não são copiados para o resumo executivo.
- KPIs comerciais abrangem as origens autorizadas do CRM. KPIs de comunicação abrangem os números Quo selecionados; as populações são explicitadas na tela/PDF.
- **Atualizar edição executiva** reconstrói um relatório antigo/pronto com os registros atuais e as análises já armazenadas, sem nova inferência e sem recriar/alterar ações.
- Cada atualização persiste uma nova revisão em `ai_report_executive_revisions`, com o snapshot comercial utilizado. Edições anteriores permanecem registradas.
- Itens DeepSeek com `ai_evidence_fallback` não geram ações de CRM. A aplicação em lote considera as próprias atualizações do plano ao validar uma mudança de etapa, mantendo a detecção de alterações externas.

## Migração

Aplicar **`0063_acquisition_business_dates`** antes de iniciar a API/worker novos:

- `leads.acquired_at` e `leads.acquisition_date_source`.
- `crm_services.occurred_at` e `crm_services.occurred_date_source`; preenchimento apenas de serviços já concluídos com data disponível.
- `crm_acquisition_requests`, com chaves de negócio únicas e vínculos restritos ao mesmo workspace.
- `ai_reports.executive` e `ai_report_executive_revisions`.

As datas desconhecidas dos leads não são preenchidas em massa com o instante do deploy. Quando houver data histórica comprovada em fonte/CSV/interação, o modelo pode recuperar essa informação.

## Validação

- Build API e dependências; typechecks API/CRM.
- Unitários da API: **169 testes, 158 passando, 11 skips, nenhuma falha**.
- Aquisição: migração, HTTP/CSV, filtros, fuso/DST, identidade, visibilidade, deduplicação concorrente, conciliação e valor da reativação.
- IA: geração, revisão executiva sem nova LLM, ações concorrentes/idempotentes, solicitação após >90 dias e fallback DeepSeek sem criação de CRM.
- Jobber: **24 passando, 1 browser skipado**; comunicações Quo: **28/28**; lifecycle: **1/1**.
- ESLint dos módulos alterados sem erros; permanecem avisos de React Hooks/Fast Refresh nas telas existentes.
- Builds de API/CRM concluídos.
- Navegador real (`--ai --browser`): **42/42**, incluindo relatório executivo em pt/en, PDF de duas páginas e plano de ação.
- Imagens linux/amd64 construídas e verificadas com PostgreSQL descartável: migração/seed, API/worker, sessão/CSRF, Hub, runtime, auditoria de aquisição com CSV, UI e URLs de runtime.

## Imagens e deploy

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.27`
  - digest `sha256:ef09096fe6f03a42c6d2e7edd3bafdebe4eb1638a5c7dfc0086e80c23a2bb53a`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.27`
  - digest `sha256:6481fd82a8b942028fbae7ffc51423c94363a219ec40648bc4b798a20fa5779d`
- Manifests: `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` já apontam para rc.27.
- Imagens publicadas no Docker Hub.

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose run --rm --no-deps scalyns_api pnpm --filter @scalyns/db db:migrate
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=200 scalyns_api scalyns_worker
```

Depois, recarregar o CRM com `Ctrl+Shift+R`, abrir a conciliação no período correto e atualizar a edição executiva dos relatórios antigos que serão compartilhados com a equipe.

# Integration Hub — arquitetura e auditoria

Data da auditoria: **28/10/2026**. Referência funcional: `docs/apps/crm/scalyns-crm-base-de-conhecimento-llm.md`, conferida no código local. O checkout já continha alterações extensas; elas são parte da base preservada. Não foi encontrado `AGENTS.md` no repositório.

## Estado encontrado

| Área | Evidência | Estado anterior ao incremento |
| --- | --- | --- |
| Sessão/workspace | `apps/api/src/shared/http/middleware.ts`, `shared/auth/csrf.ts` | Cookie de sessão, membership ativa, permissões e CSRF. Um header de workspace não substitui a validação da membership. |
| Aplicativos | `packages/db/src/schema/workspace-apps.ts`, `modules/workspaces/` | CRM e ERP compartilham API e banco. Aplicativo habilitado não é uma autorização de dados externos. |
| Conectores | `modules/connectors/connector.service.ts`, `connector.registry.ts` | Configurações em `connector_configs`, tokens em `oauth_tokens`. Múltiplas contas liberadas somente para Google Ads. |
| Credenciais | `shared/crypto/secrets.ts`, `connector.service.ts:197-225` | AES-256-GCM existente; Google/Meta gravavam tokens em claro. Helper aceitava ausência de chave. |
| OAuth | `connector.service.ts:304-324`, `modules/calendar/calendar.routes.ts` | Conectores com estado assinado; Calendar com nonce persistido vinculado à sessão, expiração e uso único. |
| Desconexão | `connector.service.ts:93-96`, schema `communications.ts` | Exclusão física da conexão podia apagar histórico por cascata. |
| Quo | `modules/communications/communication.service.ts` | Inbox, contatos/participantes, SMS, chamadas, envio e criação opcional de contatos/leads reais. Sem webhook durável; paginação incompleta e alguns erros tratados como lista vazia. |
| Inbox | `communication.routes.ts:7-32`, `communication.service.ts:19-65` | Leitura por workspace, sem isolamento por canal/time; envio usa permissão legada de e-mail. |
| Identificação | schemas `communications.ts`, `jobber.ts`; `jobber-crm.service.ts` | Vínculos Jobber por conexão. Índices/consultas Quo frequentemente sem conexão e sem unicidade. Não é seguro liberar múltiplas contas Quo ainda. |
| Jobber | `connector.sync.ts`, `jobber-crm.service.ts`, `connector.routes.ts` | OAuth, cinco entidades persistidas, paginação/cursor, histórico, conciliação e projeções opcionais implementados. Sem quotes/webhooks. Lock de sincronização em memória. |
| Google Ads | `providers/google-ads.provider.ts:88` | Consulta de desempenho em v19; não importa leads LSA. Versão requer atualização. |
| Calendar | `modules/calendar/`, schema `calendar.ts` | Conexão individual, fila persistente, leases, conflitos e push/poll. Preservar propriedade individual. |
| Campanhas | `modules/email/email.service.ts`, `modules/sms-marketing/sms-marketing.service.ts` | E-mail **e SMS** possuem jobs persistidos; não possuem o mesmo claim/lease robusto do Calendar. Opt-out de SMS era processado ao consultar relatório. |
| Worker | `apps/worker/src/index.ts` | Poller autenticado com `INTERNAL_JOB_TOKEN`; chama Jobber, Calendar, e-mail, SMS e limpeza. Execução sequencial pode atrasar tarefas urgentes. |
| Automações | `modules/automations/automation.service.ts:89-141` | `lead.moved`, `move_lead`, `send_email`, síncronos. Condições, esperas e webhooks visuais não são executores. |
| Leads/atividades | `modules/pipelines/pipeline.service.ts`, `modules/activities/activity.service.ts` | Serviços com autorização/auditoria. Move de lead pode enviar Slack/e-mail via efeitos posteriores. Atividades já possuem versão; leads ainda não. |
| Eventos/pacotes | `packages/events`, `workflows`, `analytics`, `permissions` | Preparatórios; implementação efetiva está na API. Não há outbox compartilhada. |
| Interface | `apps/crm-web/src/pages/integrations/`, `packages/ui`, `packages/sdk/src/i18n.ts` | Catálogo e ajuda já existem no CRM. Portal só tinha Apps/Empresas. Componentes, temas e pt-BR/en reutilizáveis. |
| IA | API, packages e dependências | Sem adaptadores ou módulo de IA implementado. Insights do dashboard são determinísticos. |
| ERP | `modules/erp`, `packages/erp-domain`, `apps/erp-web` | CRUD e módulos financeiros reais, testes de integridade; README que diz scaffold está desatualizado. |
| Testes/deploy | scripts em `package.json`, `scripts/test-erp-financial.mjs`, `deploy/` | `tsx --test`, PostgreSQL descartável via Docker, imagens API/worker/web e Drizzle. Sem prova de homologação externa nesta auditoria. |

Os READMEs do worker e da raiz, além de planos antigos do Jobber, não representam todo o código atual. O catálogo de GA4 continua “em breve” mesmo havendo trechos de consulta. Não promovê-lo por esta mudança.

## Decisões de implementação

1. Reutilizar `connector_configs` como conexão compartilhada e `oauth_tokens` como armazenamento OAuth. Segredos de configuração passam por um único tratamento de armazenamento/redação. Não criar outro cadastro de contatos, leads, atividades ou faturas.
2. Acrescentar pausa e desconexão persistentes, versão administrativa e resultado de teste. Desconectar remove credenciais locais e desabilita consumo, preservando IDs e dados importados. Revogação no fornecedor é uma operação distinta, dependente do contrato.
3. Persistir grants por conexão/aplicativo/capacidade. Somente capacidades com consumidor real podem ser concedidas. O incremento 7.1 disponibiliza OpenAI para comunicações CRM selecionadas; ERP e demais provedores IA permanecem pendentes. Backfill preserva concessões CRM legadas; não autoriza novos consumidores nem ativa automações.
4. Toda operação administrativa exige identidade owner/admin e permissão específica. Concessão não substitui permissão do usuário ou autorização do registro. Conexões Calendar individuais continuam no seu armazenamento, visíveis somente ao próprio membro no Hub.
5. Preservar os endpoints legados, usando as mesmas regras de credenciais/ciclo de vida. Não considerar teste de credencial como sincronização concluída.
6. A fila do incremento 3.1 reutiliza PostgreSQL e padrões do Calendar; no 7.1 também executa `openai.analyze`, com reserva de consumo e proteção contra repetição incerta. Pausa/revogação são revalidadas antes de persistência/efeitos. Migração geral do executor síncrono permanece explícita, sem consumidores duplicados.

## Contratos e modelo progressivo

### Núcleo deste incremento

- Conexão: `connector_configs`, com `paused_at`, `disconnected_at`, `version`, datas e resultado de teste.
- Autorização: `integration_app_grants`, única por conexão/aplicativo, com lista validada de capacidades. Workspace validado também nas consultas; referências não são aceitas apenas por ID.
- OAuth: estados persistidos por hash, sessão, membership, conexão, versão, expiração e consumo único. Fluxos iniciados antes de pausar/desconectar não podem reativar uma conexão.
- Saúde: autenticação, operação (ativa/pausada/desconectada) e sincronização mostradas separadamente. Ausência de execução é “nunca executada”, não sucesso.
- Quo exige teste para novas chaves/substituições; canais importados incompatíveis bloqueiam a reconexão. Identificação universal da organização e múltiplas contas continuam pendentes.
- Flag `INTEGRATION_HUB_ENABLED` controla a superfície administrativa nova. Ela não desabilita os conectores nativos existentes.
- Administração: `/integrations` sobre os serviços existentes. Dados de domínio e painéis de pipelines ficam no CRM.

### Conciliação operacional nativa

O motor de conciliação foi implementado sobre o mesmo PostgreSQL e worker. Ele persiste eventos antes do ACK, usa leases/deduplicação, mantém casos e receipts idempotentes e inicia em modo assistido. A arquitetura, limites e operação estão em [../reconciliation/architecture.md](../reconciliation/architecture.md) e [../reconciliation/operations.md](../reconciliation/operations.md). Jobber quotes passaram a ser importados como evidência comercial; o motor não as converte automaticamente em ganho, serviço realizado ou pagamento.

### Próximos incrementos

- Mapeamentos: `(workspace, provider, connection, externalAccount, entityType, externalId)`; migração validada dos vínculos legados antes de múltiplas contas.
- Envelope: `version`, `eventId`, `workspaceId`, `connectionId`, `provider`, `type`, `resource`, `occurredAt`, `receivedAt`, `correlationId`, `causationId`, `source` e política de efeitos.
- Eventos duráveis autenticados → jobs com leases/retentativas → dados normalizados → outbox/projeções autorizadas. Confirmar webhook somente depois da persistência.
- Checkpoints só avançam após commit da página. Reconciliação inclui registros antigos, atualizações de status e créditos.
- Ator de serviço distinto de pessoa responsável; tokens de extensão com escopos, expiração, revogação e auditoria.
- IA 7.1 implementada: tarefas/prompt/schema/modelo versionados, contextos mínimos, evidências autorizadas, consumo conhecido/desconhecido, reservas atômicas e aplicação transacional com snapshot do lead e versões de política. Padrão: revisão humana. Especificação e limites em [communication-ai.md](./communication-ai.md).

## Plano por fases e aceite

| Fase | Critério de entrega |
| --- | --- |
| 1 Auditoria/contratos | Evidências, documentação oficial, plano e bloqueios registrados. |
| 2 Integration Core | Conexões administráveis no Workspace, credenciais protegidas, grants efetivos, desconexão preservando histórico e testes de isolamento. |
| 3 Eventos/infraestrutura | Persistência antes do ACK, claim concorrente, retomada após restart, retry e checkpoint corretos. |
| 4 Quo/chamadas perdidas | Audiência no servidor, opt-out na ingestão, atividade e prazo duráveis, tentativa separada de contato efetivo, teste de DST/restart/corrida. |
| 5 LSA | Leitura de leads/conversas, reconciliação de antigos, ambiguidades revisáveis; produção depende de conta e developer token autorizados. |
| 6 Jobber | Importações/projeções preservadas, quotes homologadas, webhooks e consumo ERP explicitamente autorizado. |
| 7 Primeiro fluxo IA | OpenAI: conexão → conversa autorizada → sugestão validada → aprovação → atualização auditada sem efeitos externos implícitos. |
| 8 Demais provedores | Anthropic/Gemini com adaptador próprio, modelos homologados, consumo e limites. |
| 9 Biblioteca/editor | Parcial: motor 9.1 com gatilhos, condições, ações, modelos, construtor guiado/canvas e histórico. Faltam espera/agendamento/ramificação, simulação, editor de arestas, versionamento visual e extensões. |
| 10 Operação comercial | Daily Tasks sobre Atividades, Owner Review, indicadores definidos e resumo por template com IA opcional. |
| 11 Consolidação | Migrações, segurança, desempenho, regressões, acessibilidade, operação e recuperação verificadas. |

## Compatibilidade, riscos e validação

- Deploys standalone precisam continuar administrando as conexões pelo CRM. O Portal é uma entrada adicional sobre os mesmos registros.
- Não liberar múltiplas contas Quo/Jobber/Slack antes de ajustar todos os caminhos que escolhem uma conexão padrão.
- Não publicar isolamento por Sales/IVR antes da homologação; `phone-menu` não comprova seleção da opção 1.
- Não tornar a criptografia uma migração SQL com chave em texto. O backfill de segredos é operacional, idempotente, com dry-run, leitores compatíveis e chave externa ao banco.
- Testar instalação vazia e upgrade com vínculos; não renumerar migrations antigas nem inferir ordem apenas pelo nome do arquivo.
- Pausa não apaga histórico. Revogação do grant retira uso pelo aplicativo; permissões sobre contato/lead não são derivadas do grant.
- Não prometer exactly-once para rede externa. Resultado incerto deve ser reconciliado antes de repetir ações sensíveis.
- Métricas e resumos devem respeitar autorização das fontes e não somar moedas.
- Sem acesso de conta: executar testes sintéticos, contratos e partes independentes; manter homologação externa separada.

## Dependências externas

Fontes, versões e limitações: [external-contracts.md](./external-contracts.md). Nenhuma credencial real ou payload de cliente está incluído nos documentos. [progress.md](./progress.md) distingue entrega, testes locais e homologação externa.

Operação e recuperação: [operations.md](./operations.md). Fluxos pela interface: [user-guide.md](./user-guide.md).

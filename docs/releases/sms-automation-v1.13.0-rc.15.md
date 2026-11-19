# SMS diagnostics and pipeline automation — v1.13.0-rc.15

## SMS: causa visível, retentativa segura e pré-validação

- O diagnóstico sanitizado do Quo agora é persistido em `sms_campaign_recipients.error_details` e `sms_delivery_jobs.last_error_details`.
- A tela da campanha mostra status HTTP, código/título/mensagem do provedor, trace e correlationId, sem chave, telefone ou payload bruto.
- Erros permanentes de validação não são repetidos três vezes; 429/5xx/rede continuam com retentativa limitada e `Retry-After`/backoff.
- 401/403 do Quo são tratados como bloqueio de integração: o job fica pendente, os destinatários não são marcados como falhos e é necessário reconectar/testar o Quo.
- Destinatários só ficam **Failed** em falha definitiva; durante retentativa permanecem pendentes com o último diagnóstico.
- Botões **Tentar falhos** na campanha e **Tentar este destinatário** reenviam somente falhas, de forma idempotente por destinatário.
- Antes de enfileirar: canal conectado, grant `sms.send`, remetente válido (`PN...` ou E.164), destinatários E.164 e conteúdo de 1–1600 caracteres **depois da reescrita dos links de tracking**. Conteúdo acima do limite bloqueia a campanha com mensagem clara.
- O envio de teste passa a exibir o diagnóstico completo retornado pelo Quo.

Se o erro persistir após o deploy, a tela mostrará a causa real (por exemplo, número sem registro A2P, remetente restrito, conteúdo/link inválido ou erro do provedor) sem precisar abrir o terminal.

## Automação dos três pipelines

- Receitas podem ser criadas para Sales, Clientes e Re-engagement.
- O editor oferece **Usar sequência recomendada**, gerando transições entre as etapas abertas na ordem do pipeline.
- Avanços entre etapas abertas continuam automáticos quando configurados.
- Etapas finais (ganho/perda/reativação/encerramento) podem ser automáticas somente com:
  - mapeamento explícito de desfecho na receita;
  - confirmação explícita do desfecho na conversa;
  - evidência direta de cliente/equipe, nunca resumo Quo ou interlocutor desconhecido;
  - confiança acima dos limites automáticos;
  - ausência de ambiguidades/avisos;
  - transação, auditoria e proteção contra reaplicação/reabertura.
- A análise agendada usa o pipeline da receita, vincula somente cards compatíveis e evita criar um novo lead de Sales a partir de conversa de cliente/reativação ou duplicar uma ficha de carteira.

## Atividades e demandas

- A IA continua criando próximas atividades e demandas com evidência.
- Agora também propõe **concluir/reagendar atividades abertas** e **alterar status, prioridade, prazo ou motivo de espera de demandas abertas** vinculadas ao lead.
- O modelo recebe apenas IDs de candidatos gerados pelo sistema; IDs inventados, alvos de outro lead e alterações sem vínculo são rejeitados.
- Atualizações de atividades/demandas exigem revisão humana nesta versão, com edição antes de aplicar.
- Aplicação usa os serviços de domínio, permissões atuais, histórico/auditoria e deduplicação por alvo/ação/evidência.

## Migração

`0056_sms_delivery_diagnostics`:

- adiciona `error_details` aos destinatários e `last_error_details` aos jobs;
- amplia o check de `ai_action_applications` para os novos tipos de atualização.

## Deploy

Imagens API/worker e CRM: `v1.13.0-rc.15`. Os manifests em `deploy/jsm` e `deploy/scalyns-crm` já apontam para a nova tag.

- API/worker: digest `sha256:edd16f3c4080601eb106a413853e4d07b170def015bc5eddf630475fa380f53a`.
- CRM: digest `sha256:7316dfa60261c9273932e478a56ee4ab167c133becc9216a08d398a17d83b32d`.

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=100 scalyns_api scalyns_worker
```

Depois de subir, recarregue com `Ctrl+Shift+R` e:

1. Abra a campanha SMS com falha e confira o diagnóstico do destinatário.
2. Use **Tentar falhos**. Se o erro voltar, o código/mensagem/trace do Quo estarão visíveis.
3. Em Automações, crie/edite uma receita por pipeline e use a sequência recomendada.
4. Habilite a receita em revisão humana primeiro; depois ative o automático limitado quando validar as propostas.
5. No Inbox/card, confira propostas de atualização de atividade/demanda, edite o que precisar e aprove.

## Verificação

- `pnpm typecheck`, lint da API e do CRM sem erros.
- `node scripts/test-integrations.mjs --communications`: diagnóstico, retry de falhos, bloqueio de conteúdo acima do limite e regressões Quo.
- `--ai --browser`: planner, propostas de atualização de atividade/demanda, revisão, deduplicação, etapa final automática, permissões e rollback.
- `--jobber --browser`, `--lifecycle`, `--acquisition`, `--runtime` e suíte Hub.
- `node scripts/test-integration-images.mjs` com Chrome, incluindo Dashboard.

Fornecedores nos testes são sintéticos; a causa real do envio SMS será confirmada na conta Quo do cliente pela tela de diagnóstico.

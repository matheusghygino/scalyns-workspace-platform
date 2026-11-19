# Correções de UI, cancelamento e horário da varredura — v1.13.0-rc.19

Esta versão corrige os textos com acento do painel de monitoramento e adiciona controle explícito sobre varreduras em andamento/agendadas.

## O que mudou

### Textos e acentos

- Corrigido o encoding de `ai-monitoring.tsx`, que exibia textos como `SaÃºde`, `anÃ¡lises`, `ConcluÃ­da` e `Cancelada`.
- Removido o BOM do arquivo e corrigidos todos os textos em pt-BR do painel.
- Corrigido o separador `Â·` em rótulos de canais.
- Corrigido o seletor de modelos por provedor (DeepSeek, Groq e OpenRouter) e o rótulo da fonte **SMS** na receita.

### Cancelar varredura

No painel **Monitoramento de IA**, cada varredura **Na fila** ou **Executando** agora mostra o botão **Cancelar varredura**.

- A varredura passa para o estado **Cancelada**.
- O job pendente é encerrado e não será executado.
- Análises já enfileiradas por aquela varredura, ainda pendentes, também são canceladas.
- Se a varredura já estiver executando, o processamento para no próximo ponto seguro e não continua enfileirando novas conversas.
- Endpoint novo: `POST /ai/reconciliation/runs/:id/cancel`.
- Migração `0058_ai_reconciliation_cancel`.

### Cancelar a rotina diária

Cada receita com reconciliação diária ativa mostra:

- um selo **Diária às HH:MM · fuso**;
- o botão **Desativar execução diária**, que impede novas execuções automáticas sem apagar a receita.

### Horário explícito e teste imediato

- O botão da receita agora se chama **Executar varredura agora**.
- O diálogo deixa claro que a varredura é enfileirada imediatamente e que o horário diário (`02:00`, por exemplo) vale apenas para a execução automática.
- No editor da receita:
  - o campo passou a se chamar **Horário da execução diária**;
  - o fuso passou a se chamar **Fuso da execução diária**;
  - a descrição explica que varreduras manuais começam imediatamente;
  - corrigida a descrição do período padrão da varredura manual.

## Como testar

1. Abra **Automações → IA de comunicação**.
2. Confirme que os textos do monitoramento estão com acentos corretos.
3. Em uma receita, clique em **Executar varredura agora**:
   - confirme a mensagem de execução imediata;
   - escolha o período e clique em **Executar agora**.
4. Enquanto a varredura estiver **Na fila** ou **Executando**, clique em **Cancelar varredura** e confirme.
5. Confirme o selo **Cancelada**.
6. Em uma receita com execução diária ativa, clique em **Desativar execução diária** e confirme que o selo **Diária às …** desaparece.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.19`
  - digest `sha256:0b0f2659178b17e9c7d49956622da58984fd5e512ecae5a996101f8d58626f4e`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.19`
  - digest `sha256:d0c8f3a3b82831b1876f6882150fbfaf0631c304d5f628a8d74e2c5c19a202ba`

Manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` atualizados.

## Deploy na JSM

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=150 scalyns_api scalyns_worker
```

A migração `0058_ai_reconciliation_cancel` deve aparecer no log da API. Depois recarregue o CRM com `Ctrl+Shift+R`.

## Verificação técnica

- `pnpm --filter @scalyns/api typecheck`, lint e build.
- `pnpm --filter @scalyns/crm-web typecheck`, lint e build.
- `pnpm --filter @scalyns/api test`: 139 testes executados, 0 falhas (11 integrações dependentes de banco ficam skipadas).
- `node scripts/test-integrations.mjs --ai --browser`: 26/26, incluindo:
  - receita visual em pt-BR e inglês;
  - monitoramento com acentos;
  - varredura manual;
  - cancelamento de varredura;
  - aprovação editada e evidências;
  - responsividade 320/768/1440px.
- `node scripts/test-integration-images.mjs`: migrações, API, sessão/CSRF, criptografia, Hub/runtime, CRM/Workspace e worker nas imagens rc.19.
- Bundle da imagem verificado sem mojibake e com o botão **Cancelar varredura**.

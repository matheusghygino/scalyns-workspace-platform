# Homologação — Workflows B1.2

Candidata CRM/API `1.13.0-rc.1`, worker `1.4.0-rc.1` (mesma imagem API). Workspace permanece `1.9.0-rc.1`. Migrations `0048_automation_engine` e `0049_automation_schedule`. Imagens publicadas no Docker Hub:

| Componente | Tag |
| --- | --- |
| CRM | `matheushygino/scalyns-crm-web:v1.13.0-rc.1` |
| API/worker | `matheushygino/scalyns-api:v1.13.0-rc.1` |

Índices: CRM `sha256:81a15883e15299f25eef5933ac97f8671522ae343c138f7aaae08edc90fd6766`, API `sha256:b58ebdb6ebfcffd51496b3dce2a105b18dad800618f0abdfa66112bbce2c911d`. Manifesto completo em [images.workflows-rc2.json](./images.workflows-rc2.json). Bundle offline: `scalyns-workflows-v1.13.0-rc.1-final.tar`, SHA-256 `018b45091ec446fa78a8f489b1d060e72703375f54439cb23d842805bd0f10d8`.

## Atualização local/servidor

Atualizar CRM e API/worker juntos. O worker é obrigatório para executar workflows e verificar agendamentos; sem ele, execuções ficam `queued` e a agenda não avança.

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
```

A API aplica migrations até `0049` no start. Preservar a `SECRETS_ENCRYPTION_KEY`. Não é necessário alterar `INTEGRATION_RUNTIME_ENABLED` para workflows. A lane usa `INTEGRATION_POLL_INTERVAL_MS` (15 s padrão).

## Roteiro

1. Login e conferir leads, pipelines, Inbox e integrações existentes.
2. Abrir **Workflows**. Verificar os 13 modelos. Criar um rascunho a partir de um modelo, revisar etapas e salvar.
3. Ativar um fluxo de teste simples: **lead muda de etapa → adicionar nota**. Mover um lead de homologação e conferir **Ver execuções** e o passo registrado.
4. Testar uma condição que não corresponde e confirmar execução `skipped` sem efeitos.
5. Criar um fluxo com **espera** de 1 minuto, executar manualmente e confirmar o estado `waiting`; após o prazo, confirmar a retomada dos passos seguintes.
6. Criar um fluxo com **ramificação** e confirmar que apenas o caminho então ou senão gera efeitos.
7. Criar um **agendamento diário** em horário futuro, conferir `next_run_at`, pausar e reativar; validar que só leads abertos do pipeline são considerados e que o limite diário é respeitado.
8. Usar **Simular** com um lead e conferir o plano sem alterações no CRM, mensagens ou chamadas externas.
9. Conferir o canvas visual: arrastar nós, usar **→** para reconectar a ordem, clicar em um passo e editar; voltar ao construtor guiado.
10. Só testar e-mail/SMS/Slack/webhook com contas e destinos de homologação autorizados. Webhooks exigem HTTPS público; endereços privados são bloqueados.
11. Confirmar que executar o mesmo fluxo não duplica efeitos após interrupção simulada (parar o worker durante uma execução e conferir `automation_interrupted`).

Workflows não disparam em importações CSV/Jobber nem em mudanças aplicadas pela IA. Cascatas entre workflows param na profundidade 3.

Limitações desta entrega: sem loops, versionamento/rollback visual, webhooks de entrada ou cron/intervalos além do diário.

## Operação

- Pausar o workflow impede novas execuções; execuções já enfileiradas ou em espera são ignoradas ao vencer se o fluxo não estiver ativo.
- Recuperar lease expirado marca a execução como falha, sem repetir passos.
- Histórico e auditoria permanecem no CRM. Não apagar tabelas `automation_*` como rollback.
- `node scripts/test-integrations.mjs --workflows --browser` executa a suíte com PostgreSQL descartável e navegador real.

Nenhuma instalação da JSM foi atualizada por este incremento.

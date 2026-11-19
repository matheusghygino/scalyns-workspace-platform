# Chamadas no relatório, retomada e menos falhas — v1.13.0-rc.23

## Causa corrigida

O relatório anterior analisava principalmente conversas. O conteúdo das ligações era buscado tarde, por item, e podia:

- falhar sem tentar o resumo quando a transcrição não estava disponível;
- derrubar todo o item por uma falha isolada de uma chamada;
- perder chamadas sem conversa vinculada;
- gastar tokens com transcrições longas e narrativa extensa;
- impedir a retomada depois de um relatório cancelado.

## O que mudou

### Conteúdo das chamadas

- Resumo e transcrição do Quo são buscados e persistidos em `communication_calls`.
- O conteúdo fica em cache por 24 horas para não ser buscado novamente em cada relatório.
- A análise usa o resumo e um trecho limitado da transcrição; o conteúdo completo fica disponível no relatório para revisão.
- Se resumo ou transcrição estiverem indisponíveis, a chamada não derruba o relatório: a cobertura fica parcial e o motivo é exibido.
- Chamadas sem conversa vinculada agora viram itens do relatório, agrupadas por telefone/canal.
- A tela de cada atendimento mostra **Conteúdo das ligações Quo** com resumo/transcrição e data.

### Retomada

- Relatórios **cancelados** agora podem ser retomados.
- A retomada preserva itens concluídos e reprocessa apenas pendentes/falhos.
- Relatórios parciais/falhos continuam permitindo retomar itens com falha.
- Ações já aplicadas são preservadas e não duplicadas.

### Menos falhas e menos tokens

- Evidências são comparadas com normalização de espaços e Unicode, reduzindo falsos `ai_evidence_invalid`.
- O prompt foi reduzido para uma ficha objetiva de atualização do CRM.
- Resumo executivo é curto; achados, ações, evidências e vínculos com o CRM são a prioridade.
- O relatório limita evidências, pontos críticos e ações por atendimento.

### Migração

`0061_ai_report_call_content` adiciona o cache de conteúdo às chamadas, permite itens de relatório sem conversa e adiciona os IDs das chamadas aos itens.

## Como testar

1. Faça o deploy da rc.23 e recarregue o CRM.
2. Abra **Automação → IA de comunicação → Relatórios**.
3. Gere um relatório do dia **03/11/2026**.
4. Abra um atendimento com ligação e confira **Conteúdo das ligações Quo**.
5. Se houver chamadas sem resumo/transcrição, confira a cobertura e os avisos.
6. Abra **Plano de ação** e revise as sugestões de atualização do CRM.
7. Para um relatório interrompido, use **Retomar relatório**; para falhas parciais, use **Retomar falhas**.
8. Para chamadas sem conversa, o item aparece como **Registro de chamada · sem conversa vinculada**.

## Imagens

- API/worker: `matheushygino/scalyns-api:v1.13.0-rc.23`
  - digest `sha256:430d9fb7404054f2044b3d2a29d13c1a8c63d34854e32ebc49715712a03aff7a`
- CRM: `matheushygino/scalyns-crm-web:v1.13.0-rc.23`
  - digest `sha256:d40b5f9011e78169a80e354f811e2a74ff461b02538c0cdd52397fd7e0a774ce`

Manifests `deploy/jsm/docker-compose.yml` e `deploy/scalyns-crm/docker-compose.yml` atualizados.

## Deploy

```sh
docker compose pull scalyns_api scalyns_worker scalyns_crm_web
docker compose up -d scalyns_api scalyns_worker scalyns_crm_web
docker compose logs --tail=200 scalyns_api scalyns_worker
```

A migração `0061_ai_report_call_content` deve aparecer no log da API. Depois recarregue o CRM com `Ctrl+Shift+R`.

## Verificação

- `pnpm --filter @scalyns/api typecheck`, lint e build.
- `pnpm --filter @scalyns/crm-web typecheck`, lint e build.
- `pnpm --filter @scalyns/api test`: 153 testes, 142 passando, 0 falhas, 11 integrações dependentes de banco skipadas.
- `node scripts/test-integrations.mjs --ai --browser`: 38/38, incluindo chamadas sem conversa, conteúdo persistido, PDF, plano de ação e retomada de relatório cancelado.
- `node scripts/test-integration-images.mjs`: imagens rc.23 verificadas.

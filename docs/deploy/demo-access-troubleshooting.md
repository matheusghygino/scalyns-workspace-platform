# Diagnóstico da entrada no teste ERP/CRM

Os formulários usam o mesmo componente Astro, o mesmo gateway `lead-gateway`, `form_id=scalyns` e o mesmo widget Turnstile. `formSource` identifica o produto como metadado. Depois da captura, cada produto solicita sua sessão à API da própria demo.

As APIs CRM e ERP devem receber a **Secret Key correspondente ao widget do site** em `TURNSTILE_SECRET`. Ela não é `INTERNAL_JOB_TOKEN`, não é a Site Key pública e não é gerada com OpenSSL. Tokens de verificação são de uso único: captura e entrada na demo usam tokens novos e diferentes.

## Conferir na VPS sem revelar chaves

Copie `deploy/demo-erp/check-access.sh` para a VPS e execute:

```sh
sh check-access.sh
```

Se os containers tiverem outros nomes:

```sh
sh check-access.sh NOME_API_ERP_DEMO NOME_API_CRM_DEMO
```

O script é somente de leitura: compara fingerprints internos das chaves e imprime apenas se são iguais/diferentes/ausentes. Também mostra o modo/produto da API ERP e verifica HTTPS + `/api/demo/config`. Não lê nem imprime `.env`, não desabilita TLS e não cria sessões/contatos.

Se as chaves forem diferentes, confira a Secret Key do widget que já funciona no CRM, ajuste `TURNSTILE_SECRET` na API ERP e **recrie** o container. Um simples restart não aplica alterações nas variáveis da stack. No Portainer, altere a variável na stack e faça o redeploy.

## Respostas da API v1.9.1

| Resposta | Significado | Ação |
|---|---|---|
| `400`, `message: captcha_failed` | Cloudflare recusou o token | Nova verificação; consultar o código interno para token inválido/expirado/reutilizado |
| `503`, `demo_not_configured` | Chave ausente/inválida ou requisição Siteverify mal configurada | Conferir a Secret Key aplicada no container |
| `503`, `captcha_unavailable` | Falha de rede/timeout ou indisponibilidade do provedor | Verificar saída HTTPS/DNS do container e tentar novamente |
| `503`, `demo_busy` | Capacidade temporariamente cheia | Tentar novamente depois |

Logs da API:

```sh
docker logs --since 15m scalyns_api_erp_demo
```

Procure `Demo Turnstile verification failed`. O diagnóstico contém `appKey`, `requestId`, `reason`, `errorCodes` e `attempts`, sem tokens, chaves ou dados do visitante. Exemplos de códigos: `invalid-input-secret`, `invalid-input-response`, `timeout-or-duplicate`, `network-or-timeout`.

A verificação faz no máximo duas tentativas em falhas transitórias, reutilizando a **mesma chave de idempotência do Siteverify**. Tokens recusados não são repetidos automaticamente. O acesso continua bloqueado até a verificação positiva do Cloudflare.

## Site Astro

Projeto: `C:\Users\Matheus\Documents\dev\astro\scalyns`.

- `demo-form.ts` reconhece o erro real `{ "error": "bad_request", "message": "captcha_failed" }`.
- Mensagens próprias distinguem captcha recusado, serviço indisponível, configuração, validação e lotação, em PT/EN.
- Um token já entregue pelo widget não é reenviado à API. Retentativas recebem nova verificação e preservam a captura já concluída do mesmo contato.
- O corpo do CRM continua sem `locale`, compatível com sua API anterior; ERP envia `pt-BR` ou `en`.
- Publique o novo conteúdo de `dist/` após `npm run build`; o site continua estático.

## Certificado da demo ERP

Na investigação de 27/10/2026, o domínio respondeu com `CN=TRAEFIK DEFAULT CERT`, certificado autoassinado do Traefik. O DNS estava apontando para `server.scalyns.cloud` / `72.60.173.109`, e a configuração pública identificava ERP ativo por 60 minutos.

Regularize a emissão/aplicação do certificado desse host: confira nos logs do Traefik o resolver `mytlschallenge`, o desafio ACME e os routers de `erp-demo.scalyns.cloud`. Confirme depois com `curl -fsS https://erp-demo.scalyns.cloud/api/demo/config`, sem ignorar a verificação TLS. A correção exige acesso à configuração/logs da VPS.

Os avisos de GPU/fontes/`data:,` no iframe do Cloudflare não substituem o diagnóstico da resposta da API. O JSON `captcha_failed` localiza a falha na validação server-side, anterior à emissão do link temporário.

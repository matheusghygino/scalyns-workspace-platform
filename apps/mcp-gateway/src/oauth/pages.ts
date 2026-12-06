import { escapeHtml } from "../http.js";

export function connectPage(input: { actionPath?: string; requestId: string; clientName: string; tenantCode?: string; error?: string; title?: string }): string {
  const error = input.error ? `<p class="error">${escapeHtml(input.error)}</p>` : "";
  const clientName = escapeHtml(input.clientName);
  return `<!doctype html>
<html lang="pt-BR">
<head>
  <meta charset="utf-8">
  <meta name="viewport" content="width=device-width, initial-scale=1">
  <title>Conectar Scalyns ao ${clientName}</title>
  <style>
    :root { color-scheme: light; font-family: Inter, ui-sans-serif, system-ui, -apple-system, BlinkMacSystemFont, "Segoe UI", sans-serif; }
    body { margin: 0; min-height: 100vh; display: grid; place-items: center; background: #f6f7f9; color: #18202b; }
    main { width: min(460px, calc(100vw - 32px)); box-sizing: border-box; border: 1px solid #e3e6eb; border-radius: 18px; background: white; padding: 28px; box-shadow: 0 12px 40px rgba(20, 30, 45, .08); }
    .mark { width: 40px; height: 40px; border-radius: 12px; display: grid; place-items: center; background: #1668e3; color: white; font-weight: 800; margin-bottom: 18px; }
    h1 { margin: 0 0 8px; font-size: 24px; letter-spacing: -.02em; }
    p { line-height: 1.5; color: #667085; }
    label { display: block; margin: 22px 0 8px; font-size: 13px; font-weight: 700; }
    input { width: 100%; box-sizing: border-box; border: 1px solid #cfd6df; border-radius: 10px; padding: 12px 13px; font: inherit; }
    input:focus { outline: 3px solid #d7e7ff; border-color: #1668e3; }
    button { width: 100%; border: 0; border-radius: 10px; padding: 13px 16px; margin-top: 18px; background: #1668e3; color: white; font: inherit; font-weight: 700; cursor: pointer; }
    button:hover { background: #0d57c5; }
    .hint { margin-top: 16px; font-size: 13px; }
    .error { border-radius: 10px; background: #fff1f1; color: #a42424; padding: 10px 12px; font-size: 14px; }
  </style>
</head>
<body>
  <main>
    <div class="mark">S</div>
    <h1>${escapeHtml(input.title ?? "Conecte seu workspace")}</h1>
    <p>Informe o código da sua instalação Scalyns para que o ${clientName} possa acessar os dados autorizados do workspace.</p>
    ${error}
    <form method="post" action="${escapeHtml(input.actionPath ?? "/oauth/authorize")}">
      <input type="hidden" name="request" value="${escapeHtml(input.requestId)}">
      <label for="tenant">Código do workspace</label>
      <input id="tenant" name="tenant" autocomplete="organization" placeholder="ex.: jsm" value="${escapeHtml(input.tenantCode ?? "")}" required>
      <button type="submit">Continuar para autorizar</button>
    </form>
    <p class="hint">Você será direcionado para o login da sua instalação. Nenhuma senha é compartilhada com o ${clientName}.</p>
  </main>
</body>
</html>`;
}

export function errorPage(message: string): string {
  return `<!doctype html><html lang="pt-BR"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><title>Scalyns</title></head><body style="font-family:system-ui;padding:32px"><h1>Não foi possível conectar</h1><p>${escapeHtml(message)}</p></body></html>`;
}

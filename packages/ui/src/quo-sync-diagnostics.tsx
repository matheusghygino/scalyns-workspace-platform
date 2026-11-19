import type { QuoDiagnostic, QuoSyncWarning } from "@scalyns/api-contracts";
import { Alert } from "./primitives";

export function QuoSyncDiagnostics({ diagnostics = [], warnings = [], locale }: { diagnostics?: QuoDiagnostic[]; warnings?: QuoSyncWarning[]; locale: "en" | "pt-BR" }) {
  const text = (en: string, pt: string) => locale === "pt-BR" ? pt : en;
  if (!diagnostics.length && !warnings.length) return null;
  const warningLabels: Record<string, string> = {
    quo_messages_unsupported_participant: text("The v1 messages API cannot query this caller ID / short code. The conversation is retained.", "A API v1 de mensagens não permite consultar esse identificador / número curto. A conversa foi preservada."),
    quo_messages_group_limit: text("The conversation exceeds the v1 messages limit of 10 participants. Its participants were retained in full.", "A conversa excede o limite de 10 participantes da API v1 de mensagens. Os participantes foram preservados integralmente."),
    quo_calls_group_unsupported: text("The v1 calls API only queries one external participant at a time.", "A API v1 de ligações permite consultar somente um participante externo por vez."),
    quo_names_unavailable: text("Quo contacts could not be refreshed. Existing names are retained; the provider error is shown below.", "Os contatos Quo não puderam ser atualizados. Os nomes já importados foram mantidos; o erro do provedor aparece abaixo."),
    quo_contacts_cursor_reset: text("The contacts pagination marker was renewed automatically. Import resumed from the first page.", "O marcador de paginação dos contatos foi renovado automaticamente. A importação foi retomada pela primeira página."),
    quo_timeline_cursor_reset: text("A conversation/interaction pagination marker expired. Its fixed window was safely restarted.", "Um marcador de paginação de conversas/interações expirou. A consulta desse intervalo foi reiniciada com segurança."),
  };
  return <Alert tone="warning" className="my-3">
    <p className="font-semibold">{diagnostics.length ? text("Quo import incomplete — provider diagnostics", "Importação Quo incompleta — diagnóstico do provedor") : text("Quo import notices", "Avisos da importação Quo")}</p>
    {warnings.map((warning) => <p key={warning.code} className="mt-2 text-xs">{warning.count} × {warningLabels[warning.code] ?? warning.code}</p>)}
    {diagnostics.map((item, index) => <details key={`${item.correlationId}:${index}`} className="mt-3" open={index === 0}>
      <summary className="cursor-pointer break-words text-sm font-semibold">{item.method} {item.endpoint} · {item.upstreamStatus ? `HTTP ${item.upstreamStatus}` : item.code}{item.title ? ` · ${item.title}` : ""}</summary>
      <div className="mt-2 space-y-1 break-words text-xs">
        {item.providerMessage ? <p>{item.providerMessage}</p> : null}
        {item.fields?.map((field, fieldIndex) => <p key={fieldIndex}><code>{field.path}</code>: {field.message}</p>)}
        <p>{text("Code", "Código")}: <code>{item.code}{item.providerCode ? ` / ${item.providerCode}` : ""}</code></p>
        {item.trace ? <p>Quo trace: <code>{item.trace}</code></p> : null}
        <p>{text("Log reference", "Referência nos logs")}: <code>{item.correlationId}</code></p>
        <p>{item.retryable ? text("Temporary failure: automatic jobs retry with backoff.", "Falha temporária: jobs automáticos tentam novamente com intervalo progressivo.") : text("Review the provider error and use Retry after correcting it.", "Confira o erro do provedor e use Tentar novamente após corrigi-lo.")}</p>
      </div>
    </details>)}
  </Alert>;
}

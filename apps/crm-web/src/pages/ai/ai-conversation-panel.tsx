import { Alert, Button, Field, Input, Select } from "@scalyns/ui";
import { useEffect, useState } from "react";
import { crmText as text } from "../../use-crm-locale";
import { openCrmRecord } from "../../navigation-events";
import { aiError, aiRequest } from "./ai-client";
import { AiLeadPanel } from "./ai-lead-panel";

export function AiConversationPanel({ workspaceId, conversation, onLinked }: { workspaceId: string; conversation: { id: string; leadId?: string | null }; onLinked: () => Promise<void> }) {
  const [query, setQuery] = useState(""); const [options, setOptions] = useState<Array<{ id: string; title: string }>>([]); const [selected, setSelected] = useState(conversation.leadId ?? "");
  const [busy, setBusy] = useState(false); const [error, setError] = useState("");
  const [bindingRevision, setBindingRevision] = useState(0);
  useEffect(() => { setSelected(conversation.leadId ?? ""); setError(""); }, [conversation.id, conversation.leadId]);
  useEffect(() => {
    const controller = new AbortController(); setOptions([]);
    if (query.trim().length < 2) return () => controller.abort();
    const timer = window.setTimeout(() => { void aiRequest<{ leads: Array<{ id: string; title: string }> }>(workspaceId, `/leads?limit=20&page=1&search=${encodeURIComponent(query.trim())}`, { signal: controller.signal }).then((result) => { if (!controller.signal.aborted) setOptions(result.leads); }).catch((failure: unknown) => { if (!controller.signal.aborted) setError(aiError(failure)); }); }, 300);
    return () => { controller.abort(); window.clearTimeout(timer); };
  }, [workspaceId, query]);
  async function link() {
    if (busy || !selected) return; setBusy(true); setError("");
    try { await aiRequest(workspaceId, `/communications/conversations/${conversation.id}/lead`, { method: "PATCH", body: { leadId: selected, expectedLeadId: conversation.leadId ?? null } }); await onLinked(); setBindingRevision((current) => current + 1); }
    catch (failure) { setError(aiError(failure)); }
    finally { setBusy(false); }
  }
  return <div className="space-y-5">
    <p className="text-sm leading-6 text-text-muted">{text("Choose the existing CRM lead that owns this conversation. This explicit binding is required before AI analysis; phone matching alone cannot authorize a movement.", "Escolha o lead existente do CRM ao qual esta conversa pertence. Este vínculo explícito é obrigatório antes da análise de IA; a correspondência por telefone não autoriza uma movimentação.")}</p>
    {error ? <Alert tone="danger">{error}</Alert> : null}
    <form className="space-y-3 rounded-lg border border-surface-border p-4" onSubmit={(event) => { event.preventDefault(); void link(); }}>
      <Field label={text("Search accessible leads", "Buscar leads acessíveis")} description={text("Enter at least two characters. Only leads you can read are listed.", "Digite pelo menos dois caracteres. Somente leads que você pode ler são listados.")}><Input type="search" value={query} disabled={busy} onChange={(event) => setQuery(event.target.value)} /></Field>
      <Field label={text("Lead for this conversation", "Lead desta conversa")}><Select value={selected} required disabled={busy} onChange={(event) => setSelected(event.target.value)}><option value="">{text("Select a lead", "Selecione um lead")}</option>{conversation.leadId && !options.some((item) => item.id === conversation.leadId) ? <option value={conversation.leadId}>{text("Currently linked lead", "Lead vinculado atualmente")}</option> : null}{options.map((lead) => <option value={lead.id} key={lead.id}>{lead.title}</option>)}</Select></Field>
      <div className="flex flex-wrap gap-2"><Button type="submit" disabled={busy || !selected}>{text("Link and confirm conversation", "Vincular e confirmar conversa")}</Button>{conversation.leadId ? <Button disabled={busy} onClick={() => openCrmRecord("lead", conversation.leadId!, workspaceId)}>{text("Open linked lead", "Abrir lead vinculado")}</Button> : null}</div>
    </form>
    {conversation.leadId ? <fieldset disabled={busy} className="min-w-0"><AiLeadPanel key={`${conversation.leadId}:${bindingRevision}`} workspaceId={workspaceId} leadId={conversation.leadId} conversationId={conversation.id} /></fieldset> : <Alert tone="info">{text("Link an existing lead to configure the analysis for this conversation. This action creates no duplicate lead or contact.", "Vincule um lead existente para configurar a análise desta conversa. Esta ação não cria outro lead ou contato.")}</Alert>}
  </div>;
}

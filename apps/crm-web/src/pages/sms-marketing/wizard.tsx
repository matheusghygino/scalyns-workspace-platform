import { t } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { apiGet } from "../email-marketing/api";
import { ConfirmDialog, formatNumber } from "../email-marketing/shared";
import { smsApi } from "./api";
import { smsLibraryTemplates } from "./library";
import { SmsBubble } from "./templates";
import {
  emptySmsAudience,
  membershipId,
  membershipLabel,
  smsAudienceFromSegment,
  smsAudienceIsEmpty,
  smsSegment,
  smsSegmentsFor,
  type SmsAudience,
  type SmsChannel,
  type SmsEstimate,
  type SmsMembershipOption,
  type SmsPipelineOption,
  type SmsStageOption,
  type SmsTemplate,
} from "./types";

export interface SmsWizardLaunch {
  campaignId?: string;
  mode: "new" | "edit";
  presetKey?: string;
  presetTemplateId?: string;
}

type Step = 1 | 2 | 3;

export function SmsWizard(props: {
  campaignId?: string;
  channels: SmsChannel[];
  launch: SmsWizardLaunch;
  onClose: () => void;
  onCompleted: (campaignId: string) => void;
  onDirtySaved: () => void;
  permissions: { canManage: boolean; canSend: boolean };
  templates: SmsTemplate[];
  workspaceId: string;
}) {
  const locale: "en" | "pt" = typeof document !== "undefined" && document.documentElement.lang === "pt-BR" ? "pt" : "en";
  const [step, setStep] = useState<Step>(1);
  const [audience, setAudience] = useState<SmsAudience>(emptySmsAudience);
  const [estimate, setEstimate] = useState<SmsEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState("");
  const [previewAudience, setPreviewAudience] = useState(false);
  const [name, setName] = useState("");
  const [channelId, setChannelId] = useState(props.channels[0]?.id ?? "");
  const [body, setBody] = useState("");
  const [templateId, setTemplateId] = useState("");
  const [scheduleMode, setScheduleMode] = useState<"now" | "scheduled">("now");
  const [scheduledAt, setScheduledAt] = useState("");
  const [campaignId, setCampaignId] = useState(props.campaignId ?? "");
  const [loadingCampaign, setLoadingCampaign] = useState(Boolean(props.campaignId));
  const [savingState, setSavingState] = useState<"" | "saving" | "saved">("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [testOpen, setTestOpen] = useState(false);
  const [testPhone, setTestPhone] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tags, setTags] = useState<{ contact: string[]; lead: string[] }>({ contact: [], lead: [] });
  const [pipelines, setPipelines] = useState<SmsPipelineOption[]>([]);
  const [stages, setStages] = useState<SmsStageOption[]>([]);
  const [memberships, setMemberships] = useState<SmsMembershipOption[]>([]);
  const [contactOptions, setContactOptions] = useState<Array<{ id: string; name: string; phone: string }>>([]);
  const [leadOptions, setLeadOptions] = useState<Array<{ id: string; name: string; phone: string; pipelineId?: string }>>([]);
  const [contactSearch, setContactSearch] = useState("");
  const [leadSearch, setLeadSearch] = useState("");
  const [leadPipelineFilter, setLeadPipelineFilter] = useState("");
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const estimateTimer = useRef<number | null>(null);
  const library = useMemo(() => smsLibraryTemplates(), []);

  const stageOptions = stages.filter((stage) => !audience.pipelineId || stage.pipelineId === audience.pipelineId);
  const segments = smsSegmentsFor(body);
  const isValidSchedule = scheduleMode === "now" || (Boolean(scheduledAt) && new Date(scheduledAt).getTime() > Date.now());

  useEffect(() => { void loadReferenceData(); }, [props.workspaceId]);
  useEffect(() => { void loadContacts(""); void loadLeads(""); }, [props.workspaceId]);
  useEffect(() => {
    const timer = window.setTimeout(() => void loadContacts(contactSearch), 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [contactSearch]);
  useEffect(() => {
    const timer = window.setTimeout(() => void loadLeads(leadSearch), 350);
    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [leadSearch, leadPipelineFilter]);
  useEffect(() => { if (props.campaignId) void loadCampaign(props.campaignId); }, [props.campaignId]);
  useEffect(() => {
    if (props.launch.presetKey && !props.campaignId) applyPreset(props.launch.presetKey);
    if (props.launch.presetTemplateId && !props.campaignId) {
      const template = props.templates.find((item) => item.id === props.launch.presetTemplateId);
      if (template) applyTemplate(template);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.launch.presetKey, props.launch.presetTemplateId]);

  useEffect(() => {
    if (step !== 1 && step !== 3) return;
    if (estimateTimer.current) window.clearTimeout(estimateTimer.current);
    setEstimateError("");
    if (smsAudienceIsEmpty(audience)) { setEstimate(null); return; }
    setEstimating(true);
    estimateTimer.current = window.setTimeout(() => {
      void smsApi.estimate(props.workspaceId, smsSegment(audience))
        .then((result) => setEstimate(result))
        .catch((caught) => setEstimateError(caught instanceof Error ? caught.message : t("error.request_failed")))
        .finally(() => setEstimating(false));
    }, 450);
    return () => { if (estimateTimer.current) window.clearTimeout(estimateTimer.current); };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [audience, step]);

  async function loadReferenceData() {
    try {
      const [contactTags, leadTags, pipelineRows, membershipRows] = await Promise.all([
        apiGet<{ tags: Array<{ tag?: string }> }>("/contacts/tags", props.workspaceId).catch(() => ({ tags: [] })),
        apiGet<{ tags: Array<{ tag?: string }> }>("/leads/tags", props.workspaceId).catch(() => ({ tags: [] })),
        apiGet<{ pipelines: SmsPipelineOption[] }>("/pipelines", props.workspaceId).catch(() => ({ pipelines: [] })),
        apiGet<{ memberships: SmsMembershipOption[] }>("/memberships", props.workspaceId).catch(() => ({ memberships: [] })),
      ]);
      setTags({
        contact: (contactTags.tags ?? []).map((row) => row.tag ?? "").filter(Boolean),
        lead: (leadTags.tags ?? []).map((row) => row.tag ?? "").filter(Boolean),
      });
      setPipelines(pipelineRows.pipelines ?? []);
      setMemberships(membershipRows.memberships ?? []);
      const stagePayloads = await Promise.all((pipelineRows.pipelines ?? []).map(async (pipeline) => {
        const result = await apiGet<{ stages: Array<{ id: string; name: string }> }>(`/pipelines/${pipeline.id}/stages`, props.workspaceId).catch(() => ({ stages: [] }));
        return (result.stages ?? []).map((stage) => ({ ...stage, pipelineId: pipeline.id }));
      }));
      setStages(stagePayloads.flat());
    } catch { /* Reference data is advisory. */ }
  }

  async function loadContacts(query: string) {
    setLoadingContacts(true);
    try {
      const suffix = query.trim() ? `&search=${encodeURIComponent(query.trim())}` : "";
      const result = await apiGet<{ contacts: Array<{ contact?: { firstName?: string | null; fullName?: string | null; id: string; primaryPhone?: string | null } | null }> }>(`/contacts?type=person&page=1&limit=100${suffix}`, props.workspaceId);
      setContactOptions((result.contacts ?? [])
        .map((row) => row.contact)
        .filter((contact): contact is NonNullable<typeof contact> => Boolean(contact?.id && contact.primaryPhone))
        .map((contact) => ({ id: contact.id, name: contact.fullName || contact.firstName || String(contact.primaryPhone), phone: String(contact.primaryPhone) })));
    } catch {
      setContactOptions([]);
    } finally {
      setLoadingContacts(false);
    }
  }

  async function loadLeads(query: string) {
    setLoadingLeads(true);
    try {
      const suffix = query.trim() ? `&search=${encodeURIComponent(query.trim())}` : "";
      const pipelineSuffix = leadPipelineFilter ? `&pipelineId=${encodeURIComponent(leadPipelineFilter)}` : "";
      const result = await apiGet<{ leads: Array<{ id: string; pipelineId?: string | null; primaryContact?: { fullName?: string | null; phone?: string | null } | null; title?: string | null }> }>(`/leads?limit=200&page=1${suffix}${pipelineSuffix}`, props.workspaceId);
      setLeadOptions((result.leads ?? [])
        .filter((lead) => Boolean(lead.primaryContact?.phone))
        .map((lead) => ({ id: lead.id, name: lead.primaryContact?.fullName || lead.title || String(lead.primaryContact?.phone), phone: String(lead.primaryContact?.phone), pipelineId: lead.pipelineId ?? undefined })));
    } catch {
      setLeadOptions([]);
    } finally {
      setLoadingLeads(false);
    }
  }

  async function loadCampaign(id: string) {
    setLoadingCampaign(true);
    try {
      const detail = await smsApi.campaign(props.workspaceId, id);
      const campaign = detail.campaign;
      setName(campaign.name);
      setBody(campaign.body);
      setChannelId(campaign.channelId ?? props.channels[0]?.id ?? "");
      setTemplateId(campaign.templateId ?? "");
      setAudience(smsAudienceFromSegment(campaign.segmentConfig));
      if (campaign.status === "scheduled" && campaign.scheduledAt) {
        setScheduleMode("scheduled");
        setScheduledAt(toLocalInput(campaign.scheduledAt));
      }
      setCampaignId(campaign.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoadingCampaign(false);
    }
  }

  function applyPreset(key: string) {
    const preset = library.find((item) => item.key === key);
    if (!preset) return;
    setName((current) => current || (locale === "pt" ? preset.name[1] : preset.name[0]));
    setBody(locale === "pt" ? preset.body[1] : preset.body[0]);
    setTemplateId("");
  }

  function applyTemplate(template: SmsTemplate) {
    setName((current) => current || template.name);
    setBody(template.body);
    setTemplateId(template.id);
  }

  async function persist(status: "draft" | "scheduled") {
    if (!props.permissions.canManage) throw new Error(text("You do not have permission to edit campaigns.", "Você não tem permissão para editar campanhas."));
    if (!channelId) throw new Error(text("Select an SMS channel before continuing.", "Selecione um canal SMS antes de continuar."));
    if (!body.trim()) throw new Error(text("Write the SMS message before continuing.", "Escreva a mensagem SMS antes de continuar."));
    setSavingState("saving");
    setError("");
    try {
      const payload: Record<string, unknown> = {
        body: body.trim(),
        channelId,
        name: name.trim() || text("Untitled SMS campaign", "Campanha SMS sem título"),
        segmentConfig: smsSegment(audience),
        status,
        templateId: templateId || undefined,
        ...(status === "scheduled" && scheduledAt ? { scheduledAt: new Date(scheduledAt).toISOString() } : {}),
      };
      let nextId = campaignId;
      if (campaignId) {
        await smsApi.updateCampaign(props.workspaceId, campaignId, payload);
      } else {
        const created = await smsApi.createCampaign(props.workspaceId, payload);
        nextId = created.campaign.id;
        setCampaignId(nextId);
      }
      setSavingState("saved");
      props.onDirtySaved();
      return nextId;
    } catch (caught) {
      setSavingState("");
      throw caught;
    }
  }

  async function goNext() {
    setError("");
    setSuccess("");
    if (step === 1) {
      if (smsAudienceIsEmpty(audience)) { setError(text("Choose at least one audience source.", "Escolha pelo menos uma fonte de público.")); return; }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!name.trim()) { setError(text("Campaign name is required.", "O nome da campanha é obrigatório.")); return; }
      if (!body.trim()) { setError(text("Write the SMS message before continuing.", "Escreva a mensagem SMS antes de continuar.")); return; }
      if (!channelId) { setError(text("Select an SMS channel before continuing.", "Selecione um canal SMS antes de continuar.")); return; }
      try {
        await persist("draft");
        setSuccess(text("Draft saved.", "Rascunho salvo."));
        setStep(3);
      } catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    }
  }

  async function sendTest(event: FormEvent) {
    event.preventDefault();
    setTestBusy(true);
    try {
      const id = await persist("draft");
      await smsApi.sendTest(props.workspaceId, id, testPhone, name || undefined);
      setSuccess(text("Test SMS sent. Test sends are not part of the campaign statistics.", "SMS de teste enviado. Envios de teste não entram nas estatísticas da campanha."));
      setTestOpen(false);
      setTestPhone("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setTestBusy(false);
    }
  }

  async function sendNow() {
    setBusy(true);
    setError("");
    try {
      const id = await persist("draft");
      await smsApi.sendCampaign(props.workspaceId, id);
      setConfirmSend(false);
      props.onCompleted(id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function scheduleCampaign() {
    setBusy(true);
    setError("");
    try {
      const id = await persist("scheduled");
      props.onCompleted(id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setBusy(false);
    }
  }

  async function saveDraft() {
    try { await persist("draft"); setSuccess(text("Draft saved.", "Rascunho salvo.")); }
    catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
  }

  const validations: Array<{ label: string; ok: boolean; severity: "error" | "warning" }> = [
    { label: text("Campaign name", "Nome da campanha"), ok: Boolean(name.trim()), severity: "error" },
    { label: text("Message", "Mensagem"), ok: Boolean(body.trim()), severity: "error" },
    { label: text("SMS channel", "Canal SMS"), ok: Boolean(channelId), severity: "error" },
    { label: text("Audience selected", "Público selecionado"), ok: Boolean(estimate && estimate.total > 0), severity: "error" },
    ...(scheduleMode === "scheduled" ? [{ label: text("Schedule in the future", "Agendamento no futuro"), ok: isValidSchedule, severity: "error" as const }] : []),
    { label: text("Message within 1600 characters", "Mensagem dentro de 1600 caracteres"), ok: body.length <= 1600, severity: "error" },
  ];
  const hasErrors = validations.some((validation) => !validation.ok && validation.severity === "error");

  if (loadingCampaign) {
    return <div className="flex items-center justify-center py-24 text-sm text-text-muted">{t("common.loading")}</div>;
  }

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div className="min-w-0">
          <div className="flex flex-wrap items-center gap-2">
            <h2 className="truncate text-xl font-semibold tracking-tight text-text-primary">{name || text("New SMS campaign", "Nova campanha SMS")}</h2>
            <span className={`rounded-full border px-2.5 py-0.5 text-[11px] font-semibold ${scheduleMode === "scheduled" ? "border-sky-200 bg-info-soft text-info" : "border-surface-border bg-surface-canvas text-text-muted"}`}>{scheduleMode === "scheduled" ? text("Scheduled", "Agendada") : text("Draft", "Rascunho")}</span>
            {savingState ? <span className="text-xs text-text-subtle">{savingState === "saving" ? text("Saving...", "Salvando...") : text("All changes saved", "Alterações salvas")}</span> : null}
          </div>
          <p className="mt-1 text-sm text-text-muted">{text("Audience, message and review — with opt-out rules applied automatically.", "Público, mensagem e revisão — com regras de descadastro aplicadas automaticamente.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {campaignId ? <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary disabled:opacity-50" disabled={!props.permissions.canSend} type="button" onClick={() => setTestOpen(true)}>{text("Send test", "Enviar teste")}</button> : null}
          {campaignId && props.permissions.canManage ? <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary" type="button" onClick={() => void saveDraft()}>{text("Save draft", "Salvar rascunho")}</button> : null}
          <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-muted hover:text-text-primary" type="button" onClick={props.onClose}>{text("Exit", "Sair")}</button>
        </div>
      </div>

      <ol className="flex flex-wrap items-center gap-2">
        {[
          { index: 1 as Step, label: text("Audience", "Público") },
          { index: 2 as Step, label: text("Message", "Mensagem") },
          { index: 3 as Step, label: text("Review and send", "Revisão e envio") },
        ].map((item, index) => (
          <li className="flex items-center gap-2" key={item.index}>
            <span className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium ${step === item.index ? "border-transparent bg-action text-white" : step > item.index ? "border-emerald-200 bg-success-soft text-success" : "border-surface-border bg-surface-panel text-text-muted"}`}>
              <span className={`flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${step > item.index ? "bg-success text-white" : step === item.index ? "bg-white/20" : "bg-surface-panel-muted"}`}>{step > item.index ? "✓" : item.index}</span>
              {item.label}
            </span>
            {index < 2 ? <span className="hidden h-px w-6 bg-surface-border sm:block" aria-hidden="true" /> : null}
          </li>
        ))}
      </ol>

      {error ? <div className="rounded-xl border border-red-200 bg-danger-soft p-3 text-sm text-danger">{error}</div> : null}
      {success ? <div className="rounded-xl border border-emerald-200 bg-success-soft p-3 text-sm text-success">{success}</div> : null}

      {step === 1 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4">
            <WizardCard title={text("Sources", "Fontes")}>
              <div className="space-y-3">
                <label className="flex items-start gap-2 text-sm text-text-primary">
                  <input checked={audience.allContacts} className="mt-1" type="checkbox" onChange={(event) => setAudience({ ...audience, allContacts: event.target.checked })} />
                  <span><span className="font-medium">{text("All eligible contacts", "Todos os contatos elegíveis")}</span><span className="block text-xs text-text-muted">{text("Contacts with a phone who have not opted out.", "Contatos com telefone que não se descadastraram.")}</span></span>
                </label>
                <label className="flex items-start gap-2 text-sm text-text-primary">
                  <input checked={audience.allLeads} className="mt-1" type="checkbox" onChange={(event) => setAudience({ ...audience, allLeads: event.target.checked })} />
                  <span><span className="font-medium">{text("All leads with a phone", "Todos os leads com telefone")}</span><span className="block text-xs text-text-muted">{text("Uses the primary contact phone of each lead.", "Usa o telefone do contato principal de cada lead.")}</span></span>
                </label>
              </div>
            </WizardCard>

            <WizardCard title={text("Destination country", "País de destino")}>
              <label className="block max-w-sm text-sm font-medium text-text-primary">
                {text("Numbers without a country code will use", "Números sem código do país usarão")}
                <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={audience.country} onChange={(event) => setAudience({ ...audience, country: event.target.value === "BR" ? "BR" : "US" })}>
                  <option value="US">{text("United States (+1)", "Estados Unidos (+1)")}</option>
                  <option value="BR">{text("Brazil (+55)", "Brasil (+55)")}</option>
                </select>
              </label>
              <p className="mt-2 text-xs leading-5 text-text-muted">
                {text("Existing contact numbers are not changed. The selected country is applied only to this campaign and explicit + country codes are preserved.", "Os números dos contatos não são alterados. O país selecionado é aplicado somente a esta campanha e códigos + explícitos são preservados.")}
              </p>
            </WizardCard>

            <SmsEntityPicker
              emptyLabel={text("No contacts with phone found.", "Nenhum contato com telefone encontrado.")}
              loading={loadingContacts}
              onSearchChange={setContactSearch}
              onSelectionChange={(contactIds) => setAudience({ ...audience, contactIds })}
              options={contactOptions}
              search={contactSearch}
              searchLabel={text("Search contacts...", "Buscar contatos...")}
              selected={audience.contactIds}
              title={text("Select contacts", "Selecionar contatos")}
            />

            <SmsEntityPicker
              emptyLabel={text("No leads with phone found.", "Nenhum lead com telefone encontrado.")}
              header={(
                <label className="block text-xs font-medium text-text-primary">
                  {text("Filter by pipeline", "Filtrar por pipeline")}
                  <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={leadPipelineFilter} onChange={(event) => setLeadPipelineFilter(event.target.value)}>
                    <option value="">{text("All pipelines", "Todos os pipelines")}</option>
                    {pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
                  </select>
                </label>
              )}
              loading={loadingLeads}
              onSearchChange={setLeadSearch}
              onSelectionChange={(leadIds) => setAudience({ ...audience, leadIds })}
              options={leadOptions}
              renderMeta={(option) => pipelines.find((pipeline) => pipeline.id === option.pipelineId)?.name ?? ""}
              search={leadSearch}
              searchLabel={text("Search leads...", "Buscar leads...")}
              selected={audience.leadIds}
              title={text("Select leads", "Selecionar leads")}
            />

            <WizardCard title={text("Filters", "Filtros")}>
              <div className="space-y-3">
                <TagPicker label={text("Contact tags", "Tags de contatos")} onChange={(contactTags) => setAudience({ ...audience, contactTags })} options={tags.contact} selected={audience.contactTags} />
                <TagPicker label={text("Lead tags", "Tags de leads")} onChange={(leadTags) => setAudience({ ...audience, leadTags })} options={tags.lead} selected={audience.leadTags} />
                <div className="grid gap-3 md:grid-cols-3">
                  <label className="block text-xs font-medium text-text-primary">
                    {text("Pipeline", "Pipeline")}
                    <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={audience.pipelineId} onChange={(event) => setAudience({ ...audience, pipelineId: event.target.value, stageId: "" })}>
                      <option value="">{text("Any pipeline", "Qualquer pipeline")}</option>
                      {pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-text-primary">
                    {text("Stage", "Etapa")}
                    <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" disabled={!audience.pipelineId} value={audience.stageId} onChange={(event) => setAudience({ ...audience, stageId: event.target.value })}>
                      <option value="">{text("Any stage", "Qualquer etapa")}</option>
                      {stageOptions.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
                    </select>
                  </label>
                  <label className="block text-xs font-medium text-text-primary">
                    {text("Owner", "Responsável")}
                    <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={audience.ownerMembershipId} onChange={(event) => setAudience({ ...audience, ownerMembershipId: event.target.value })}>
                      <option value="">{text("Any owner", "Qualquer responsável")}</option>
                      {memberships.map((item) => <option key={membershipId(item)} value={membershipId(item)}>{membershipLabel(item)}</option>)}
                    </select>
                  </label>
                </div>
              </div>
            </WizardCard>

            <WizardCard title={text("Manual recipients", "Destinatários manuais")}>
              <textarea className="h-28 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 font-mono text-xs text-text-primary" placeholder={"+1 555 123 4567, Name\n+1 555 765 4321"} value={audience.manualRecipients} onChange={(event) => setAudience({ ...audience, manualRecipients: event.target.value })} />
              <p className="mt-1 text-[11px] text-text-subtle">{text("One per line, optionally with a name. Duplicates and opted-out numbers are removed automatically.", "Um por linha, opcionalmente com nome. Duplicados e números descadastrados são removidos automaticamente.")}</p>
            </WizardCard>
          </div>
          <aside>
            <div className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
              <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">{text("Selected audience", "Público selecionado")}</div>
              {estimating ? <div className="mt-3 text-sm text-text-muted">{text("Calculating...", "Calculando...")}</div> : null}
              {estimateError ? <div className="mt-3 text-sm text-danger">{estimateError}</div> : null}
              {estimate ? (
                <>
                  <div className="mt-3 space-y-1.5 text-sm">
                    <div className="flex justify-between"><span className="text-text-muted">{text("Contacts found", "Contatos encontrados")}</span><span className="font-semibold text-text-primary">{formatNumber(estimate.total)}</span></div>
                    <div className="flex justify-between"><span className="text-text-muted">{text("Eligible", "Elegíveis")}</span><span className="font-semibold text-success">{formatNumber(estimate.deliverable)}</span></div>
                    <div className="flex justify-between"><span className="text-text-muted">{text("Excluded", "Excluídos")}</span><span className="font-semibold text-warning">{formatNumber(estimate.optedOut)}</span></div>
                  </div>
                  <p className="mt-2 text-[11px] leading-5 text-text-subtle">{text("Exclusions include opt-outs and suppression rules. The final list is consolidated when the campaign is sent.", "As exclusões incluem descadastros e regras de supressão. A lista final é consolidada no momento do envio.")}</p>
                  <button className="mt-3 text-xs font-semibold text-brand hover:underline" type="button" onClick={() => setPreviewAudience(true)}>{text("Preview recipients", "Ver destinatários")}</button>
                </>
              ) : null}
              {!estimate && !estimating && smsAudienceIsEmpty(audience) ? <p className="mt-3 text-xs text-text-muted">{text("Choose who will receive the campaign.", "Escolha quem vai receber a campanha.")}</p> : null}
            </div>
          </aside>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            <WizardCard title={text("Message", "Mensagem")}>
              <div className="space-y-3">
                <label className="block text-xs font-medium text-text-primary">
                  {text("Campaign name", "Nome da campanha")} *
                  <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={name} onChange={(event) => setName(event.target.value)} />
                </label>
                <label className="block text-xs font-medium text-text-primary">
                  {text("SMS channel", "Canal SMS")} *
                  <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={channelId} onChange={(event) => setChannelId(event.target.value)}>
                    <option value="">{text("Select a channel", "Selecione um canal")}</option>
                    {props.channels.map((channel) => <option key={channel.id} value={channel.id}>{channel.label}{channel.address ? ` (${channel.address})` : ""}</option>)}
                  </select>
                </label>
                <label className="block text-xs font-medium text-text-primary">
                  {text("Message", "Mensagem")} *
                  <textarea className="mt-1 h-36 w-full rounded-lg border border-surface-border bg-surface-panel p-3 text-sm" maxLength={1600} value={body} onChange={(event) => setBody(event.target.value)} />
                </label>
                <div className="flex flex-wrap items-center justify-between gap-2 text-xs text-text-muted">
                  <span>{formatNumber(body.length)} {text("characters", "caracteres")} · {segments} {text("segment(s)", "segmento(s)")}</span>
                  <div className="flex flex-wrap gap-1.5">
                    {["{{contact.firstName}}", "{{contact.fullName}}", "{{contact.phone}}"].map((token) => (
                      <button className="rounded-full border border-surface-border bg-surface-canvas px-2 py-0.5 font-mono text-[10px]" key={token} type="button" onClick={() => setBody(`${body}${token}`)}>{token}</button>
                    ))}
                  </div>
                </div>
              </div>
            </WizardCard>

            <WizardCard title={text("Start from a template", "Comece com um template")}>
              <div className="grid gap-2 sm:grid-cols-2">
                {props.templates.map((template) => (
                  <button className="rounded-xl border border-surface-border bg-surface-canvas p-3 text-left transition hover:border-surface-border-strong" key={template.id} type="button" onClick={() => applyTemplate(template)}>
                    <div className="truncate text-sm font-medium text-text-primary">{template.name}</div>
                    <div className="mt-0.5 line-clamp-2 text-xs text-text-muted">{template.body}</div>
                  </button>
                ))}
                {library.map((preset) => (
                  <button className="rounded-xl border border-surface-border bg-surface-canvas p-3 text-left transition hover:border-surface-border-strong" key={preset.key} type="button" onClick={() => applyPreset(preset.key)}>
                    <div className="flex items-center gap-1.5"><span className="truncate text-sm font-medium text-text-primary">{locale === "pt" ? preset.name[1] : preset.name[0]}</span><span className="rounded-full border border-surface-border px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-text-subtle">{text("Library", "Biblioteca")}</span></div>
                    <div className="mt-0.5 line-clamp-2 text-xs text-text-muted">{locale === "pt" ? preset.body[1] : preset.body[0]}</div>
                  </button>
                ))}
              </div>
            </WizardCard>

            <WizardCard title={text("Sending", "Envio")}>
              <div className="space-y-3">
                <label className="flex items-start gap-2 text-sm text-text-primary">
                  <input checked={scheduleMode === "now"} className="mt-1" name="smsScheduleMode" type="radio" onChange={() => setScheduleMode("now")} />
                  <span><span className="font-medium">{text("Send now", "Enviar agora")}</span><span className="block text-xs text-text-muted">{text("The queue starts immediately after confirmation.", "A fila começa imediatamente após a confirmação.")}</span></span>
                </label>
                <label className="flex items-start gap-2 text-sm text-text-primary">
                  <input checked={scheduleMode === "scheduled"} className="mt-1" name="smsScheduleMode" type="radio" onChange={() => setScheduleMode("scheduled")} />
                  <span><span className="font-medium">{text("Schedule", "Agendar")}</span><span className="block text-xs text-text-muted">{text("The worker dispatches the campaign when the time comes.", "O worker dispara a campanha quando chegar a hora.")}</span></span>
                </label>
                {scheduleMode === "scheduled" ? <input className="w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" min={new Date().toISOString().slice(0, 16)} type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} /> : null}
              </div>
            </WizardCard>
          </div>
          <aside>
            <SmsBubble body={body || text("Your message preview appears here.", "A prévia da mensagem aparece aqui.")} />
          </aside>
        </div>
      ) : null}

      {step === 3 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            <WizardCard title={text("Review", "Revisão")}>
              <dl className="grid gap-3 text-sm md:grid-cols-2">
                <ReviewItem label={text("Audience", "Público")} value={estimate ? `${formatNumber(estimate.total)} ${text("found", "encontrados")} · ${formatNumber(estimate.deliverable)} ${text("eligible", "elegíveis")}` : "—"} />
                <ReviewItem label={text("Channel", "Canal")} value={props.channels.find((channel) => channel.id === channelId)?.label ?? "—"} />
                <ReviewItem label={text("Name", "Nome")} value={name || "—"} />
                <ReviewItem label={text("Sending", "Envio")} value={scheduleMode === "scheduled" ? `${text("Scheduled", "Agendado")}: ${scheduledAt || "—"}` : text("Immediate", "Imediato")} />
                <ReviewItem label={text("Segments", "Segmentos")} value={`${segments} · ${formatNumber(body.length)} ${text("characters", "caracteres")}`} />
                <ReviewItem label={text("Template", "Template")} value={props.templates.find((template) => template.id === templateId)?.name ?? text("Custom message", "Mensagem personalizada")} />
              </dl>
            </WizardCard>
            <SmsBubble body={body || "—"} />
          </div>
          <aside>
            <div className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
              <div className="text-xs font-semibold uppercase tracking-wide text-text-muted">{text("Validations", "Validações")}</div>
              <ul className="mt-3 space-y-2">
                {validations.map((validation) => (
                  <li className="flex items-start gap-2 text-xs" key={validation.label}>
                    <span className={`mt-0.5 flex size-4 shrink-0 items-center justify-center rounded-full text-[10px] font-bold text-white ${validation.ok ? "bg-success" : validation.severity === "error" ? "bg-danger" : "bg-warning"}`}>{validation.ok ? "✓" : "!"}</span>
                    <span className={validation.ok ? "text-text-muted" : validation.severity === "error" ? "font-medium text-danger" : "font-medium text-warning"}>{validation.label}</span>
                  </li>
                ))}
              </ul>
              <div className="mt-4 space-y-2">
                {scheduleMode === "scheduled" ? (
                  <button className="w-full rounded-lg bg-action px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={hasErrors || busy || !props.permissions.canSend} type="button" onClick={() => void scheduleCampaign()}>{busy ? text("Scheduling...", "Agendando...") : text("Schedule campaign", "Agendar campanha")}</button>
                ) : (
                  <button className="w-full rounded-lg bg-action px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={hasErrors || !props.permissions.canSend} type="button" onClick={() => setConfirmSend(true)}>{text("Send campaign", "Enviar campanha")}</button>
                )}
                <button className="w-full rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary" disabled={!props.permissions.canManage} type="button" onClick={() => void saveDraft()}>{text("Save as draft", "Salvar como rascunho")}</button>
              </div>
            </div>
          </aside>
        </div>
      ) : null}

      {step < 3 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-border pt-4">
          <button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary disabled:opacity-40" disabled={step === 1} type="button" onClick={() => setStep((current) => (current - 1) as Step)}>{text("Back", "Voltar")}</button>
          <button className="rounded-lg bg-action px-5 py-2.5 text-sm font-semibold text-white" type="button" onClick={() => void goNext()}>{step === 1 ? text("Continue", "Continuar") : text("Review", "Revisar")}</button>
        </div>
      ) : null}

      <Overlay footer={null} onClose={() => setPreviewAudience(false)} open={previewAudience} size="md" title={text("Eligible recipients", "Destinatários elegíveis")}>
        <div className="max-h-[50vh] overflow-auto">
          {estimate?.preview.length ? (
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-text-muted"><tr><th className="py-2">{text("Name", "Nome")}</th><th className="py-2">{text("Phone", "Telefone")}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {estimate.preview.map((row) => <tr key={row.phone}><td className="py-2 text-text-primary">{row.name || "—"}</td><td className="py-2 text-text-muted">{row.phone}</td></tr>)}
              </tbody>
            </table>
          ) : <p className="text-sm text-text-muted">{text("No eligible recipients to preview.", "Nenhum destinatário elegível para visualizar.")}</p>}
        </div>
        <p className="mt-3 text-[11px] text-text-subtle">{text("Preview limited to the first 25 eligible recipients.", "Prévia limitada aos 25 primeiros destinatários elegíveis.")}</p>
      </Overlay>

      <Overlay footer={null} onClose={() => setTestOpen(false)} open={testOpen} size="sm" title={text("Send test SMS", "Enviar SMS de teste")}>
        <form className="space-y-3" onSubmit={(event) => void sendTest(event)}>
          <p className="text-sm text-text-muted">{text("The test uses the saved campaign message and channel. It does not count as a campaign send.", "O teste usa a mensagem e o canal salvos da campanha. Ele não conta como envio da campanha.")}</p>
          <input className="w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder="+1 555 123 4567" required type="tel" value={testPhone} onChange={(event) => setTestPhone(event.target.value)} />
          <button className="w-full rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={testBusy} type="submit">{testBusy ? text("Sending...", "Enviando...") : text("Send test", "Enviar teste")}</button>
        </form>
      </Overlay>

      <ConfirmDialog
        busy={busy}
        confirmLabel={text("Send now", "Enviar agora")}
        description={(
          <div className="space-y-2">
            <p>{text("Send", "Enviar")} <strong>{name}</strong> {text("to", "para")} <strong>{formatNumber(estimate?.deliverable)}</strong> {text("eligible recipients?", "destinatários elegíveis?")}</p>
            <p>{text("Sending cannot be undone. Opted-out numbers are excluded automatically.", "O envio não pode ser desfeito. Números descadastrados são excluídos automaticamente.")}</p>
          </div>
        )}
        onClose={() => setConfirmSend(false)}
        onConfirm={() => void sendNow()}
        open={confirmSend}
        title={text("Confirm SMS campaign send", "Confirmar envio da campanha SMS")}
      />
    </div>
  );
}

function SmsEntityPicker(props: {
  emptyLabel: string;
  header?: React.ReactNode;
  loading: boolean;
  onSearchChange: (value: string) => void;
  onSelectionChange: (ids: string[]) => void;
  options: Array<{ id: string; name: string; phone: string; pipelineId?: string }>;
  renderMeta?: (option: { id: string; name: string; phone: string; pipelineId?: string }) => string;
  search: string;
  searchLabel: string;
  selected: string[];
  title: string;
}) {
  const selectedSet = new Set(props.selected);
  const labelFor = (id: string) => props.options.find((option) => option.id === id)?.name ?? id.slice(0, 8);
  function toggle(id: string) {
    props.onSelectionChange(selectedSet.has(id) ? props.selected.filter((item) => item !== id) : [...props.selected, id]);
  }
  return (
    <WizardCard title={`${props.title} (${props.selected.length})`}>
      {props.header ? <div className="mb-2">{props.header}</div> : null}
      <input
        className="h-9 w-full rounded-lg border border-surface-border bg-surface-panel px-3 text-sm text-text-primary outline-none focus:border-brand"
        placeholder={props.searchLabel}
        type="search"
        value={props.search}
        onChange={(event) => props.onSearchChange(event.target.value)}
      />
      {props.selected.length > 0 ? (
        <div className="mt-2 flex flex-wrap gap-1.5">
          {props.selected.map((id) => (
            <button className="rounded-full border border-brand bg-brand-soft px-2.5 py-1 text-[11px] font-medium text-brand" key={id} type="button" onClick={() => toggle(id)}>
              {labelFor(id)} ×
            </button>
          ))}
        </div>
      ) : null}
      <div className="mt-2 max-h-56 overflow-auto rounded-lg border border-surface-border">
        {props.loading ? (
          <p className="px-3 py-4 text-center text-xs text-text-muted">{text("Loading...", "Carregando...")}</p>
        ) : props.options.length === 0 ? (
          <p className="px-3 py-4 text-center text-xs text-text-muted">{props.emptyLabel}</p>
        ) : (
          <ul className="divide-y divide-surface-border">
            {props.options.map((option) => (
              <li key={option.id}>
                <label className="flex cursor-pointer items-center gap-2 px-3 py-2 text-sm transition hover:bg-surface-panel-muted">
                  <input checked={selectedSet.has(option.id)} type="checkbox" onChange={() => toggle(option.id)} />
                  <span className="min-w-0 flex-1">
                    <span className="block truncate font-medium text-text-primary">{option.name}</span>
                    <span className="block truncate text-xs text-text-muted">{option.phone}{props.renderMeta ? (() => { const meta = props.renderMeta!(option); return meta ? ` · ${meta}` : ""; })() : ""}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mt-1 text-[11px] text-text-subtle">{text("Search is server-side. Only entities with a phone are listed.", "A busca é no servidor. Apenas entidades com telefone são listadas.")}</p>
    </WizardCard>
  );
}

function WizardCard(props: { children: React.ReactNode; title: string }) {
  return (
    <section className="rounded-2xl border border-surface-border bg-surface-panel p-4 shadow-sm">
      <h3 className="text-sm font-semibold text-text-primary">{props.title}</h3>
      <div className="mt-3">{props.children}</div>
    </section>
  );
}

function ReviewItem(props: { label: string; value: string }) {
  return (
    <div>
      <dt className="text-xs font-medium text-text-muted">{props.label}</dt>
      <dd className="mt-0.5 text-sm text-text-primary">{props.value}</dd>
    </div>
  );
}

function TagPicker(props: { label: string; onChange: (value: string[]) => void; options: string[]; selected: string[] }) {
  if (!props.options.length) return null;
  return (
    <div>
      <div className="text-xs font-medium text-text-primary">{props.label}</div>
      <div className="mt-1.5 flex flex-wrap gap-1.5">
        {props.options.map((tag) => {
          const active = props.selected.includes(tag);
          return (
            <button className={`rounded-full border px-2.5 py-1 text-xs transition ${active ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`} key={tag} type="button" onClick={() => props.onChange(active ? props.selected.filter((item) => item !== tag) : [...props.selected, tag])}>{tag}</button>
          );
        })}
      </div>
    </div>
  );
}

function toLocalInput(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60 * 1000).toISOString().slice(0, 16);
}

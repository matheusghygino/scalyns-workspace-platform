import { t } from "@scalyns/sdk";
import { Overlay } from "@scalyns/ui";
import { FormEvent, useEffect, useMemo, useRef, useState } from "react";

import { crmText as text } from "../../use-crm-locale";
import { apiGet, emailApi, uploadEmailAsset } from "./api";
import { defaultDesign, designFromTemplate, designPlainText, extractLinks, htmlHasUnsubscribe, renderEmailHtml, type EmailDesign } from "./blocks";
import { EmailBuilder, type BuilderContent } from "./builder";
import { libraryTemplates } from "./library";
import { CampaignStatusBadge, ConfirmDialog, EmailPreview, formatNumber, TemplateThumb } from "./shared";
import {
  audienceFromSegment,
  audienceIsEmpty,
  audienceToSegment,
  emptyAudience,
  membershipId,
  membershipLabel,
  type AudienceState,
  type CampaignEstimate,
  type EmailAccount,
  type EmailTemplate,
  type MarketingSettings,
  type MembershipOption,
  type PipelineOption,
  type StageOption,
} from "./types";

export interface WizardLaunch {
  mode: "new" | "edit";
  campaignId?: string;
  presetKey?: string;
  presetTemplateId?: string;
}

type WizardStep = 1 | 2 | 3 | 4;

interface ContentChoice {
  design: EmailDesign | null;
  editorType: "code" | "text" | "visual";
  htmlBody: string;
  sourceLabel: string;
  textBody: string;
}

const emptyContent: ContentChoice = { design: null, editorType: "visual", htmlBody: "", sourceLabel: "", textBody: "" };

export function EmailWizard(props: {
  accounts: EmailAccount[];
  campaignId?: string;
  launch: WizardLaunch;
  onClose: () => void;
  onCompleted: (campaignId: string) => void;
  onDirtySaved: () => void;
  permissions: { canManage: boolean; canSend: boolean };
  templates: EmailTemplate[];
  workspaceId: string;
}) {
  const locale: "en" | "pt" = (typeof document !== "undefined" && document.documentElement.lang === "pt-BR") ? "pt" : "en";
  const [step, setStep] = useState<WizardStep>(1);
  const [audience, setAudience] = useState<AudienceState>(emptyAudience);
  const [estimate, setEstimate] = useState<CampaignEstimate | null>(null);
  const [estimating, setEstimating] = useState(false);
  const [estimateError, setEstimateError] = useState("");
  const [previewAudience, setPreviewAudience] = useState(false);
  const [name, setName] = useState("");
  const [subject, setSubject] = useState("");
  const [previewText, setPreviewText] = useState("");
  const [accountId, setAccountId] = useState(props.accounts[0]?.id ?? "");
  const [scheduleMode, setScheduleMode] = useState<"now" | "scheduled">("now");
  const [scheduledAt, setScheduledAt] = useState("");
  const [content, setContent] = useState<ContentChoice>(emptyContent);
  const [templateId, setTemplateId] = useState<string>("");
  const [ownsTemplate, setOwnsTemplate] = useState(false);
  const [campaignId, setCampaignId] = useState<string>(props.campaignId ?? "");
  const [loadingCampaign, setLoadingCampaign] = useState(Boolean(props.campaignId));
  const [savingState, setSavingState] = useState<"" | "saving" | "saved">("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [settings, setSettings] = useState<MarketingSettings | null>(null);
  const [testOpen, setTestOpen] = useState(false);
  const [testEmail, setTestEmail] = useState("");
  const [testBusy, setTestBusy] = useState(false);
  const [confirmSend, setConfirmSend] = useState(false);
  const [sendBusy, setSendBusy] = useState(false);
  const [scheduleBusy, setScheduleBusy] = useState(false);
  const [tags, setTags] = useState<{ contact: string[]; lead: string[] }>({ contact: [], lead: [] });
  const [pipelines, setPipelines] = useState<PipelineOption[]>([]);
  const [stages, setStages] = useState<StageOption[]>([]);
  const [memberships, setMemberships] = useState<MembershipOption[]>([]);
  const [contactOptions, setContactOptions] = useState<Array<{ email: string; id: string; name: string }>>([]);
  const [leadOptions, setLeadOptions] = useState<Array<{ email: string; id: string; name: string; pipelineId?: string }>>([]);
  const [contactSearch, setContactSearch] = useState("");
  const [leadSearch, setLeadSearch] = useState("");
  const [leadPipelineFilter, setLeadPipelineFilter] = useState("");
  const [loadingContacts, setLoadingContacts] = useState(false);
  const [loadingLeads, setLoadingLeads] = useState(false);
  const estimateTimer = useRef<number | null>(null);

  const isEdit = Boolean(props.campaignId);
  const library = useMemo(() => libraryTemplates(locale), [locale]);
  const stageOptions = stages.filter((stage) => !audience.pipelineId || stage.pipelineId === audience.pipelineId);
  const marketingTemplates = props.templates;

  useEffect(() => { void loadReferenceData(); }, [props.workspaceId]);
  useEffect(() => { void loadSettings(); }, [props.workspaceId]);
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
    if (!props.launch.presetKey || isEdit) return;
    const preset = library.find((item) => item.key === props.launch.presetKey);
    if (preset) applyPreset(preset.key);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.launch.presetKey]);

  useEffect(() => {
    if (!props.launch.presetTemplateId || isEdit) return;
    const template = props.templates.find((item) => item.id === props.launch.presetTemplateId);
    if (template) applyTemplate(template);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.launch.presetTemplateId]);

  useEffect(() => {
    if (step !== 1 && step !== 4) return;
    if (estimateTimer.current) window.clearTimeout(estimateTimer.current);
    setEstimateError("");
    if (audienceIsEmpty(audience)) { setEstimate(null); return; }
    setEstimating(true);
    estimateTimer.current = window.setTimeout(() => {
      void emailApi.estimate(props.workspaceId, audienceToSegment(audience))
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
        apiGet<{ pipelines: PipelineOption[] }>("/pipelines", props.workspaceId).catch(() => ({ pipelines: [] })),
        apiGet<{ memberships: MembershipOption[] }>("/memberships", props.workspaceId).catch(() => ({ memberships: [] })),
      ]);
      setTags({
        contact: (contactTags.tags ?? []).map((row) => row.tag ?? "").filter(Boolean),
        lead: (leadTags.tags ?? []).map((row) => row.tag ?? "").filter(Boolean),
      });
      setPipelines(pipelineRows.pipelines ?? []);
      setMemberships(membershipRows.memberships ?? []);
      const stagePayloads = await Promise.all((pipelineRows.pipelines ?? []).map(async (pipeline) => {
        const result = await apiGet<{ stages: Array<{ id: string; name: string; type?: string }> }>(`/pipelines/${pipeline.id}/stages`, props.workspaceId).catch(() => ({ stages: [] }));
        return (result.stages ?? []).map((stage) => ({ ...stage, pipelineId: pipeline.id }));
      }));
      setStages(stagePayloads.flat());
    } catch { /* Reference data is advisory. */ }
  }

  async function loadSettings() {
    try { setSettings(await emailApi.marketingSettings(props.workspaceId)); } catch { /* Optional */ }
  }

  async function loadContacts(query: string) {
    setLoadingContacts(true);
    try {
      const suffix = query.trim() ? `&search=${encodeURIComponent(query.trim())}` : "";
      const result = await apiGet<{ contacts: Array<{ contact?: { firstName?: string | null; fullName?: string | null; id: string; primaryEmail?: string | null } | null }> }>(`/contacts?type=person&page=1&limit=100${suffix}`, props.workspaceId);
      setContactOptions((result.contacts ?? [])
        .map((row) => row.contact)
        .filter((contact): contact is NonNullable<typeof contact> => Boolean(contact?.id && contact.primaryEmail))
        .map((contact) => ({ email: String(contact.primaryEmail), id: contact.id, name: contact.fullName || contact.firstName || String(contact.primaryEmail) })));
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
      const result = await apiGet<{ leads: Array<{ id: string; pipelineId?: string | null; primaryContact?: { email?: string | null; fullName?: string | null } | null; title?: string | null }> }>(`/leads?limit=200&page=1${suffix}${pipelineSuffix}`, props.workspaceId);
      setLeadOptions((result.leads ?? [])
        .filter((lead) => Boolean(lead.primaryContact?.email))
        .map((lead) => ({ email: String(lead.primaryContact?.email), id: lead.id, name: lead.primaryContact?.fullName || lead.title || String(lead.primaryContact?.email), pipelineId: lead.pipelineId ?? undefined })));
    } catch {
      setLeadOptions([]);
    } finally {
      setLoadingLeads(false);
    }
  }

  async function loadCampaign(id: string) {
    setLoadingCampaign(true);
    try {
      const detail = await emailApi.campaign(props.workspaceId, id);
      const campaign = detail.campaign;
      setName(campaign.name);
      setSubject(campaign.subject);
      setAccountId(campaign.emailAccountId ?? "");
      setAudience(audienceFromSegment(campaign.segmentConfig));
      if (campaign.status === "scheduled" && campaign.scheduledAt) {
        setScheduleMode("scheduled");
        setScheduledAt(toLocalInput(campaign.scheduledAt));
      }
      setTemplateId(campaign.templateId ?? "");
      const template = props.templates.find((item) => item.id === campaign.templateId);
      if (template) applyTemplate(template);
      setCampaignId(campaign.id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setLoadingCampaign(false);
    }
  }

  function applyTemplate(template: EmailTemplate) {
    const design = designFromTemplate(template.designJson);
    setTemplateId("");
    setOwnsTemplate(false);
    setSubject((current) => current || template.subject || "");
    setPreviewText(template.previewText ?? "");
    setContent({
      design,
      editorType: design ? "visual" : template.editorType === "text" ? "text" : "code",
      htmlBody: template.htmlBody ?? "",
      sourceLabel: template.name,
      textBody: template.textBody ?? "",
    });
    setStep(2);
  }

  function applyPreset(key: string) {
    const preset = library.find((item) => item.key === key);
    if (!preset) return;
    const design = preset.design;
    setTemplateId("");
    setOwnsTemplate(false);
    setContent({ design, editorType: "visual", htmlBody: renderEmailHtml(design, { unsubscribeLabel: locale === "pt" ? "Cancelar inscrição" : "Unsubscribe" }), sourceLabel: locale === "pt" ? preset.name[1] : preset.name[0], textBody: designPlainText(design) });
    setName((current) => current || (locale === "pt" ? preset.name[1] : preset.name[0]));
    setSubject((current) => current || (locale === "pt" ? preset.name[1] : preset.name[0]));
    setStep(2);
  }

  function applyBlankTemplate() {
    const design = defaultDesign();
    setTemplateId("");
    setOwnsTemplate(false);
    setContent({ design, editorType: "visual", htmlBody: renderEmailHtml(design, { unsubscribeLabel: locale === "pt" ? "Cancelar inscrição" : "Unsubscribe" }), sourceLabel: text("Blank template", "Modelo em branco"), textBody: designPlainText(design) });
    setStep(2);
  }

  function builderChange(next: BuilderContent) {
    setContent({ design: next.designJson, editorType: next.editorType, htmlBody: next.htmlBody, sourceLabel: content.sourceLabel, textBody: next.textBody });
  }

  function templatePayload() {
    return {
      designJson: content.design ?? undefined,
      editorType: content.editorType,
      htmlBody: content.htmlBody || undefined,
      name: `${name || text("Campaign", "Campanha")} — ${text("content", "conteúdo")}`,
      previewText: previewText || undefined,
      status: "active",
      subject: subject || name || text("Untitled campaign", "Campanha sem título"),
      textBody: content.textBody || undefined,
      variables: ["contact.firstName", "contact.fullName", "contact.email", "unsubscribeUrl"],
    };
  }

  async function persist(options: { status?: "draft" | "scheduled"; silent?: boolean } = {}) {
    if (!props.permissions.canManage) throw new Error(text("You do not have permission to edit campaigns.", "Você não tem permissão para editar campanhas."));
    if (!accountId) throw new Error(text("Select a sender before continuing.", "Selecione um remetente antes de continuar."));
    if (!content.htmlBody && !content.textBody) throw new Error(text("Add content to the email before continuing.", "Adicione conteúdo ao e-mail antes de continuar."));
    setSavingState("saving");
    setError("");
    try {
      let nextTemplateId = templateId;
      let nextCampaignId = campaignId;
      const payload = templatePayload();
      if (ownsTemplate && templateId) {
        await emailApi.updateTemplate(props.workspaceId, templateId, payload);
      } else {
        const created = await emailApi.createTemplate(props.workspaceId, payload);
        nextTemplateId = created.template.id;
        setTemplateId(nextTemplateId);
        setOwnsTemplate(true);
      }
      const segmentConfig = audienceToSegment(audience);
      const scheduledIso = options.status === "scheduled" ? (scheduledAt ? new Date(scheduledAt).toISOString() : "") : undefined;
      const campaignBody: Record<string, unknown> = {
        emailAccountId: accountId,
        name: name || text("Untitled campaign", "Campanha sem título"),
        segmentConfig,
        status: options.status ?? "draft",
        subject: subject || name || text("Untitled campaign", "Campanha sem título"),
        templateId: nextTemplateId,
        ...(scheduledIso ? { scheduledAt: scheduledIso } : {}),
      };
      if (campaignId) {
        await emailApi.updateCampaign(props.workspaceId, campaignId, campaignBody);
      } else {
        const created = await emailApi.createCampaign(props.workspaceId, campaignBody);
        nextCampaignId = created.campaign.id;
        setCampaignId(nextCampaignId);
      }
      setSavingState("saved");
      if (!options.silent) setSuccess(text("Draft saved.", "Rascunho salvo."));
      props.onDirtySaved();
      return nextCampaignId;
    } catch (caught) {
      setSavingState("");
      throw caught;
    }
  }

  async function goNext() {
    setError("");
    setSuccess("");
    if (step === 1) {
      if (audienceIsEmpty(audience)) { setError(text("Choose at least one audience source.", "Escolha pelo menos uma fonte de público.")); return; }
      setStep(2);
      return;
    }
    if (step === 2) {
      if (!content.htmlBody && !content.textBody) { setError(text("Add content to the email before continuing.", "Adicione conteúdo ao e-mail antes de continuar.")); return; }
      if (!props.accounts.length) { setError(text("Configure a marketing sender before creating a campaign.", "Configure um remetente de marketing antes de criar uma campanha.")); return; }
      try {
        await persist({ silent: true });
        setSuccess(text("Content saved.", "Conteúdo salvo."));
        setStep(3);
      } catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
      return;
    }
    if (step === 3) {
      if (!name.trim()) { setError(text("Campaign name is required.", "O nome da campanha é obrigatório.")); return; }
      if (!subject.trim()) { setError(text("Subject is required.", "O assunto é obrigatório.")); return; }
      if (scheduleMode === "scheduled") {
        if (!scheduledAt) { setError(text("Pick a date and time for the scheduled send.", "Escolha data e hora para o envio agendado.")); return; }
        if (new Date(scheduledAt).getTime() <= Date.now()) { setError(text("The scheduled date must be in the future.", "A data de agendamento deve estar no futuro.")); return; }
      }
      try {
        await persist({ silent: true });
        setStep(4);
      } catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
    }
  }

  async function sendTest(event: FormEvent) {
    event.preventDefault();
    if (!campaignId) return;
    setTestBusy(true);
    try {
      await emailApi.sendTest(props.workspaceId, campaignId, testEmail);
      setSuccess(text("Test email sent. Test sends are not part of the campaign statistics.", "E-mail de teste enviado. Envios de teste não entram nas estatísticas da campanha."));
      setTestOpen(false);
      setTestEmail("");
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setTestBusy(false);
    }
  }

  async function sendNow() {
    setSendBusy(true);
    setError("");
    try {
      const id = await persist({ status: "draft", silent: true });
      await emailApi.sendCampaign(props.workspaceId, id);
      setConfirmSend(false);
      props.onCompleted(id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setSendBusy(false);
    }
  }

  async function scheduleCampaign() {
    setScheduleBusy(true);
    setError("");
    try {
      const id = await persist({ status: "scheduled", silent: true });
      props.onCompleted(id);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : t("error.request_failed"));
    } finally {
      setScheduleBusy(false);
    }
  }

  async function saveDraft() {
    try {
      await persist({ status: "draft" });
    } catch (caught) { setError(caught instanceof Error ? caught.message : t("error.request_failed")); }
  }

  const html = content.htmlBody;
  const unsubscribeOk = htmlHasUnsubscribe(html, content.textBody, content.design);
  const links = extractLinks(html);
  const invalidLinks = links.filter((url) => !/^(https?:\/\/|\{\{)/i.test(url));
  const limit = settings?.limits.maxRecipientsPerCampaign ?? 0;
  const validations: Array<{ label: string; ok: boolean; severity: "error" | "warning" }> = [
    { label: text("Campaign name", "Nome da campanha"), ok: Boolean(name.trim()), severity: "error" },
    { label: text("Subject", "Assunto"), ok: Boolean(subject.trim()), severity: "error" },
    { label: text("Email content", "Conteúdo do e-mail"), ok: Boolean(html || content.textBody), severity: "error" },
    { label: text("Authorized sender", "Remetente autorizado"), ok: Boolean(accountId), severity: "error" },
    { label: text("Audience selected", "Público selecionado"), ok: Boolean(estimate && estimate.total > 0), severity: "error" },
    { label: text("Unsubscribe link", "Link de descadastro"), ok: unsubscribeOk, severity: "error" },
    { label: text("Links valid", "Links válidos"), ok: invalidLinks.length === 0, severity: "warning" },
    ...(scheduleMode === "scheduled" ? [{ label: text("Schedule in the future", "Agendamento no futuro"), ok: Boolean(scheduledAt) && new Date(scheduledAt).getTime() > Date.now(), severity: "error" as const }] : []),
    ...(limit > 0 && estimate && estimate.total > limit ? [{ label: text(`Audience within the ${formatNumber(limit)} recipient limit`, `Público dentro do limite de ${formatNumber(limit)} destinatários`), ok: false, severity: "warning" as const }] : []),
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
            <h2 className="truncate text-xl font-semibold tracking-tight text-text-primary">{name || text("New campaign", "Nova campanha")}</h2>
            <CampaignStatusBadge status={scheduleMode === "scheduled" ? "scheduled" : "draft"} />
            {savingState ? <span className="text-xs text-text-subtle">{savingState === "saving" ? text("Saving...", "Salvando...") : text("All changes saved", "Alterações salvas")}</span> : null}
          </div>
          <p className="mt-1 text-sm text-text-muted">{text("Guided setup: audience, content, configuration and review.", "Fluxo guiado: público, conteúdo, configuração e revisão.")}</p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          {campaignId ? (
            <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary disabled:opacity-50" disabled={!props.permissions.canSend} type="button" onClick={() => setTestOpen(true)}>
              {text("Send test", "Enviar teste")}
            </button>
          ) : null}
          {campaignId && props.permissions.canManage ? (
            <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-primary" type="button" onClick={() => void saveDraft()}>{text("Save draft", "Salvar rascunho")}</button>
          ) : null}
          <button className="rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm text-text-muted hover:text-text-primary" type="button" onClick={props.onClose}>{text("Exit", "Sair")}</button>
        </div>
      </div>

      <Stepper step={step} onStepChange={(next) => { if (next < step) setStep(next); }} />

      {error ? <div className="rounded-xl border border-red-200 bg-danger-soft p-3 text-sm text-danger">{error}</div> : null}
      {success ? <div className="rounded-xl border border-emerald-200 bg-success-soft p-3 text-sm text-success">{success}</div> : null}

      {step === 1 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4">
            <AudienceCard
              audience={audience}
              contactOptions={contactOptions}
              contactSearch={contactSearch}
              leadOptions={leadOptions}
              leadPipelineFilter={leadPipelineFilter}
              leadSearch={leadSearch}
              loadingContacts={loadingContacts}
              loadingLeads={loadingLeads}
              onChange={setAudience}
              onContactSearch={setContactSearch}
              onLeadPipelineChange={setLeadPipelineFilter}
              onLeadSearch={setLeadSearch}
              stageOptions={stageOptions}
              pipelines={pipelines}
              memberships={memberships}
              tags={tags}
            />
          </div>
          <aside className="space-y-3">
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
                  <p className="mt-2 text-[11px] leading-5 text-text-subtle">{text("Exclusions include unsubscribes and suppression rules. The final list is consolidated when the campaign is sent.", "As exclusões incluem descadastros e regras de supressão. A lista final é consolidada no momento do envio.")}</p>
                  <button className="mt-3 text-xs font-semibold text-brand hover:underline" type="button" onClick={() => setPreviewAudience(true)}>{text("Preview recipients", "Ver destinatários")}</button>
                </>
              ) : null}
              {!estimate && !estimating && audienceIsEmpty(audience) ? <p className="mt-3 text-xs text-text-muted">{text("Choose who will receive the campaign.", "Escolha quem vai receber a campanha.")}</p> : null}
            </div>
          </aside>
        </div>
      ) : null}

      {step === 2 ? (
        <div className="space-y-4">
          {!content.sourceLabel ? (
            <TemplateChooser library={library} onBlank={applyBlankTemplate} onPreset={applyPreset} onTemplate={applyTemplate} templates={marketingTemplates} />
          ) : (
            <>
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-sm text-text-muted">{text("Content based on", "Conteúdo baseado em")}: <span className="font-medium text-text-primary">{content.sourceLabel}</span></span>
                <button className="text-xs font-semibold text-brand hover:underline" type="button" onClick={() => setContent(emptyContent)}>{text("Change template", "Trocar template")}</button>
              </div>
              <EmailBuilder
                content={{ designJson: content.design, editorType: content.editorType, htmlBody: content.htmlBody, textBody: content.textBody }}
                locale={locale}
                onChange={builderChange}
                onUploadAsset={(file) => uploadEmailAsset(file, props.workspaceId)}
              />
            </>
          )}
        </div>
      ) : null}

      {step === 3 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_320px]">
          <div className="space-y-4">
            <WizardCard title={text("Message", "Mensagem")}>
              <div className="grid gap-3">
                <label className="block text-xs font-medium text-text-primary">
                  {text("Campaign name", "Nome da campanha")} *
                  <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={name} onChange={(event) => setName(event.target.value)} />
                </label>
                <label className="block text-xs font-medium text-text-primary">
                  {text("Subject", "Assunto")} *
                  <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={subject} onChange={(event) => setSubject(event.target.value)} />
                </label>
                <label className="block text-xs font-medium text-text-primary">
                  {text("Preview text", "Texto de pré-visualização")}
                  <input className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={previewText} onChange={(event) => setPreviewText(event.target.value)} />
                  <span className="mt-1 block text-[11px] font-normal text-text-subtle">{text("Short text shown next to the subject in most inboxes.", "Texto curto exibido ao lado do assunto na maioria dos clientes de e-mail.")}</span>
                </label>
              </div>
            </WizardCard>
            <WizardCard title={text("Sender", "Remetente")}>
              <label className="block text-xs font-medium text-text-primary">
                {text("Sending identity", "Identidade de envio")} *
                <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={accountId} onChange={(event) => setAccountId(event.target.value)}>
                  <option value="">{text("Select a sender", "Selecione um remetente")}</option>
                  {props.accounts.map((account) => <option key={account.id} value={account.id}>{account.displayName ? `${account.displayName} <${account.email}>` : account.email}</option>)}
                </select>
              </label>
              {settings?.postal.enabled ? (
                <p className="mt-2 text-[11px] leading-5 text-text-muted">
                  {text("Postal is the platform marketing engine", "O Postal é o motor de marketing da plataforma")}{settings.postal.defaultDomain ? ` (${text("default domain", "domínio padrão")}: ${settings.postal.defaultDomain})` : ""}. {text("Sender verification is controlled by the platform provider.", "A verificação do remetente é controlada pelo provedor da plataforma.")}
                </p>
              ) : (
                <p className="mt-2 text-[11px] leading-5 text-text-warning">{text("The platform marketing engine is not configured on this deployment. Custom SMTP senders still work.", "O motor de marketing da plataforma não está configurado nesta instalação. Remetentes SMTP próprios continuam funcionando.")}</p>
              )}
            </WizardCard>
            <WizardCard title={text("Sending", "Envio")}>
              <div className="space-y-3">
                <label className="flex items-start gap-2 text-sm text-text-primary">
                  <input checked={scheduleMode === "now"} className="mt-1" name="scheduleMode" type="radio" onChange={() => setScheduleMode("now")} />
                  <span><span className="font-medium">{text("Send now", "Enviar agora")}</span><span className="block text-xs text-text-muted">{text("The queue starts immediately after confirmation.", "A fila começa imediatamente após a confirmação.")}</span></span>
                </label>
                <label className="flex items-start gap-2 text-sm text-text-primary">
                  <input checked={scheduleMode === "scheduled"} className="mt-1" name="scheduleMode" type="radio" onChange={() => setScheduleMode("scheduled")} />
                  <span><span className="font-medium">{text("Schedule", "Agendar")}</span><span className="block text-xs text-text-muted">{text("The worker dispatches the campaign when the time comes.", "O worker dispara a campanha quando chegar a hora.")}</span></span>
                </label>
                {scheduleMode === "scheduled" ? (
                  <input className="w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" min={new Date().toISOString().slice(0, 16)} type="datetime-local" value={scheduledAt} onChange={(event) => setScheduledAt(event.target.value)} />
                ) : null}
              </div>
            </WizardCard>
          </div>
          <aside className="space-y-3">
            <WizardCard title={text("Email preview", "Prévia do e-mail")}>
              <EmailPreview height={360} html={html || `<pre>${escapeHtml(content.textBody)}</pre>`} />
              <div className="mt-2 text-xs text-text-muted"><span className="font-medium text-text-primary">{text("Subject", "Assunto")}:</span> {subject || "—"}</div>
              {previewText ? <div className="mt-1 text-xs text-text-muted"><span className="font-medium text-text-primary">{text("Preview", "Prévia")}:</span> {previewText}</div> : null}
            </WizardCard>
            <WizardCard title={text("Limit", "Limite")}>
              <p className="text-xs leading-5 text-text-muted">{text("Warm-up limit per campaign", "Limite de aquecimento por campanha")}: <span className="font-semibold text-text-primary">{formatNumber(limit)}</span> {text("recipients.", "destinatários.")}</p>
            </WizardCard>
          </aside>
        </div>
      ) : null}

      {step === 4 ? (
        <div className="grid gap-5 lg:grid-cols-[minmax(0,1fr)_340px]">
          <div className="space-y-4">
            <WizardCard title={text("Review", "Revisão")}>
              <dl className="grid gap-3 text-sm md:grid-cols-2">
                <ReviewItem label={text("Audience", "Público")} value={estimate ? `${formatNumber(estimate.total)} ${text("found", "encontrados")} · ${formatNumber(estimate.deliverable)} ${text("eligible", "elegíveis")}` : "—"} />
                <ReviewItem label={text("Sender", "Remetente")} value={props.accounts.find((account) => account.id === accountId)?.email ?? "—"} />
                <ReviewItem label={text("Subject", "Assunto")} value={subject || "—"} />
                <ReviewItem label={text("Sending", "Envio")} value={scheduleMode === "scheduled" ? `${text("Scheduled", "Agendado")}: ${scheduledAt || "—"}` : text("Immediate", "Imediato")} />
                <ReviewItem label={text("Preview text", "Texto de prévia")} value={previewText || "—"} />
                <ReviewItem label={text("Content", "Conteúdo")} value={`${formatNumber(links.length)} ${text("links", "links")}`} />
              </dl>
            </WizardCard>
            <WizardCard title={text("Email preview", "Prévia do e-mail")}>
              <EmailPreview height={420} html={html || `<pre>${escapeHtml(content.textBody)}</pre>`} />
            </WizardCard>
          </div>
          <aside className="space-y-3">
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
                  <button className="w-full rounded-lg bg-action px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={hasErrors || scheduleBusy || !props.permissions.canSend} type="button" onClick={() => void scheduleCampaign()}>
                    {scheduleBusy ? text("Scheduling...", "Agendando...") : text("Schedule campaign", "Agendar campanha")}
                  </button>
                ) : (
                  <button className="w-full rounded-lg bg-action px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50" disabled={hasErrors || !props.permissions.canSend} type="button" onClick={() => setConfirmSend(true)}>
                    {text("Send campaign", "Enviar campanha")}
                  </button>
                )}
                <button className="w-full rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary" disabled={!props.permissions.canManage} type="button" onClick={() => void saveDraft()}>{text("Save as draft", "Salvar como rascunho")}</button>
              </div>
              {!props.permissions.canSend ? <p className="mt-2 text-[11px] text-text-muted">{text("You have read/manage access but cannot send campaigns.", "Você tem acesso de leitura/gestão, mas não pode enviar campanhas.")}</p> : null}
            </div>
          </aside>
        </div>
      ) : null}

      {step < 4 ? (
        <div className="flex flex-wrap items-center justify-between gap-2 border-t border-surface-border pt-4">
          <button className="rounded-lg border border-surface-border bg-surface-panel px-4 py-2 text-sm text-text-primary disabled:opacity-40" disabled={step === 1} type="button" onClick={() => setStep((current) => (current - 1) as WizardStep)}>
            {text("Back", "Voltar")}
          </button>
          <button className="rounded-lg bg-action px-5 py-2.5 text-sm font-semibold text-white" type="button" onClick={() => void goNext()}>
            {step === 3 ? text("Review", "Revisar") : text("Continue", "Continuar")}
          </button>
        </div>
      ) : null}

      <Overlay footer={null} onClose={() => setPreviewAudience(false)} open={previewAudience} size="md" title={text("Eligible recipients", "Destinatários elegíveis")}>
        <div className="max-h-[50vh] overflow-auto">
          {estimate?.preview.length ? (
            <table className="w-full text-left text-sm">
              <thead className="text-xs uppercase tracking-wide text-text-muted"><tr><th className="py-2">{text("Name", "Nome")}</th><th className="py-2">{text("Email", "E-mail")}</th></tr></thead>
              <tbody className="divide-y divide-surface-border">
                {estimate.preview.map((row) => <tr key={row.email}><td className="py-2 text-text-primary">{row.name || "—"}</td><td className="py-2 text-text-muted">{row.email}</td></tr>)}
              </tbody>
            </table>
          ) : <p className="text-sm text-text-muted">{text("No eligible recipients to preview.", "Nenhum destinatário elegível para visualizar.")}</p>}
        </div>
        <p className="mt-3 text-[11px] text-text-subtle">{text("Preview limited to the first 25 eligible recipients.", "Prévia limitada aos 25 primeiros destinatários elegíveis.")}</p>
      </Overlay>

      <Overlay footer={null} onClose={() => setTestOpen(false)} open={testOpen} size="sm" title={text("Send test email", "Enviar e-mail de teste")}>
        <form className="space-y-3" onSubmit={(event) => void sendTest(event)}>
          <p className="text-sm text-text-muted">{text("The test uses the saved campaign content and sender. It does not count as a campaign send.", "O teste usa o conteúdo e o remetente salvos da campanha. Ele não conta como envio da campanha.")}</p>
          <input className="w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" placeholder="email@example.com" required type="email" value={testEmail} onChange={(event) => setTestEmail(event.target.value)} />
          <button className="w-full rounded-lg bg-action px-4 py-2 text-sm font-semibold text-white disabled:opacity-50" disabled={testBusy} type="submit">{testBusy ? text("Sending...", "Enviando...") : text("Send test", "Enviar teste")}</button>
        </form>
      </Overlay>

      <ConfirmDialog
        busy={sendBusy}
        confirmLabel={text("Send now", "Enviar agora")}
        description={(
          <div className="space-y-2">
            <p>{text("Send", "Enviar")} <strong>{name}</strong> {text("to", "para")} <strong>{formatNumber(estimate?.deliverable)}</strong> {text("eligible recipients?", "destinatários elegíveis?")}</p>
            <p>{text("Sending cannot be undone. Recipients who unsubscribed or are suppressed will be excluded automatically.", "O envio não pode ser desfeito. Destinatários descadastrados ou suprimidos serão excluídos automaticamente.")}</p>
          </div>
        )}
        onClose={() => setConfirmSend(false)}
        onConfirm={() => void sendNow()}
        open={confirmSend}
        title={text("Confirm campaign send", "Confirmar envio da campanha")}
      />
    </div>
  );
}

function Stepper(props: { onStepChange: (step: WizardStep) => void; step: WizardStep }) {
  const steps: Array<{ index: WizardStep; label: string }> = [
    { index: 1, label: text("Audience", "Público") },
    { index: 2, label: text("Content", "Conteúdo") },
    { index: 3, label: text("Configuration", "Configuração") },
    { index: 4, label: text("Review and send", "Revisão e envio") },
  ];
  return (
    <ol className="flex flex-wrap items-center gap-2">
      {steps.map((step, index) => (
        <li className="flex items-center gap-2" key={step.index}>
          <button
            className={`flex items-center gap-2 rounded-full border px-3 py-1.5 text-xs font-medium transition ${props.step === step.index ? "border-transparent bg-action text-white" : props.step > step.index ? "border-emerald-200 bg-success-soft text-success" : "border-surface-border bg-surface-panel text-text-muted"}`}
            disabled={step.index > props.step}
            type="button"
            onClick={() => props.onStepChange(step.index)}
          >
            <span className={`flex size-4 items-center justify-center rounded-full text-[10px] font-bold ${props.step > step.index ? "bg-success text-white" : props.step === step.index ? "bg-white/20" : "bg-surface-panel-muted"}`}>{props.step > step.index ? "✓" : step.index}</span>
            {step.label}
          </button>
          {index < steps.length - 1 ? <span className="hidden h-px w-6 bg-surface-border sm:block" aria-hidden="true" /> : null}
        </li>
      ))}
    </ol>
  );
}

function AudienceCard(props: {
  audience: AudienceState;
  contactOptions: Array<{ email: string; id: string; name: string }>;
  contactSearch: string;
  leadOptions: Array<{ email: string; id: string; name: string; pipelineId?: string }>;
  leadPipelineFilter: string;
  leadSearch: string;
  loadingContacts: boolean;
  loadingLeads: boolean;
  memberships: MembershipOption[];
  onChange: (audience: AudienceState) => void;
  onContactSearch: (value: string) => void;
  onLeadPipelineChange: (value: string) => void;
  onLeadSearch: (value: string) => void;
  pipelines: PipelineOption[];
  stageOptions: StageOption[];
  tags: { contact: string[]; lead: string[] };
}) {
  const update = (patch: Partial<AudienceState>) => props.onChange({ ...props.audience, ...patch });
  return (
    <div className="space-y-4">
      <WizardCard title={text("Sources", "Fontes")}>
        <div className="space-y-3">
          <label className="flex items-start gap-2 text-sm text-text-primary">
            <input checked={props.audience.allContacts} className="mt-1" type="checkbox" onChange={(event) => update({ allContacts: event.target.checked })} />
            <span><span className="font-medium">{text("All eligible contacts", "Todos os contatos elegíveis")}</span><span className="block text-xs text-text-muted">{text("Contacts with an email who have not unsubscribed.", "Contatos com e-mail que não se descadastraram.")}</span></span>
          </label>
          <label className="flex items-start gap-2 text-sm text-text-primary">
            <input checked={props.audience.allLeads} className="mt-1" type="checkbox" onChange={(event) => update({ allLeads: event.target.checked })} />
            <span><span className="font-medium">{text("All leads with an email", "Todos os leads com e-mail")}</span><span className="block text-xs text-text-muted">{text("Uses the primary contact email of each lead.", "Usa o e-mail do contato principal de cada lead.")}</span></span>
          </label>
        </div>
      </WizardCard>

      <EntityPicker
        emptyLabel={text("No contacts with email found.", "Nenhum contato com e-mail encontrado.")}
        loading={props.loadingContacts}
        onSearchChange={props.onContactSearch}
        onSelectionChange={(contactIds) => update({ contactIds })}
        options={props.contactOptions}
        search={props.contactSearch}
        searchLabel={text("Search contacts...", "Buscar contatos...")}
        selected={props.audience.contactIds}
        title={text("Select contacts", "Selecionar contatos")}
      />

      <EntityPicker
        emptyLabel={text("No leads with an email found.", "Nenhum lead com e-mail encontrado.")}
        header={(
          <label className="block text-xs font-medium text-text-primary">
            {text("Filter by pipeline", "Filtrar por pipeline")}
            <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={props.leadPipelineFilter} onChange={(event) => props.onLeadPipelineChange(event.target.value)}>
              <option value="">{text("All pipelines", "Todos os pipelines")}</option>
              {props.pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
            </select>
          </label>
        )}
        loading={props.loadingLeads}
        onSearchChange={props.onLeadSearch}
        onSelectionChange={(leadIds) => update({ leadIds })}
        options={props.leadOptions}
        renderMeta={(option) => props.pipelines.find((pipeline) => pipeline.id === option.pipelineId)?.name ?? ""}
        search={props.leadSearch}
        searchLabel={text("Search leads...", "Buscar leads...")}
        selected={props.audience.leadIds}
        title={text("Select leads", "Selecionar leads")}
      />

      <WizardCard title={text("Filters", "Filtros")}>
        <div className="space-y-3">
          <TagPicker label={text("Contact tags", "Tags de contatos")} options={props.tags.contact} selected={props.audience.contactTags} onChange={(contactTags) => update({ contactTags })} />
          <TagPicker label={text("Lead tags", "Tags de leads")} options={props.tags.lead} selected={props.audience.leadTags} onChange={(leadTags) => update({ leadTags })} />
          <div className="grid gap-3 md:grid-cols-3">
            <label className="block text-xs font-medium text-text-primary">
              {text("Pipeline", "Pipeline")}
              <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={props.audience.pipelineId} onChange={(event) => update({ pipelineId: event.target.value, stageId: "" })}>
                <option value="">{text("Any pipeline", "Qualquer pipeline")}</option>
                {props.pipelines.map((pipeline) => <option key={pipeline.id} value={pipeline.id}>{pipeline.name}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-text-primary">
              {text("Stage", "Etapa")}
              <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" disabled={!props.audience.pipelineId} value={props.audience.stageId} onChange={(event) => update({ stageId: event.target.value })}>
                <option value="">{text("Any stage", "Qualquer etapa")}</option>
                {props.stageOptions.map((stage) => <option key={stage.id} value={stage.id}>{stage.name}</option>)}
              </select>
            </label>
            <label className="block text-xs font-medium text-text-primary">
              {text("Owner", "Responsável")}
              <select className="mt-1 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 text-sm" value={props.audience.ownerMembershipId} onChange={(event) => update({ ownerMembershipId: event.target.value })}>
                <option value="">{text("Any owner", "Qualquer responsável")}</option>
                {props.memberships.map((item) => <option key={membershipId(item)} value={membershipId(item)}>{membershipLabel(item)}</option>)}
              </select>
            </label>
          </div>
          <p className="text-[11px] leading-5 text-text-subtle">{text("Pipeline, stage and owner filters apply to leads.", "Os filtros de pipeline, etapa e responsável se aplicam aos leads.")}</p>
        </div>
      </WizardCard>

      <WizardCard title={text("Manual recipients", "Destinatários manuais")}>
        <textarea
          className="h-28 w-full rounded-lg border border-surface-border bg-surface-panel px-3 py-2 font-mono text-xs text-text-primary"
          placeholder={"email@example.com, Name\nanother@example.com"}
          value={props.audience.manualRecipients}
          onChange={(event) => update({ manualRecipients: event.target.value })}
        />
        <p className="mt-1 text-[11px] text-text-subtle">{text("One per line, optionally with a name. Duplicates and opted-out addresses are removed automatically.", "Um por linha, opcionalmente com nome. Duplicados e descadastrados são removidos automaticamente.")}</p>
      </WizardCard>
    </div>
  );
}

function EntityPicker(props: {
  emptyLabel: string;
  header?: React.ReactNode;
  loading: boolean;
  onSearchChange: (value: string) => void;
  onSelectionChange: (ids: string[]) => void;
  options: Array<{ email: string; id: string; name: string; pipelineId?: string }>;
  renderMeta?: (option: { email: string; id: string; name: string; pipelineId?: string }) => string;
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
                    <span className="block truncate text-xs text-text-muted">{option.email}{props.renderMeta ? (() => { const meta = props.renderMeta!(option); return meta ? ` · ${meta}` : ""; })() : ""}</span>
                  </span>
                </label>
              </li>
            ))}
          </ul>
        )}
      </div>
      <p className="mt-1 text-[11px] text-text-subtle">{text("Search is server-side. Only entities with a valid email are listed.", "A busca é no servidor. Apenas entidades com e-mail válido são listadas.")}</p>
    </WizardCard>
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
            <button
              className={`rounded-full border px-2.5 py-1 text-xs transition ${active ? "border-transparent bg-action text-white" : "border-surface-border bg-surface-panel text-text-muted hover:text-text-primary"}`}
              key={tag}
              type="button"
              onClick={() => props.onChange(active ? props.selected.filter((item) => item !== tag) : [...props.selected, tag])}
            >
              {tag}
            </button>
          );
        })}
      </div>
    </div>
  );
}

function TemplateChooser(props: { library: ReturnType<typeof libraryTemplates>; onBlank: () => void; onPreset: (key: string) => void; onTemplate: (template: EmailTemplate) => void; templates: EmailTemplate[] }) {
  return (
    <div className="space-y-6">
      <div>
        <h3 className="text-sm font-semibold text-text-primary">{text("Start from a template", "Comece com um modelo")}</h3>
        <p className="mt-1 text-xs text-text-muted">{text("Choose a Scalyns library template, one of your saved templates or a blank canvas.", "Escolha um modelo da biblioteca Scalyns, um dos seus templates salvos ou uma tela em branco.")}</p>
      </div>
      <div className="grid gap-3 sm:grid-cols-2 xl:grid-cols-3">
        {props.templates.map((template) => {
          const design = designFromTemplate(template.designJson);
          const html = design ? renderEmailHtml(design) : template.htmlBody ?? `<p>${escapeHtml(template.textBody ?? template.name)}</p>`;
          return (
            <button className="group rounded-2xl border border-surface-border bg-surface-panel p-3 text-left transition hover:-translate-y-0.5 hover:shadow-panel" key={template.id} type="button" onClick={() => props.onTemplate(template)}>
              <TemplateThumb html={html} />
              <div className="mt-2 truncate text-sm font-medium text-text-primary">{template.name}</div>
              <div className="text-[11px] text-text-subtle">{template.folderName || text("My templates", "Meus templates")}</div>
            </button>
          );
        })}
        {props.library.map((preset) => (
          <button className="group rounded-2xl border border-surface-border bg-surface-panel p-3 text-left transition hover:-translate-y-0.5 hover:shadow-panel" key={preset.key} type="button" onClick={() => props.onPreset(preset.key)}>
            <TemplateThumb html={renderEmailHtml(preset.design)} />
            <div className="mt-2 flex items-center justify-between gap-2">
              <span className="truncate text-sm font-medium text-text-primary">{preset.name[0]}</span>
              <span className="rounded-full border border-surface-border bg-surface-canvas px-1.5 py-0.5 text-[9px] uppercase tracking-wide text-text-subtle">{text("Library", "Biblioteca")}</span>
            </div>
            <div className="text-[11px] text-text-subtle">{preset.name[1]}</div>
          </button>
        ))}
        <button className="rounded-2xl border border-dashed border-surface-border bg-surface-canvas p-6 text-left transition hover:border-surface-border-strong" type="button" onClick={props.onBlank}>
          <div className="text-sm font-semibold text-text-primary">+ {text("Blank template", "Modelo em branco")}</div>
          <p className="mt-1 text-xs text-text-muted">{text("Start from scratch with the visual editor.", "Comece do zero com o editor visual.")}</p>
        </button>
      </div>
    </div>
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

function toLocalInput(value: string) {
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return "";
  const offset = date.getTimezoneOffset();
  return new Date(date.getTime() - offset * 60 * 1000).toISOString().slice(0, 16);
}

function escapeHtml(value: string) {
  return value.replace(/&/g, "&amp;").replace(/</g, "&lt;").replace(/>/g, "&gt;");
}

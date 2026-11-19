import { fetchJson } from "@scalyns/sdk";
import { Alert, Badge, Button, Card, EmptyState, Field, Select } from "@scalyns/ui";
import { useCallback, useEffect, useState } from "react";
import { crmError } from "../components/crm-scope";
import { crmText as text } from "../use-crm-locale";

interface CalendarConnection {
  accountLabel: string | null;
  calendarId: string | null;
  calendarName: string | null;
  conflictCount: number;
  enabled: boolean;
  id: string;
  lastErrorCode: string | null;
  lastSyncAt: string | null;
  status: string;
}

interface CalendarOption { id: string; name: string; primary: boolean; timeZone?: string }
interface CalendarConflict { activityId: string; crm: Record<string, unknown>; fields: string[]; google: Record<string, unknown>; id: string }

const statusLabels: Record<string, { en: string; pt: string; tone: "neutral" | "success" | "warning" | "danger" }> = {
  connected: { en: "Connected", pt: "Conectado", tone: "success" },
  disconnect: { en: "Disconnected", pt: "Desconectado", tone: "neutral" },
  disconnected: { en: "Disconnected", pt: "Desconectado", tone: "neutral" },
  paused: { en: "Paused", pt: "Pausado", tone: "neutral" },
  reconnect: { en: "Reconnect required", pt: "Reconexão necessária", tone: "danger" },
  select_calendar: { en: "Choose a calendar", pt: "Escolha uma agenda", tone: "warning" },
  unconfigured: { en: "Not connected", pt: "Não conectado", tone: "neutral" },
};

export function CalendarSettings({ workspaceId }: { workspaceId: string }) {
  const [connections, setConnections] = useState<CalendarConnection[]>([]);
  const [conflicts, setConflicts] = useState<CalendarConflict[]>([]);
  const [configured, setConfigured] = useState(true);
  const [calendars, setCalendars] = useState<CalendarOption[]>([]);
  const [selectedCalendar, setSelectedCalendar] = useState("");
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [loading, setLoading] = useState(true);

  const load = useCallback(async () => {
    setError("");
    try {
      const [connectionsResponse, conflictsResponse] = await Promise.all([
        fetchJson("/calendar/connections", { workspaceId }),
        fetchJson("/calendar/conflicts", { workspaceId }),
      ]);
      if (!connectionsResponse.ok) throw new Error(crmError(await connectionsResponse.json()));
      const payload = await connectionsResponse.json() as { configured: boolean; connections: CalendarConnection[] };
      setConfigured(payload.configured);
      setConnections(payload.connections ?? []);
      if (conflictsResponse.ok) setConflicts((await conflictsResponse.json()).conflicts ?? []);
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : text("Could not load calendar settings.", "Não foi possível carregar as configurações de agenda."));
    } finally {
      setLoading(false);
    }
  }, [workspaceId]);

  useEffect(() => { void load(); }, [load]);

  useEffect(() => {
    const params = new URLSearchParams(window.location.search);
    const outcome = params.get("calendar");
    if (!outcome) return;
    if (outcome === "connected") setNotice(text("Google connected. Choose the destination calendar below.", "Google conectado. Escolha a agenda de destino abaixo."));
    if (outcome === "denied") setNotice(text("Google connection was canceled.", "A conexão com o Google foi cancelada."));
    if (outcome === "error") setError(text("Could not connect Google Calendar.", "Não foi possível conectar o Google Agenda.") + ` (${params.get("reason") ?? "unknown"})`);
    params.delete("calendar"); params.delete("reason");
    const query = params.toString();
    window.history.replaceState(window.history.state, "", `${window.location.pathname}${query ? `?${query}` : ""}`);
  }, []);

  async function run(label: string, action: () => Promise<void>) {
    setBusy(label); setError("");
    try { await action(); } finally { setBusy(""); }
  }

  async function connect() {
    await run("connect", async () => {
      const response = await fetchJson("/calendar/oauth/start", { csrf: true, method: "POST", workspaceId });
      if (!response.ok) throw new Error(crmError(await response.json()));
      const payload = await response.json() as { url: string };
      window.location.assign(payload.url);
    });
  }

  async function loadCalendars(connectionId: string) {
    await run(`calendars:${connectionId}`, async () => {
      const response = await fetchJson(`/calendar/connections/${connectionId}/calendars`, { workspaceId });
      if (!response.ok) throw new Error(crmError(await response.json()));
      const payload = await response.json() as { calendars: CalendarOption[] };
      setCalendars(payload.calendars ?? []);
      setSelectedCalendar(payload.calendars?.find((calendar) => calendar.primary)?.id ?? payload.calendars?.[0]?.id ?? "");
    });
  }

  async function saveCalendar(connection: CalendarConnection) {
    await run(`save:${connection.id}`, async () => {
      const calendar = calendars.find((item) => item.id === selectedCalendar);
      const response = await fetchJson(`/calendar/connections/${connection.id}`, { body: { calendarId: selectedCalendar, calendarName: calendar?.name }, csrf: true, method: "PATCH", workspaceId });
      if (!response.ok) throw new Error(crmError(await response.json()));
      setCalendars([]);
      await load();
    });
  }

  async function toggleConnection(connection: CalendarConnection) {
    await run(`toggle:${connection.id}`, async () => {
      const response = await fetchJson(`/calendar/connections/${connection.id}`, { body: { calendarId: connection.calendarId, enabled: !connection.enabled }, csrf: true, method: "PATCH", workspaceId });
      if (!response.ok) throw new Error(crmError(await response.json()));
      await load();
    });
  }

  async function disconnect(connection: CalendarConnection) {
    await run(`disconnect:${connection.id}`, async () => {
      const response = await fetchJson(`/calendar/connections/${connection.id}`, { csrf: true, method: "DELETE", workspaceId });
      if (!response.ok) throw new Error(crmError(await response.json()));
      await load();
    });
  }

  async function syncNow() {
    await run("sync", async () => {
      const response = await fetchJson("/calendar/sync", { csrf: true, method: "POST", workspaceId });
      if (!response.ok) throw new Error(crmError(await response.json()));
      setNotice(text("Synchronization queued. It may take a few seconds.", "Sincronização enfileirada. Pode levar alguns segundos."));
    });
  }

  async function resolveConflict(conflict: CalendarConflict, source: "crm" | "google") {
    await run(`conflict:${conflict.id}`, async () => {
      const resolution = Object.fromEntries(conflict.fields.map((field) => [field, source]));
      const response = await fetchJson(`/calendar/conflicts/${conflict.id}/resolve`, { body: { resolution }, csrf: true, method: "POST", workspaceId });
      if (!response.ok) throw new Error(crmError(await response.json()));
      await load();
    });
  }

  if (loading) return <Card title={text("My calendar", "Minha agenda")} description={text("Loading…", "Carregando…")}>{null}</Card>;

  const connection = connections[0];

  return <div className="space-y-4">
    {notice ? <Alert tone="success">{notice}</Alert> : null}
    {error ? <Alert tone="danger">{error}</Alert> : null}
    {!configured ? <Alert tone="warning" title={text("Google Calendar is not configured", "Google Agenda não está configurado")}>{text("Ask a workspace administrator to configure the Google Calendar integration under Administration → Integrations.", "Peça a um administrador do workspace para configurar a integração do Google Agenda em Administração → Integrações.")}</Alert> : null}

    <Card title={text("Google Calendar", "Google Agenda")} description={text("Synchronize your scheduled activities with Google Calendar. Reminders configured with the Google channel reach your phone through the calendar app.", "Sincronize suas atividades agendadas com o Google Agenda. Lembretes configurados no canal Google chegam ao seu celular pelo aplicativo de agenda.")} actions={<Badge tone={connection ? statusLabels[connection.status]?.tone ?? "neutral" : "neutral"}>{connection ? text(statusLabels[connection.status]?.en ?? connection.status, statusLabels[connection.status]?.pt ?? connection.status) : text("Not connected", "Não conectado")}</Badge>}>
      {!connection || connection.status === "unconfigured" || connection.status === "disconnected" ? <div className="space-y-3">
        <p className="text-sm text-text-muted">{text("Connect the Google account whose calendar should receive your CRM activities.", "Conecte a conta Google cuja agenda deve receber suas atividades do CRM.")}</p>
        <Button disabled={!configured || busy === "connect"} onClick={() => void connect()}>{busy === "connect" ? text("Connecting…", "Conectando…") : text("Connect Google Calendar", "Conectar Google Agenda")}</Button>
      </div> : null}

      {connection && ["select_calendar", "connected", "reconnect", "paused"].includes(connection.status) ? <div className="space-y-4">
        {connection.status === "reconnect" ? <Alert tone="danger" title={text("Google authorization expired", "Autorização do Google expirou")}><p>{text(`Reason: ${connection.lastErrorCode ?? "unknown"}. Reconnect to resume synchronization.`, `Motivo: ${connection.lastErrorCode ?? "desconhecido"}. Reconecte para retomar a sincronização.`)}</p><Button className="mt-2" disabled={busy === "connect"} onClick={() => void connect()}>{text("Reconnect", "Reconectar")}</Button></Alert> : null}

        {connection.status === "select_calendar" || !connection.calendarId || calendars.length > 0 ? <div className="grid gap-3 sm:grid-cols-[1fr_auto] sm:items-end">
          <Field label={text("Destination calendar", "Agenda de destino")}>
            {calendars.length > 0 ? <Select value={selectedCalendar} onChange={(event) => setSelectedCalendar(event.target.value)}>{calendars.map((calendar) => <option key={calendar.id} value={calendar.id}>{calendar.name}{calendar.primary ? ` — ${text("primary", "principal")}` : ""}</option>)}</Select> : <p className="text-sm text-text-muted">{connection.calendarName ? `${connection.calendarName} (${connection.calendarId})` : text("No calendar selected yet.", "Nenhuma agenda selecionada ainda.")}</p>}
          </Field>
          <div className="flex gap-2">
            <Button disabled={busy === `calendars:${connection.id}`} onClick={() => void loadCalendars(connection.id)}>{calendars.length > 0 ? text("Refresh list", "Atualizar lista") : text("Choose calendar", "Escolher agenda")}</Button>
            {calendars.length > 0 ? <Button disabled={!selectedCalendar || busy === `save:${connection.id}`} onClick={() => void saveCalendar(connection)} variant="primary">{text("Save", "Salvar")}</Button> : null}
          </div>
        </div> : null}

        {connection.status === "connected" ? <div className="space-y-2 text-sm text-text-muted">
          <p>{connection.calendarName ? text(`Publishing to: ${connection.calendarName}`, `Publicando em: ${connection.calendarName}`) : null}</p>
          <p>{connection.lastSyncAt ? text(`Last synchronization: ${new Date(connection.lastSyncAt).toLocaleString()}`, `Última sincronização: ${new Date(connection.lastSyncAt).toLocaleString()}`) : text("Waiting for the first synchronization.", "Aguardando a primeira sincronização.")}</p>
          {connection.lastErrorCode ? <p className="text-amber-700">{text(`Last issue: ${connection.lastErrorCode}`, `Último problema: ${connection.lastErrorCode}`)}</p> : null}
          <div className="flex flex-wrap gap-2 pt-1">
            <Button disabled={busy === "sync"} onClick={() => void syncNow()}>{text("Sync now", "Sincronizar agora")}</Button>
            <Button disabled={busy === `toggle:${connection.id}`} onClick={() => void toggleConnection(connection)}>{connection.enabled ? text("Pause", "Pausar") : text("Resume", "Retomar")}</Button>
            <Button disabled={busy === `disconnect:${connection.id}`} onClick={() => void disconnect(connection)} variant="danger">{text("Disconnect", "Desconectar")}</Button>
          </div>
          <p className="text-xs text-text-muted">{text("Disconnecting removes CRM events from this Google calendar and stops synchronization.", "Desconectar remove os eventos do CRM desta agenda Google e interrompe a sincronização.")}</p>
        </div> : null}
      </div> : null}
    </Card>

    {conflicts.length > 0 ? <Card title={text("Conflicts to review", "Conflitos para revisar")} description={text("The same field changed in the CRM and in Google Calendar. Choose which version to keep.", "O mesmo campo mudou no CRM e no Google Agenda. Escolha qual versão manter.")}>
      <div className="space-y-3">{conflicts.map((conflict) => <div className="rounded-xl border border-amber-200 bg-amber-50 p-3" key={conflict.id}>
        <p className="text-sm font-medium">{text("Fields:", "Campos:")} {conflict.fields.join(", ")}</p>
        <div className="mt-2 flex flex-wrap gap-2">
          <Button size="sm" disabled={busy === `conflict:${conflict.id}`} onClick={() => void resolveConflict(conflict, "crm")}>{text("Keep CRM version", "Manter versão do CRM")}</Button>
          <Button size="sm" disabled={busy === `conflict:${conflict.id}`} onClick={() => void resolveConflict(conflict, "google")}>{text("Keep Google version", "Manter versão do Google")}</Button>
        </div>
      </div>)}</div>
    </Card> : null}

    {!connection && configured ? <EmptyState title={text("No calendar connected", "Nenhuma agenda conectada")} description={text("Connect Google Calendar to receive your scheduled activities and reminders on your phone.", "Conecte o Google Agenda para receber suas atividades agendadas e lembretes no celular.")} /> : null}
  </div>;
}

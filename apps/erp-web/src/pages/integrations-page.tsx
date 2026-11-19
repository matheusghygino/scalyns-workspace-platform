import { getLocale, integrationRequest } from "@scalyns/sdk";
import { Alert, IntegrationHub, PageHeader } from "@scalyns/ui";

export function IntegrationsPage(props: { canManage: boolean; canRead: boolean; workspaceId: string }) {
  if (!props.canRead) return <Alert tone="danger">{getLocale() === "pt-BR" ? "Acesso administrativo necessário para gerenciar integrações." : "Administrator access is required to manage integrations."}</Alert>;
  return <div className="space-y-5">
    <PageHeader eyebrow="Scalyns ERP" title={getLocale() === "pt-BR" ? "Integrações" : "Integrations"} description={getLocale() === "pt-BR" ? "Gerencie as conexões compartilhadas do workspace e libere cada integração apenas para os aplicativos autorizados." : "Manage shared workspace connections and grant each integration only to the authorized applications."} />
    <IntegrationHub canManage={props.canManage} key={props.workspaceId} locale={getLocale()} request={integrationRequest} returnApp="erp" workspaceId={props.workspaceId} />
  </div>;
}

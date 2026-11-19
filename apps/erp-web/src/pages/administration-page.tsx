import { getLocale, workspaceAdminRequest } from "@scalyns/sdk";
import { PageHeader, WorkspaceAdminPanel } from "@scalyns/ui";

type ProductAppKey = "crm" | "erp";

export function AdministrationPage(props: { actorMembershipId: string; apps: Array<{ key: ProductAppKey; label: string }>; canManage: boolean; isOwner: boolean; workspaceId: string }) {
  const pt = getLocale() === "pt-BR";
  return <div className="space-y-5">
    <PageHeader eyebrow="Scalyns ERP" title={pt ? "Administração do workspace" : "Workspace administration"} description={pt ? "Gerencie membros, convites, times, papéis e quais aplicativos cada pessoa pode abrir." : "Manage members, invitations, teams, roles and which applications each person may open."} />
    <WorkspaceAdminPanel actorMembershipId={props.actorMembershipId} availableApps={props.apps} canManage={props.canManage} isOwner={props.isOwner} locale={pt ? "pt-BR" : "en"} onAccessChanged={() => window.location.reload()} request={workspaceAdminRequest} sourceApp="erp" workspaceId={props.workspaceId} />
  </div>;
}

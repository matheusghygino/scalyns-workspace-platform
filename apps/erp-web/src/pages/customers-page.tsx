import { PartyRecordsPage } from "./party-records-page";

export function CustomersPage({ permissions, workspaceId }: { permissions: string[]; workspaceId: string }) {
  return <PartyRecordsPage kind="customer" permissions={permissions} workspaceId={workspaceId} />;
}

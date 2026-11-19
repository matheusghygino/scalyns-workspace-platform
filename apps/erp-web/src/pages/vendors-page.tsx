import { PartyRecordsPage } from "./party-records-page";

export function VendorsPage({ permissions, workspaceId }: { permissions: string[]; workspaceId: string }) {
  return <PartyRecordsPage kind="vendor" permissions={permissions} workspaceId={workspaceId} />;
}

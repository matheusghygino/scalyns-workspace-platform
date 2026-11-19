import { fetchJson, getLocale } from "@scalyns/sdk";
import { AccountConnections } from "@scalyns/ui";

export function AccountConnectionsPage() {
  return <AccountConnections locale={getLocale()} request={fetchJson} />;
}

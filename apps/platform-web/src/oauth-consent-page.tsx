import { fetchJson, getLocale } from "@scalyns/sdk";
import { OAuthConsent } from "@scalyns/ui";

export function OAuthConsentPage() {
  return <OAuthConsent locale={getLocale()} request={fetchJson} />;
}

export interface PublicConfig {
  apiUrl: string;
  platformUrl: string;
  crmUrl: string;
  erpUrl: string;
}

declare global {
  interface Window {
    __SCALYNS_CONFIG__?: Partial<PublicConfig>;
  }
}

/** Public deployment URLs only. An explicit empty value disables a link. */
export function getPublicConfig(key: keyof PublicConfig, fallback?: string): string | undefined {
  const value = typeof window === "undefined" ? undefined : window.__SCALYNS_CONFIG__?.[key];
  return typeof value === "string" ? value : fallback;
}

export interface ApiRequestOptions {
  body?: unknown;
  cache?: RequestCache;
  csrf?: boolean;
  method?: "GET" | "POST" | "DELETE" | "PATCH";
  signal?: AbortSignal;
  workspaceId?: string;
}
export type ApiRequest = (path: string, options?: ApiRequestOptions) => Promise<Response>;

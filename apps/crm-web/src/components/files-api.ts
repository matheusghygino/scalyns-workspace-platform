import { apiBaseUrl } from "@scalyns/sdk";

export type FileEntityType = "lead" | "activity" | "work_request";
export interface FileEntity { workspaceId: string; entityType: FileEntityType; entityId: string }
export interface CrmFile {
  id: string; entityType: FileEntityType; entityId: string; fileName: string; contentType: string; sizeBytes: number;
  checksumSha256: string; createdAt: string; uploadedByMembershipId?: string | null; canPreview: boolean;
}
export interface FileList { files: CrmFile[]; canEdit: boolean; limits: { maxBytes: number; maxFiles: number } }

export const FILE_ACCEPT = ".jpg,.jpeg,.png,.gif,.webp,.pdf,.txt,.csv,.docx,.xlsx,.pptx";
export const CAMERA_ACCEPT = "image/jpeg,image/png,image/webp";

const errorMessages: Record<string, string> = {
  file_too_large: "O arquivo excede o tamanho permitido.",
  file_workspace_quota_exceeded: "O armazenamento privado deste workspace está cheio ou reservado por outros envios.",
  file_entity_count_limit: "Este registro atingiu o limite de anexos.",
  file_workspace_count_limit: "Este workspace atingiu o limite de arquivos.",
  file_type_not_supported: "Formato não suportado. Use JPEG, PNG, GIF, WebP, PDF, TXT, CSV, DOCX, XLSX ou PPTX.",
  file_mime_mismatch: "O formato informado não corresponde ao arquivo. Exporte-o novamente no formato correto.",
  file_signature_mismatch: "O conteúdo do arquivo não corresponde ao formato ou está incompleto.",
  file_image_dimensions_exceeded: "A imagem excede o limite de 40 megapixels. Reduza a resolução antes de enviar.",
  file_empty: "O arquivo está vazio.",
  file_text_must_be_utf8: "Salve o documento de texto como UTF-8 antes de enviar.",
  file_invalid_text: "O documento contém bytes incompatíveis com texto UTF-8.",
  file_active_content_not_supported: "HTML e SVG não são aceitos como anexos.",
  invalid_file_name: "O nome do arquivo é inválido. Renomeie-o antes de enviar.",
  file_upload_interrupted: "O envio foi interrompido. Tente novamente.",
  file_upload_timeout: "O envio demorou mais de 5 minutos. Tente novamente com uma conexão estável.",
  file_upload_reservation_expired: "A reserva do envio expirou. Tente novamente.",
  permission_denied: "Você não tem permissão para esta operação.",
  workspace_access_denied: "Seu acesso a este workspace não está disponível.",
  file_not_found: "O anexo foi removido ou você não tem mais acesso ao registro.",
  file_parent_not_found: "O registro não está mais disponível para você.",
  file_content_not_found: "O conteúdo deste anexo não está disponível.",
  missing_session: "Sua sessão expirou. Entre novamente.",
  invalid_session: "Sua sessão expirou. Entre novamente.",
  file_csrf_unavailable: "Não foi possível validar a sessão. Recarregue a página e tente novamente.",
};

export function fileErrorMessage(error: unknown): string {
  if (error instanceof DOMException && error.name === "AbortError") return "Operação cancelada.";
  const code = error instanceof Error ? error.message : "";
  return errorMessages[code] ?? (code === "Failed to fetch" || code === "file_network_error" ? "Falha de conexão. Verifique sua rede e tente novamente." : "Não foi possível concluir a operação. Tente novamente.");
}

export function validateSelectedFile(file: File, maxBytes: number): string | null {
  const extension = file.name.toLowerCase().match(/\.[^.]+$/)?.[0];
  if (!extension || !FILE_ACCEPT.split(",").includes(extension)) return errorMessages.file_type_not_supported!;
  if (file.size === 0) return errorMessages.file_empty!;
  if (file.size > maxBytes) return `O arquivo excede ${formatFileSize(maxBytes)} por anexo.`;
  return null;
}

export function formatFileSize(bytes: number): string {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KiB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MiB`;
}

function workspaceHeaders(workspaceId: string): Record<string, string> {
  if (!workspaceId) throw new Error("workspace_access_denied");
  return { "x-workspace-id": workspaceId };
}

function parentQuery(entity: FileEntity) {
  return new URLSearchParams({ entityType: entity.entityType, entityId: entity.entityId }).toString();
}

async function readResponse<T>(response: Response): Promise<T> {
  const payload = await response.json().catch(() => ({})) as { error?: string; message?: string };
  if (!response.ok) throw new Error(payload.message ?? payload.error ?? "file_request_failed");
  return payload as T;
}

async function csrfToken(signal: AbortSignal): Promise<string> {
  // Same cookie + CSRF protocol as email uploads, with cancellation support.
  const response = await fetch(`${apiBaseUrl}/auth/csrf`, { credentials: "include", cache: "no-store", signal });
  const payload = await readResponse<{ csrfToken?: string }>(response);
  if (!payload.csrfToken) throw new Error("file_csrf_unavailable");
  return payload.csrfToken;
}

export async function listCrmFiles(entity: FileEntity, signal: AbortSignal): Promise<FileList> {
  const response = await fetch(`${apiBaseUrl}/files?${parentQuery(entity)}`, { credentials: "include", headers: workspaceHeaders(entity.workspaceId), cache: "no-store", signal });
  return readResponse<FileList>(response);
}

export async function uploadCrmFile(entity: FileEntity, file: File, signal: AbortSignal, onProgress: (percent: number) => void): Promise<CrmFile> {
  const token = await csrfToken(signal);
  if (signal.aborted) throw new DOMException("Aborted", "AbortError");
  return new Promise((resolve, reject) => {
    const xhr = new XMLHttpRequest();
    const abort = () => xhr.abort();
    const cleanup = () => signal.removeEventListener("abort", abort);
    xhr.open("POST", `${apiBaseUrl}/files?${parentQuery(entity)}`);
    xhr.withCredentials = true;
    xhr.responseType = "json";
    for (const [header, value] of Object.entries(workspaceHeaders(entity.workspaceId))) xhr.setRequestHeader(header, value);
    xhr.setRequestHeader("x-csrf-token", token);
    xhr.upload.onprogress = (event) => { if (event.lengthComputable) onProgress(Math.min(100, Math.round(100 * event.loaded / event.total))); };
    xhr.onload = () => {
      cleanup();
      const payload = xhr.response as { file?: CrmFile; message?: string; error?: string } | null;
      if (xhr.status >= 200 && xhr.status < 300 && payload?.file) { onProgress(100); resolve(payload.file); }
      else reject(new Error(payload?.message ?? payload?.error ?? "file_request_failed"));
    };
    xhr.onerror = () => { cleanup(); reject(new Error("file_network_error")); };
    xhr.onabort = () => { cleanup(); reject(new DOMException("Aborted", "AbortError")); };
    xhr.ontimeout = () => { cleanup(); reject(new Error("file_upload_timeout")); };
    xhr.timeout = 5 * 60 * 1000 + 15_000;
    signal.addEventListener("abort", abort, { once: true });
    const body = new FormData();
    body.append("file", file, file.name);
    xhr.send(body);
    if (signal.aborted) abort();
  });
}

export async function fetchCrmFileBlob(workspaceId: string, file: CrmFile, signal: AbortSignal, download = false): Promise<Blob> {
  const response = await fetch(`${apiBaseUrl}/files/${encodeURIComponent(file.id)}/content${download ? "?download=1" : ""}`, { credentials: "include", headers: workspaceHeaders(workspaceId), cache: "no-store", signal });
  if (!response.ok) await readResponse(response);
  const blob = await response.blob();
  return new Blob([blob], { type: file.contentType });
}

export async function deleteCrmFile(workspaceId: string, fileId: string, signal: AbortSignal): Promise<void> {
  const token = await csrfToken(signal);
  const response = await fetch(`${apiBaseUrl}/files/${encodeURIComponent(fileId)}`, { credentials: "include", method: "DELETE", headers: { ...workspaceHeaders(workspaceId), "x-csrf-token": token }, signal });
  await readResponse(response);
}

import { useEffect, useId, useRef, useState } from "react";

import { CAMERA_ACCEPT, FILE_ACCEPT, deleteCrmFile, fetchCrmFileBlob, fileErrorMessage, formatFileSize, listCrmFiles, uploadCrmFile, validateSelectedFile, type CrmFile, type FileEntity } from "./files-api";

export interface AttachmentPanelProps extends FileEntity { canEdit?: boolean }
interface UploadItem { id: string; file: File; progress: number; status: "queued" | "uploading" | "error"; error?: string }
interface Preview { file: CrmFile; loading?: boolean; url?: string; text?: string; error?: string }

/** Remounting on the complete identity prevents even one frame of stale data. */
export function AttachmentPanel(props: AttachmentPanelProps) {
  return <AttachmentPanelSession key={`${props.workspaceId}:${props.entityType}:${props.entityId}`} {...props} />;
}

function AttachmentPanelSession(props: AttachmentPanelProps) {
  const headingId = useId();
  const [files, setFiles] = useState<CrmFile[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState("");
  const [canEditParent, setCanEditParent] = useState(false);
  const [limits, setLimits] = useState({ maxBytes: 25 * 1024 * 1024, maxFiles: 50 });
  const [queue, setQueue] = useState<UploadItem[]>([]);
  const [dragging, setDragging] = useState(false);
  const [selectionError, setSelectionError] = useState("");
  const [rowErrors, setRowErrors] = useState<Record<string, string>>({});
  const [rowBusy, setRowBusy] = useState<Record<string, string>>({});
  const [preview, setPreview] = useState<Preview | null>(null);
  const [reload, setReload] = useState(0);
  const alive = useRef(false);
  const controllers = useRef(new Set<AbortController>());
  const uploads = useRef(new Map<string, AbortController>());
  const objectUrls = useRef(new Set<string>());
  const downloadTimers = useRef(new Set<ReturnType<typeof setTimeout>>());
  const previewController = useRef<AbortController | null>(null);
  const previewUrl = useRef<string | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const cameraInput = useRef<HTMLInputElement>(null);
  const canEdit = props.canEdit !== false && canEditParent && !loading && !loadError;

  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
      for (const controller of controllers.current) controller.abort();
      controllers.current.clear();
      for (const url of objectUrls.current) URL.revokeObjectURL(url);
      objectUrls.current.clear();
      for (const timer of downloadTimers.current) clearTimeout(timer);
      downloadTimers.current.clear();
    };
  }, []);

  useEffect(() => {
    const controller = requestController();
    setLoading(true); setLoadError("");
    void listCrmFiles(props, controller.signal).then((result) => {
      if (!alive.current || controller.signal.aborted) return;
      setFiles(result.files); setLimits(result.limits); setCanEditParent(result.canEdit);
    }).catch((error: unknown) => {
      if (alive.current && !controller.signal.aborted) { setLoadError(fileErrorMessage(error)); setFiles([]); setCanEditParent(false); }
    }).finally(() => { controllers.current.delete(controller); if (alive.current && !controller.signal.aborted) setLoading(false); });
    return () => controller.abort();
    // Identity changes remount this session.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [reload]);

  useEffect(() => {
    if (!canEdit) {
      for (const controller of uploads.current.values()) controller.abort();
      return;
    }
    for (const item of queue.filter((item) => item.status === "queued")) {
      if (uploads.current.size >= 2) break;
      if (!uploads.current.has(item.id)) void sendUpload(item);
    }
    // Upload completion updates queue, which schedules the next bounded batch.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [queue, canEdit]);

  function requestController() {
    const controller = new AbortController();
    controllers.current.add(controller);
    return controller;
  }

  function addFiles(selected: File[]) {
    if (!canEdit) return;
    setSelectionError(""); setDragging(false);
    const available = Math.max(0, limits.maxFiles - files.length - queue.length);
    if (selected.length > available) setSelectionError(`É possível adicionar mais ${available} anexo(s) a este registro. Os demais não entraram na fila.`);
    const additions = selected.slice(0, available).map((file) => {
      const error = validateSelectedFile(file, limits.maxBytes);
      return { id: crypto.randomUUID(), file, progress: 0, status: error ? "error" as const : "queued" as const, error: error ?? undefined };
    });
    setQueue((current) => [...current, ...additions]);
  }

  async function sendUpload(item: UploadItem) {
    const controller = requestController();
    uploads.current.set(item.id, controller);
    setQueue((current) => current.map((row) => row.id === item.id ? { ...row, error: undefined, status: "uploading", progress: 0 } : row));
    try {
      const file = await uploadCrmFile(props, item.file, controller.signal, (progress) => {
        if (alive.current && !controller.signal.aborted) setQueue((current) => current.map((row) => row.id === item.id ? { ...row, progress } : row));
      });
      if (!alive.current || controller.signal.aborted) return;
      setFiles((current) => [file, ...current.filter((row) => row.id !== file.id)]);
      setQueue((current) => current.filter((row) => row.id !== item.id));
    } catch (error) {
      if (alive.current) setQueue((current) => current.map((row) => row.id === item.id ? { ...row, status: "error", error: fileErrorMessage(error) } : row));
    } finally {
      uploads.current.delete(item.id); controllers.current.delete(controller);
    }
  }

  function releaseUrl(url: string) { URL.revokeObjectURL(url); objectUrls.current.delete(url); }
  function closePreview() {
    previewController.current?.abort(); previewController.current = null;
    if (previewUrl.current) releaseUrl(previewUrl.current);
    previewUrl.current = null; setPreview(null);
  }

  async function view(file: CrmFile) {
    closePreview(); setPreview({ file, loading: file.canPreview });
    if (!file.canPreview) return;
    const controller = requestController();
    previewController.current = controller;
    try {
      const blob = await fetchCrmFileBlob(props.workspaceId, file, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      if (file.contentType.startsWith("text/")) {
        const text = await blob.slice(0, 200 * 1024).text();
        if (alive.current && !controller.signal.aborted) setPreview({ file, text: text + (blob.size > 200 * 1024 ? "\n\n[Prévia limitada aos primeiros 200 KiB. Baixe para ler tudo.]" : "") });
      } else {
        const url = URL.createObjectURL(blob); objectUrls.current.add(url); previewUrl.current = url;
        setPreview({ file, url });
      }
    } catch (error) { if (alive.current && !controller.signal.aborted) setPreview({ file, error: fileErrorMessage(error) }); }
    finally { controllers.current.delete(controller); }
  }

  async function download(file: CrmFile) {
    const controller = requestController();
    setRowBusy((current) => ({ ...current, [file.id]: "download" }));
    setRowErrors((current) => ({ ...current, [file.id]: "" }));
    try {
      const blob = await fetchCrmFileBlob(props.workspaceId, file, controller.signal, true);
      if (!alive.current || controller.signal.aborted) return;
      const url = URL.createObjectURL(blob); objectUrls.current.add(url);
      const anchor = document.createElement("a");
      anchor.href = url; anchor.download = file.fileName; anchor.rel = "noopener";
      document.body.appendChild(anchor); anchor.click(); anchor.remove();
      const timer = setTimeout(() => { releaseUrl(url); downloadTimers.current.delete(timer); }, 30_000);
      downloadTimers.current.add(timer);
    } catch (error) { if (alive.current && !controller.signal.aborted) setRowErrors((current) => ({ ...current, [file.id]: fileErrorMessage(error) })); }
    finally { controllers.current.delete(controller); if (alive.current) setRowBusy((current) => ({ ...current, [file.id]: "" })); }
  }

  async function remove(file: CrmFile) {
    if (!canEdit || !window.confirm(`Excluir o anexo “${file.fileName}”? O conteúdo privado será removido.`)) return;
    const controller = requestController();
    setRowBusy((current) => ({ ...current, [file.id]: "delete" }));
    setRowErrors((current) => ({ ...current, [file.id]: "" }));
    try {
      await deleteCrmFile(props.workspaceId, file.id, controller.signal);
      if (!alive.current || controller.signal.aborted) return;
      if (preview?.file.id === file.id) closePreview();
      setFiles((current) => current.filter((row) => row.id !== file.id));
    } catch (error) { if (alive.current && !controller.signal.aborted) setRowErrors((current) => ({ ...current, [file.id]: fileErrorMessage(error) })); }
    finally { controllers.current.delete(controller); if (alive.current) setRowBusy((current) => ({ ...current, [file.id]: "" })); }
  }

  const working = queue.some((item) => item.status !== "error") || Object.values(rowBusy).some(Boolean);
  const buttonClass = "min-h-10 rounded-lg border border-surface-border-strong bg-surface-panel px-3 py-2 text-xs font-medium text-text-primary hover:bg-surface-canvas disabled:opacity-50";
  return (
    <section aria-labelledby={headingId} className="min-w-0 space-y-3 rounded-xl border border-surface-border bg-surface-panel p-4">
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div><h3 className="text-sm font-semibold text-text-primary" id={headingId}>Anexos privados <span className="font-normal text-text-muted">({files.length}/{limits.maxFiles})</span></h3><p className="mt-1 text-xs text-text-muted">Disponíveis apenas para quem tem acesso a este registro no workspace.</p></div>
        <button className={buttonClass} disabled={loading || working} type="button" onClick={() => { closePreview(); setReload((value) => value + 1); }}>Atualizar</button>
      </div>
      {loading ? <p className="text-sm text-text-muted" role="status">Carregando anexos…</p> : null}
      {loadError ? <p className="rounded-lg bg-red-50 p-3 text-sm text-red-700" role="alert">{loadError} Use “Atualizar” para tentar novamente.</p> : null}
      {canEdit ? (
        <div className={`rounded-xl border-2 border-dashed p-4 ${dragging ? "border-blue-500 bg-blue-50" : "border-surface-border-strong bg-surface-canvas"}`}
          onDragOver={(event) => { event.preventDefault(); event.stopPropagation(); setDragging(true); }}
          onDragLeave={(event) => { event.preventDefault(); if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false); }}
          onDrop={(event) => { event.preventDefault(); event.stopPropagation(); addFiles(Array.from(event.dataTransfer.files)); }}>
          <p className="text-sm font-medium text-text-primary">Arraste arquivos aqui ou selecione no dispositivo</p>
          <p className="mt-1 text-xs text-text-muted">JPEG, PNG, GIF, WebP, PDF, TXT/CSV UTF-8, DOCX, XLSX e PPTX sem macros. Até {formatFileSize(limits.maxBytes)} por arquivo.</p>
          <div className="mt-3 flex flex-wrap gap-2">
            <button className={buttonClass} disabled={files.length + queue.length >= limits.maxFiles} type="button" onClick={() => fileInput.current?.click()}>Selecionar arquivos</button>
            <button className={buttonClass} disabled={files.length + queue.length >= limits.maxFiles} type="button" onClick={() => cameraInput.current?.click()}>Tirar foto</button>
          </div>
          <input accept={FILE_ACCEPT} aria-label="Selecionar anexos" className="hidden" multiple ref={fileInput} type="file" onChange={(event) => { addFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ""; }} />
          <input accept={CAMERA_ACCEPT} aria-label="Capturar foto para anexo" capture="environment" className="hidden" ref={cameraInput} type="file" onChange={(event) => { addFiles(Array.from(event.currentTarget.files ?? [])); event.currentTarget.value = ""; }} />
          <p className="mt-2 text-xs text-text-muted">Câmera: JPEG, PNG ou WebP. Se o aparelho gerar HEIC/HEIF, exporte a foto como JPEG antes de anexar. SVG e HTML não são aceitos.</p>
        </div>
      ) : !loading && !loadError ? <p className="text-xs text-text-muted">Acesso somente para leitura dos anexos.</p> : null}
      {selectionError ? <p className="text-sm text-red-700" role="alert">{selectionError}</p> : null}
      {queue.length ? <ul aria-label="Fila de envio" className="space-y-2">{queue.map((item) => (
        <li className="rounded-lg border border-surface-border p-3" key={item.id}>
          <div className="flex items-start gap-2"><div className="min-w-0 flex-1"><p className="break-all text-sm font-medium text-text-primary">{item.file.name}</p><p className="text-xs text-text-muted">{formatFileSize(item.file.size)} · {item.status === "queued" ? "Na fila" : item.status === "uploading" ? item.progress === 100 ? "Validando e salvando…" : `Enviando ${item.progress}%` : "Envio não concluído"}</p></div>
            {item.status === "error" && canEdit ? <button className={buttonClass} type="button" onClick={() => {
              const error = validateSelectedFile(item.file, limits.maxBytes);
              setQueue((current) => current.map((row) => row.id === item.id ? { ...row, status: error ? "error" : "queued", error: error ?? undefined, progress: 0 } : row));
            }}>Tentar novamente</button> : null}
            <button aria-label={`Cancelar envio de ${item.file.name}`} className={buttonClass} type="button" onClick={() => { uploads.current.get(item.id)?.abort(); setQueue((current) => current.filter((row) => row.id !== item.id)); }}>×</button>
          </div>
          {item.status === "uploading" ? <progress aria-label={`Progresso de ${item.file.name}`} className="mt-2 h-2 w-full" max={100} value={item.progress} /> : null}
          {item.error ? <p className="mt-2 text-xs text-red-700" role="alert">{item.error}</p> : null}
        </li>
      ))}</ul> : null}
      {!loading && !loadError && !files.length ? <p className="py-3 text-sm text-text-muted">Nenhum anexo neste registro.</p> : null}
      <ul aria-label="Anexos deste registro" className="space-y-2">{files.map((file) => (
        <li className="rounded-lg border border-surface-border p-3" key={file.id}>
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div className="min-w-0 flex-1"><p className="break-all text-sm font-medium text-text-primary">{file.fileName}</p><p className="mt-1 text-xs text-text-muted">{formatFileSize(file.sizeBytes)} · {new Date(file.createdAt).toLocaleString()}</p></div>
            <div className="flex flex-wrap gap-2"><button className={buttonClass} disabled={!!rowBusy[file.id]} type="button" onClick={() => void view(file)}>{file.canPreview ? "Visualizar" : "Detalhes"}</button><button className={buttonClass} disabled={!!rowBusy[file.id]} type="button" onClick={() => void download(file)}>{rowBusy[file.id] === "download" ? "Baixando…" : "Baixar"}</button>{canEdit ? <button className={`${buttonClass} text-red-700`} disabled={!!rowBusy[file.id]} type="button" onClick={() => void remove(file)}>{rowBusy[file.id] === "delete" ? "Excluindo…" : "Excluir"}</button> : null}</div>
          </div>
          {rowErrors[file.id] ? <p className="mt-2 text-xs text-red-700" role="alert">{rowErrors[file.id]} Tente a ação novamente.</p> : null}
        </li>
      ))}</ul>
      {preview ? (
        <div aria-label={`Visualização de ${preview.file.fileName}`} className="space-y-3 rounded-xl border border-blue-200 bg-surface-canvas p-3">
          <div className="flex items-start justify-between gap-2"><div className="min-w-0"><p className="break-all text-sm font-semibold text-text-primary">{preview.file.fileName}</p><p className="break-all text-xs text-text-muted">{preview.file.contentType} · {formatFileSize(preview.file.sizeBytes)}</p></div><button className={buttonClass} type="button" onClick={closePreview}>Fechar prévia</button></div>
          {preview.loading ? <p className="text-sm text-text-muted" role="status">Obtendo conteúdo privado…</p> : null}
          {preview.error ? <div role="alert"><p className="text-sm text-red-700">{preview.error}</p><button className={`${buttonClass} mt-2`} type="button" onClick={() => void view(preview.file)}>Tentar novamente</button></div> : null}
          {preview.url && preview.file.contentType.startsWith("image/") ? <img alt={preview.file.fileName} className="mx-auto max-h-[60dvh] max-w-full rounded-lg object-contain" src={preview.url} /> : null}
          {preview.url && preview.file.contentType === "application/pdf" ? <><iframe className="h-[60dvh] w-full rounded-lg bg-surface-panel" referrerPolicy="no-referrer" sandbox="" src={preview.url} title={preview.file.fileName} /><p className="text-xs text-text-muted">Se o navegador não exibir o PDF, use “Baixar”.</p></> : null}
          {preview.text !== undefined ? <pre className="max-h-96 overflow-auto whitespace-pre-wrap break-words rounded-lg bg-surface-panel p-3 text-xs text-text-primary">{preview.text}</pre> : null}
          {!preview.file.canPreview ? <p className="text-sm text-text-muted">Este documento não tem prévia no navegador. Use “Baixar” para abri-lo no aplicativo apropriado.</p> : null}
        </div>
      ) : null}
    </section>
  );
}

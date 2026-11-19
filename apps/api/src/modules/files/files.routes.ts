import { requireWorkspace } from "../../shared/http/middleware.js";
import type { Router } from "../../shared/http/router.js";
import { deleteFile, listFiles, sendFileContent, uploadFile } from "./files.service.js";
import { fileIdSchema, fileParentSchema } from "./files.validation.js";

export function registerFileRoutes(router: Router): void {
  router.add("GET", "/files", async (context) => {
    await requireWorkspace(context);
    return listFiles(context, fileParentSchema.parse(Object.fromEntries(context.url.searchParams)));
  });

  router.add("POST", "/files", async (context) => {
    // Includes the existing CSRF check, deliberately before Busboy reads the body.
    await requireWorkspace(context);
    return uploadFile(context, fileParentSchema.parse(Object.fromEntries(context.url.searchParams)));
  });

  router.add("GET", "/files/:id/content", async (context) => {
    await requireWorkspace(context);
    return sendFileContent(context, fileIdSchema.parse(context.params.id));
  });

  router.add("DELETE", "/files/:id", async (context) => {
    await requireWorkspace(context);
    return deleteFile(context, fileIdSchema.parse(context.params.id));
  });
}

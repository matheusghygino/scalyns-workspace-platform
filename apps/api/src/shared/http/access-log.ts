/** Only route-shaped paths belong in access logs. Query strings and credential path segments do not. */
export function accessLogPath(url: string): string {
  const path = new URL(url, "http://localhost").pathname;
  return path.replace(/(\/invitations\/)[^/]+/g, "$1:redacted")
    .replace(/(\/oauth\/(?:interaction|auth|authorize)\/)[^/]+/g, "$1:redacted");
}

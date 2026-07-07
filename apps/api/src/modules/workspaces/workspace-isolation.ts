import { forbidden } from "../../shared/http/errors.js";

export function assertRouteWorkspaceMatchesCurrent(routeWorkspaceId: string, currentWorkspaceId: string): void {
  if (routeWorkspaceId !== currentWorkspaceId) {
    throw forbidden("workspace_route_mismatch");
  }
}

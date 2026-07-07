export function hasPermission(permissionKeys: readonly string[], requiredPermission: string): boolean {
  return permissionKeys.includes(requiredPermission);
}

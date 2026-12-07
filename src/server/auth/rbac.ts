import type { WorkspacePermission, WorkspaceRole } from '../../shared/types.ts';

export const ROLE_PERMISSIONS: Record<WorkspaceRole, readonly WorkspacePermission[]> = {
  viewer: ['view'],
  operator: ['view', 'chat', 'run_tools'],
  admin: ['view', 'chat', 'run_tools', 'approve_tier3', 'manage_members'],
  owner: ['view', 'chat', 'run_tools', 'approve_tier3', 'manage_members', 'manage_billing'],
};

/** Returns true when a workspace role holds the requested permission. */
export function hasPermission(role: WorkspaceRole, permission: WorkspacePermission): boolean {
  return ROLE_PERMISSIONS[role].includes(permission);
}

/** Lists permissions granted to a workspace role. */
export function permissionsForRole(role: WorkspaceRole): WorkspacePermission[] {
  return [...ROLE_PERMISSIONS[role]];
}

export const ROLES = ['viewer', 'editor', 'owner'] as const;
export type Role = (typeof ROLES)[number];

/** Higher number = more rights. Used to compare a member's role with a required minimum. */
export const ROLE_RANK: Record<Role, number> = { viewer: 1, editor: 2, owner: 3 };

export function hasRole(actual: Role | null | undefined, minRole: Role): boolean {
  if (!actual) return false;
  return ROLE_RANK[actual] >= ROLE_RANK[minRole];
}

export function canEdit(role: Role | null | undefined): boolean {
  return hasRole(role, 'editor');
}

import type { GroupRole } from '@gnm/api-client';

export const roleLabel: Record<GroupRole, string> = {
  owner: 'Owner',
  admin: 'Admin',
  member: 'Member',
};

export function RoleChip({ role }: { role: GroupRole }) {
  return <span className="chip role">{roleLabel[role]}</span>;
}

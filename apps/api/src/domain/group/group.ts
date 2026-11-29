import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import type { UserId } from '../user/user.js';

export type GroupId = string;
export type GroupRole = 'owner' | 'admin' | 'member';

/** Must match `GroupName.yaml` and `GroupDescription.yaml` in the API spec. */
export const GROUP_NAME_MAX = 60;
export const GROUP_DESCRIPTION_MAX = 500;

export interface Membership {
  userId: UserId;
  role: GroupRole;
  joinedAt: Date;
}

export interface GroupProps {
  id: GroupId;
  name: string;
  description: string | null;
  members: Membership[];
  createdAt: Date;
  updatedAt: Date;
  archivedAt: Date | null;
  /** Optimistic-concurrency version, managed by the repository. Exposed as the ETag. */
  version: number;
}

export interface CreateGroupInput {
  id: GroupId;
  name: string;
  description?: string | null;
  ownerId: UserId;
  now: Date;
}

function parseName(value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0 || trimmed.length > GROUP_NAME_MAX) {
    throw new DomainValidationError(
      'INVALID_GROUP_NAME',
      `Group names are 1–${GROUP_NAME_MAX} characters.`,
      'name',
    );
  }
  return trimmed;
}

function parseDescription(value: string | null | undefined): string | null {
  const trimmed = value?.trim() ?? '';
  if (trimmed.length > GROUP_DESCRIPTION_MAX) {
    throw new DomainValidationError(
      'INVALID_GROUP_DESCRIPTION',
      `Descriptions are at most ${GROUP_DESCRIPTION_MAX} characters.`,
      'description',
    );
  }
  return trimmed.length === 0 ? null : trimmed;
}

const ROLE_ORDER: Record<GroupRole, number> = { owner: 0, admin: 1, member: 2 };

/**
 * The Group aggregate: a group and its memberships.
 *
 * Invariant (BR-7): exactly one owner at all times. Ownership only moves through
 * `transferOwnership`, and the owner cannot be removed.
 *
 * Who may call which method (the role table in feature doc §4.4.2) is checked by
 * application policies before these methods run; the aggregate guards its own state.
 */
export class Group {
  private constructor(private props: GroupProps) {}

  static create(input: CreateGroupInput): Group {
    return new Group({
      id: input.id,
      name: parseName(input.name),
      description: parseDescription(input.description),
      members: [{ userId: input.ownerId, role: 'owner', joinedAt: input.now }],
      createdAt: input.now,
      updatedAt: input.now,
      archivedAt: null,
      version: 0,
    });
  }

  static rehydrate(props: GroupProps): Group {
    return new Group({ ...props, members: props.members.map((m) => ({ ...m })) });
  }

  get id(): GroupId {
    return this.props.id;
  }
  get name(): string {
    return this.props.name;
  }
  get description(): string | null {
    return this.props.description;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get updatedAt(): Date {
    return this.props.updatedAt;
  }
  get archivedAt(): Date | null {
    return this.props.archivedAt;
  }
  get version(): number {
    return this.props.version;
  }
  get memberCount(): number {
    return this.props.members.length;
  }
  get ownerId(): UserId {
    return this.props.members.find((m) => m.role === 'owner')!.userId;
  }

  /** Members sorted owner, admins, members (ties keep join order). */
  get members(): readonly Readonly<Membership>[] {
    return [...this.props.members].sort(
      (a, b) =>
        ROLE_ORDER[a.role] - ROLE_ORDER[b.role] || a.joinedAt.getTime() - b.joinedAt.getTime(),
    );
  }

  membership(userId: UserId): Readonly<Membership> | null {
    return this.props.members.find((m) => m.userId === userId) ?? null;
  }

  roleOf(userId: UserId): GroupRole | null {
    return this.membership(userId)?.role ?? null;
  }

  isMember(userId: UserId): boolean {
    return this.membership(userId) !== null;
  }

  edit(changes: { name?: string; description?: string | null }, now: Date): void {
    if (changes.name !== undefined) this.props.name = parseName(changes.name);
    if (changes.description !== undefined)
      this.props.description = parseDescription(changes.description);
    this.touch(now);
  }

  addMember(userId: UserId, now: Date): void {
    if (this.isMember(userId)) {
      throw new DomainRuleError('ALREADY_MEMBER', 'That user is already in this group.');
    }
    this.props.members.push({ userId, role: 'member', joinedAt: now });
    this.touch(now);
  }

  changeRole(userId: UserId, role: Exclude<GroupRole, 'owner'>, now: Date): void {
    const member = this.requireMember(userId);
    if (member.role === 'owner') {
      throw new DomainRuleError(
        'OWNER_ROLE_FIXED',
        "The owner's role can't be changed. Transfer ownership instead.",
      );
    }
    if (member.role === role) return;
    member.role = role;
    this.touch(now);
  }

  /** Remove a member, or let a member leave. The owner must transfer ownership first (BR-7). */
  removeMember(userId: UserId, now: Date): void {
    const member = this.requireMember(userId);
    if (member.role === 'owner') {
      throw new DomainRuleError(
        'OWNER_CANNOT_LEAVE',
        'The owner must transfer ownership before leaving the group.',
      );
    }
    this.props.members = this.props.members.filter((m) => m.userId !== userId);
    this.touch(now);
  }

  /** The new owner must be a member. The previous owner stays on as an admin. */
  transferOwnership(newOwnerId: UserId, now: Date): void {
    const next = this.requireMember(newOwnerId);
    if (next.role === 'owner') {
      throw new DomainRuleError('ALREADY_OWNER', 'That member already owns the group.');
    }
    this.requireMember(this.ownerId).role = 'admin';
    next.role = 'owner';
    this.touch(now);
  }

  archive(now: Date): void {
    if (this.props.archivedAt) return;
    this.props.archivedAt = now;
    this.touch(now);
  }

  /** Called by the repository after a successful save. */
  markSaved(version: number): void {
    this.props.version = version;
  }

  toProps(): Readonly<GroupProps> {
    return { ...this.props, members: this.props.members.map((m) => ({ ...m })) };
  }

  private requireMember(userId: UserId): Membership {
    const member = this.props.members.find((m) => m.userId === userId);
    if (!member) {
      // Use cases check membership first and answer 404; reaching this is a programming error.
      throw new DomainRuleError('MEMBER_NOT_FOUND', 'That user is not in this group.');
    }
    return member;
  }

  private touch(now: Date): void {
    this.props.updatedAt = now;
  }
}

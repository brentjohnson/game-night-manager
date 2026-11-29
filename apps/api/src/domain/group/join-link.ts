import { DomainRuleError, DomainValidationError } from '../shared/errors.js';
import type { UserId } from '../user/user.js';
import type { GroupId } from './group.js';

export type JoinLinkStatus = 'active' | 'expired' | 'exhausted' | 'revoked';

/** Must match `CreateJoinLinkRequest.yaml` in the API spec. */
export const JOIN_LINK_MAX_USES_LIMIT = 1000;

export interface JoinLinkProps {
  id: string;
  groupId: GroupId;
  /** SHA-256 of the URL token. The token itself is never stored (BR-8). */
  tokenHash: string;
  /** SHA-256 of the normalized short code. */
  codeHash: string;
  createdById: UserId;
  createdAt: Date;
  expiresAt: Date | null;
  maxUses: number | null;
  useCount: number;
  revokedAt: Date | null;
}

export interface CreateJoinLinkInput {
  id: string;
  groupId: GroupId;
  tokenHash: string;
  codeHash: string;
  createdById: UserId;
  expiresAt?: Date | null;
  maxUses?: number | null;
  now: Date;
}

/** A shareable way into a group. Expired, revoked or used-up links are rejected (BR-8). */
export class JoinLink {
  private constructor(private props: JoinLinkProps) {}

  static create(input: CreateJoinLinkInput): JoinLink {
    const expiresAt = input.expiresAt ?? null;
    const maxUses = input.maxUses ?? null;
    if (expiresAt && expiresAt.getTime() <= input.now.getTime()) {
      throw new DomainValidationError(
        'INVALID_JOIN_LINK_EXPIRY',
        'The expiry time must be in the future.',
        'expiresAt',
      );
    }
    if (
      maxUses !== null &&
      (!Number.isInteger(maxUses) || maxUses < 1 || maxUses > JOIN_LINK_MAX_USES_LIMIT)
    ) {
      throw new DomainValidationError(
        'INVALID_JOIN_LINK_MAX_USES',
        `Maximum uses must be a whole number from 1 to ${JOIN_LINK_MAX_USES_LIMIT}.`,
        'maxUses',
      );
    }
    return new JoinLink({
      id: input.id,
      groupId: input.groupId,
      tokenHash: input.tokenHash,
      codeHash: input.codeHash,
      createdById: input.createdById,
      createdAt: input.now,
      expiresAt,
      maxUses,
      useCount: 0,
      revokedAt: null,
    });
  }

  static rehydrate(props: JoinLinkProps): JoinLink {
    return new JoinLink({ ...props });
  }

  get id(): string {
    return this.props.id;
  }
  get groupId(): GroupId {
    return this.props.groupId;
  }
  get createdById(): UserId {
    return this.props.createdById;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }
  get expiresAt(): Date | null {
    return this.props.expiresAt;
  }
  get maxUses(): number | null {
    return this.props.maxUses;
  }
  get useCount(): number {
    return this.props.useCount;
  }
  get revokedAt(): Date | null {
    return this.props.revokedAt;
  }

  statusAt(now: Date): JoinLinkStatus {
    if (this.props.revokedAt) return 'revoked';
    if (this.props.expiresAt && this.props.expiresAt.getTime() <= now.getTime()) return 'expired';
    if (this.props.maxUses !== null && this.props.useCount >= this.props.maxUses)
      return 'exhausted';
    return 'active';
  }

  assertUsable(now: Date): void {
    switch (this.statusAt(now)) {
      case 'revoked':
        throw new DomainRuleError('JOIN_LINK_REVOKED', 'This join link has been turned off.');
      case 'expired':
        throw new DomainRuleError('JOIN_LINK_EXPIRED', 'This join link has expired.');
      case 'exhausted':
        throw new DomainRuleError('JOIN_LINK_EXHAUSTED', 'This join link has been used up.');
      case 'active':
        return;
    }
  }

  recordUse(now: Date): void {
    this.assertUsable(now);
    this.props.useCount += 1;
  }

  revoke(now: Date): void {
    this.props.revokedAt ??= now;
  }

  toProps(): Readonly<JoinLinkProps> {
    return { ...this.props };
  }
}

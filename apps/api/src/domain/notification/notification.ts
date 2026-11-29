import type { UserId } from '../user/user.js';

export type NotificationType =
  | 'group_invite'
  | 'member_joined'
  | 'event_invite'
  | 'date_confirmed'
  | 'voting_opened'
  | 'games_decided'
  | 'event_cancelled';

/** A snapshot of what happened, so a notification reads the same even if things change later. */
export interface NotificationPayload {
  actorName: string | null;
  groupId: string;
  groupName: string;
  eventId: string | null;
  eventTitle: string | null;
  startsAt: string | null;
  timeZone: string | null;
  gameNames: string[];
}

export interface NotificationProps {
  id: string;
  userId: UserId;
  type: NotificationType;
  payload: NotificationPayload;
  readAt: Date | null;
  createdAt: Date;
}

/** One in-app notification for one user. Written once; only its read state changes. */
export class Notification {
  private constructor(private readonly props: NotificationProps) {}

  static create(input: Omit<NotificationProps, 'readAt'>): Notification {
    return new Notification({ ...input, payload: { ...input.payload }, readAt: null });
  }

  static rehydrate(props: NotificationProps): Notification {
    return new Notification({ ...props, payload: { ...props.payload } });
  }

  get id(): string {
    return this.props.id;
  }
  get userId(): UserId {
    return this.props.userId;
  }
  get type(): NotificationType {
    return this.props.type;
  }
  get payload(): Readonly<NotificationPayload> {
    return this.props.payload;
  }
  get readAt(): Date | null {
    return this.props.readAt;
  }
  get createdAt(): Date {
    return this.props.createdAt;
  }

  toProps(): NotificationProps {
    return { ...this.props, payload: { ...this.props.payload } };
  }
}

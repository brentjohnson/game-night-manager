import type { AppNotification } from '@gnm/api-client';
import { useEffect, useId, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { useMarkNotificationsRead, useNotifications } from '../api/notifications';
import { notificationLink, notificationText, timeAgo } from '../notification-text';

/** The bell in the app bar: unread badge, and a panel listing recent notifications. */
export function NotificationBell({ timeZone }: { timeZone: string }) {
  const [open, setOpen] = useState(false);
  const panelId = useId();
  const wrapper = useRef<HTMLDivElement>(null);
  const notifications = useNotifications();
  const markRead = useMarkNotificationsRead();
  const navigate = useNavigate();
  const unread = notifications.data?.unreadCount ?? 0;

  // Close on outside click or Escape.
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => {
      if (!wrapper.current?.contains(e.target as Node)) setOpen(false);
    };
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false);
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey);
    return () => {
      document.removeEventListener('mousedown', onDown);
      document.removeEventListener('keydown', onKey);
    };
  }, [open]);

  function openNotification(n: AppNotification) {
    if (!n.readAt) markRead.mutate([n.id]);
    setOpen(false);
    navigate(notificationLink(n));
  }

  return (
    <div className="bell-wrap" ref={wrapper}>
      <button
        type="button"
        className="bell"
        aria-expanded={open}
        aria-controls={panelId}
        aria-label={unread ? `Notifications, ${unread} unread` : 'Notifications'}
        onClick={() => setOpen((o) => !o)}
      >
        <svg viewBox="0 0 24 24" aria-hidden="true">
          <path d="M12 2a6 6 0 0 1 6 6v4l2 3v2H4v-2l2-3V8a6 6 0 0 1 6-6zm-2.5 17h5a2.5 2.5 0 0 1-5 0z" />
        </svg>
        {unread > 0 && <b>{unread > 99 ? '99+' : unread}</b>}
      </button>
      {open && (
        <div id={panelId} className="bell-panel tile" role="region" aria-label="Notifications">
          <div className="row between">
            <h2 className="small">Notifications</h2>
            {unread > 0 && (
              <button
                type="button"
                className="link-btn left"
                disabled={markRead.isPending}
                onClick={() => markRead.mutate('all')}
              >
                Mark all read
              </button>
            )}
          </div>
          {notifications.isPending && <p className="small muted">Loading…</p>}
          {notifications.data?.items.length === 0 && (
            <p className="small muted">Nothing yet. Invites and game night news show up here.</p>
          )}
          <ul className="note-list">
            {notifications.data?.items.map((n) => (
              <li key={n.id}>
                <button
                  type="button"
                  className={n.readAt ? 'note' : 'note unread'}
                  onClick={() => openNotification(n)}
                >
                  <span>{notificationText(n, timeZone)}</span>
                  <span className="small muted">
                    {n.groupName} · {timeAgo(n.createdAt)}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

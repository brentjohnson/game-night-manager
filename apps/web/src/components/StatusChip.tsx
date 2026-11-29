import type { EventStatus } from '@gnm/api-client';

const LABELS: Record<EventStatus, { text: string; className: string }> = {
  draft: { text: 'Draft', className: 'chip' },
  date_polling: { text: 'Picking a date', className: 'chip poll' },
  scheduled: { text: 'Scheduled', className: 'chip sched' },
  completed: { text: 'Played', className: 'chip' },
  cancelled: { text: 'Cancelled', className: 'chip warn' },
};

export function StatusChip({ status }: { status: EventStatus }) {
  const { text, className } = LABELS[status];
  return <span className={className}>{text}</span>;
}

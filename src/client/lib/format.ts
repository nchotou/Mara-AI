const SECOND_MS = 1000;
const DAY_MS = 24 * 60 * 60 * SECOND_MS;

/** 65_000 → "1:05"; an hour or more → "1:02:03". */
export function formatDuration(ms: number): string {
  const totalSeconds = Math.max(0, Math.floor(ms / SECOND_MS));
  const hours = Math.floor(totalSeconds / 3600);
  const minutes = Math.floor((totalSeconds % 3600) / 60);
  const seconds = String(totalSeconds % 60).padStart(2, '0');
  return hours > 0 ? `${hours}:${String(minutes).padStart(2, '0')}:${seconds}` : `${minutes}:${seconds}`;
}

function startOfDay(timestamp: number): number {
  const date = new Date(timestamp);
  return new Date(date.getFullYear(), date.getMonth(), date.getDate()).getTime();
}

/** "Today, 3:42 PM", "Yesterday, 9:05 AM", or "Dec 3, 2026, 9:05 AM". */
export function formatWhen(timestamp: number, now: number, locale?: string): string {
  const time = new Intl.DateTimeFormat(locale, { hour: 'numeric', minute: '2-digit' }).format(timestamp);
  const daysAgo = Math.round((startOfDay(now) - startOfDay(timestamp)) / DAY_MS);
  if (daysAgo === 0) return `Today, ${time}`;
  if (daysAgo === 1) return `Yesterday, ${time}`;
  const sameYear = new Date(timestamp).getFullYear() === new Date(now).getFullYear();
  const day = new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', ...(sameYear ? {} : { year: 'numeric' }) }).format(timestamp);
  return `${day}, ${time}`;
}

export function pluralize(count: number, singular: string, plural: string = `${singular}s`): string {
  return `${count} ${count === 1 ? singular : plural}`;
}

const ERROR_COPY: ReadonlyMap<string, string> = new Map(Object.entries({
  network: 'Can’t reach Tandem. Check your connection, then try again.',
  rate_limited: 'That was a lot at once. Give it a few seconds, then try again.',
  over_budget: 'Tandem has given all the replies it is set to give this hour. Try again later.',
  not_shared: 'This conversation is private.',
  ended: 'This call has already ended.',
  full: 'This conversation has reached its length limit. Start a new one to keep talking.',
  busy: 'Still finishing the last reply. Try again in a moment.',
  reply_failed: 'The reply didn’t come through. Say that again?',
  no_reply: 'The reply didn’t come through. Say that again?',
  unauthorized: 'Those credentials did not match an account.',
  forbidden: 'Your workspace role does not allow that action.',
  quota_exceeded: 'Monthly plan quota reached. Upgrade your plan in Workspace & Billing to continue.',
  kill_switch_active: 'Emergency kill switch is active. Reset it before resuming autonomous actions.',
  confirmation_required: 'Type CONFIRM to approve this Tier 3 critical action.',
  conflict: 'That record already exists or is no longer pending.',
}));

const GENERIC_ERROR = 'Something went wrong on our side. Try again.';

/** Plain-language copy for an API error code. */
export function errorCopy(code: string | null | undefined): string {
  return (code && ERROR_COPY.get(code)) || GENERIC_ERROR;
}

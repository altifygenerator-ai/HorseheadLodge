import snapshot from '../../../knowledge/published-event-dates.json';
import { zone } from './operations';

const dateKey = new Intl.DateTimeFormat('sv-SE', {
  timeZone: zone, year: 'numeric', month: '2-digit', day: '2-digit',
});

export const publishedCalendar = snapshot;

export function upcomingPublishedWindows(now = new Date()) {
  const today = dateKey.format(now);
  return snapshot.windows.filter(window => window.start >= today);
}

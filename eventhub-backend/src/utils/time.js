// All event times are "local wall-clock" times in the app time zone, stored as
// `timestamp without time zone` and exchanged as "YYYY-MM-DDTHH:mm:ss".
// Strings in that format sort correctly, so they can be compared with < and >.

const LOCAL_DATE_TIME = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})(?::(\d{2})(?:\.\d+)?)?$/;

const formatters = new Map();
function formatterFor(timeZone) {
  if (!formatters.has(timeZone)) {
    formatters.set(
      timeZone,
      new Intl.DateTimeFormat('en-CA', {
        timeZone,
        year: 'numeric',
        month: '2-digit',
        day: '2-digit',
        hour: '2-digit',
        minute: '2-digit',
        second: '2-digit',
        hourCycle: 'h23',
      }),
    );
  }
  return formatters.get(timeZone);
}

/** Current time in `timeZone` as "YYYY-MM-DDTHH:mm:ss". */
export function nowLocal(timeZone, date = new Date()) {
  const parts = Object.fromEntries(
    formatterFor(timeZone).formatToParts(date).map((p) => [p.type, p.value]),
  );
  return `${parts.year}-${parts.month}-${parts.day}T${parts.hour}:${parts.minute}:${parts.second}`;
}

/** Normalizes "YYYY-MM-DDTHH:mm[:ss[.SSS]]" to "YYYY-MM-DDTHH:mm:ss", or returns null if invalid. */
export function normalizeLocalDateTime(value) {
  if (typeof value !== 'string') return null;
  const m = LOCAL_DATE_TIME.exec(value.trim());
  if (!m) return null;
  const [, y, mo, d, h, mi, s = '00'] = m;
  const date = new Date(Date.UTC(+y, +mo - 1, +d, +h, +mi, +s));
  // Reject impossible dates such as 2026-02-31 or 25:00.
  if (
    date.getUTCFullYear() !== +y ||
    date.getUTCMonth() !== +mo - 1 ||
    date.getUTCDate() !== +d ||
    date.getUTCHours() !== +h ||
    date.getUTCMinutes() !== +mi ||
    date.getUTCSeconds() !== +s
  ) {
    return null;
  }
  return `${y}-${mo}-${d}T${h}:${mi}:${s}`;
}

/** Adds minutes to a "YYYY-MM-DDTHH:mm:ss" value (pure calendar math, no time zone). */
export function addMinutes(localDateTime, minutes) {
  const [datePart, timePart] = localDateTime.split('T');
  const [y, mo, d] = datePart.split('-').map(Number);
  const [h, mi, s] = timePart.split(':').map(Number);
  const date = new Date(Date.UTC(y, mo - 1, d, h, mi + minutes, s));
  return date.toISOString().slice(0, 19);
}

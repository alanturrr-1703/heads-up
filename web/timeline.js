// Places one day's stops on a shared time axis. A stop you must leave for before the last one ends drops a row.
const HOUR = 3_600_000;

export const dayKey = when => new Date(when).toLocaleDateString('en-CA', { timeZone: 'America/Los_Angeles' });

export function layoutDay(events) {
  const spans = events.map(event => {
    const start = Date.parse(event.start);
    const end = Date.parse(event.end) > start ? Date.parse(event.end) : start + HOUR;
    return { event, start, end, from: Math.min(Date.parse(event.leaveBy) || start, start) };
  }).sort((a, b) => a.from - b.from);
  const first = Math.floor(Math.min(...spans.map(s => s.from)) / HOUR) * HOUR;
  const total = Math.max(Math.ceil(Math.max(...spans.map(s => s.end)) / HOUR) * HOUR - first, 4 * HOUR);
  const percent = time => ((time - first) / total) * 100;
  const rows = [];
  const blocks = spans.map(({ event, start, end, from }) => {
    let row = rows.findIndex(free => free <= from);
    if (row < 0) row = rows.push(0) - 1;
    rows[row] = end;
    return { event, row, left: percent(start), width: percent(end) - percent(start), travelFrom: percent(from) };
  });
  const step = total > 8 * HOUR ? 2 * HOUR : HOUR;
  const ticks = [];
  for (let time = first; time < first + total; time += step) ticks.push({ time, left: percent(time) });
  return { blocks, ticks, rows: rows.length, first, total };
}

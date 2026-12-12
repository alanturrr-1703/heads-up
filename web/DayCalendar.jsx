import { useEffect, useState } from 'react';
import './calendar.css';
import { dayKey, layoutDay } from './timeline.js';

const zone = 'America/Los_Angeles';
const clock = time => new Date(time).toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric', minute: '2-digit' });
// Inside a block the day and hour axis already say which half of the day it is.
const short = time => clock(time).replace(/\s?[AP]M$/, '');
const hour = time => new Date(time).toLocaleTimeString('en-US', { timeZone: zone, hour: 'numeric' });
const level = event => (event.clash ? 3 : Math.max(0, ...(event.reasons ?? []).map(r => r.level ?? 0)));
const WORDS = { 1: 'Worth knowing', 2: 'Important', 3: 'Critical' };

function dayLabel(key) {
  if (key === dayKey(Date.now())) return 'Today';
  if (key === dayKey(Date.now() + 86_400_000)) return 'Tomorrow';
  return new Date(`${key}T12:00:00`).toLocaleDateString('en-US', { weekday: 'short', month: 'short', day: 'numeric' });
}

/** The person's days at a glance. Picking a stop moves the countdown, map and Pip to it. */
export function DayCalendar({ events, picked, onPick, now }) {
  const [day, setDay] = useState();
  // Follow the stop on screen, so choosing it elsewhere moves the calendar too.
  useEffect(() => { if (picked) setDay(dayKey(picked.start)); }, [picked?.start]);
  if (!events.length) return null;
  const days = [...new Set(events.map(e => dayKey(e.start)))].sort();
  const shown = days.includes(day) ? day : days[0];
  const { blocks, ticks, rows, first, total } = layoutDay(events.filter(e => dayKey(e.start) === shown));
  const nowAt = ((now - first) / total) * 100;
  return <section className="daycal" aria-label="Your calendar">
    <div className="daycal-days" role="group" aria-label="Day">
      {days.map(key => <button key={key} type="button" aria-pressed={key === shown} onClick={() => setDay(key)}>
        {dayLabel(key)} <span>{events.filter(e => dayKey(e.start) === key).length}</span>
      </button>)}
    </div>
    <div className="daycal-track" style={{ '--rows': rows }}>
      {ticks.map(t => <span key={t.time} className="tick" style={{ left: `${t.left}%` }} aria-hidden="true">{hour(t.time)}</span>)}
      {nowAt > 0 && nowAt < 100 && <span className="nowline" style={{ left: `${nowAt}%` }} aria-hidden="true" />}
      {blocks.map(({ event, row, left, width, travelFrom }) => <div key={event.start + event.title} style={{ '--row': row }}>
        <span className="drive" style={{ left: `${travelFrom}%`, width: `${left - travelFrom}%` }} aria-hidden="true" />
        <button type="button" className="stop" data-level={level(event) || undefined} aria-pressed={picked === event}
          style={{ '--left': `${left}%`, '--width': `${width}%` }} title={event.clash || event.location} onClick={() => onPick(event)}>
          <strong>{event.title}</strong>
          <span>{short(event.start)}, leave {short(event.leaveBy)}</span>
          {level(event) > 0 && <span className="said">. {WORDS[level(event)]}. {event.clash}</span>}
        </button>
      </div>)}
    </div>
  </section>;
}

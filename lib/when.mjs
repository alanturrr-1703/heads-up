// Is this text about the day and hour we care about? Seattle time throughout.
const MONTHS = ['jan', 'feb', 'mar', 'apr', 'may', 'jun', 'jul', 'aug', 'sep', 'oct', 'nov', 'dec'];
const NAMED = /\b(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)[a-z]*\.? (\d{1,2})(?!\d)(?:\s*[-–]\s*(\d{1,2})(?![\d:]))?(?:,? (20\d\d))?/g;
// "12/11" alone could be a fraction, so it needs a year or brackets.
const NUMERIC = /\b(\d{1,2})\/(\d{1,2})\/(20\d\d)\b|\((\d{1,2})\/(\d{1,2})\)/g;
const NIGHT = /nightly|overnight|\b(?:8|9|10|11)(?::\d\d)? ?p\.?m\.?,? ?(?:to|until|-|–) ?[1-7](?::\d\d)? ?a\.?m/i;

const dayNumber = (y, m, d) => Date.UTC(y, m - 1, d) / 86_400_000;

function local(date) {
  const [y, m, d, hour] = date.toLocaleString('sv-SE', { timeZone: 'America/Los_Angeles' }).split(/[- :]/).map(Number);
  return { y, day: dayNumber(y, m, d), hour };
}

/** Dates named in the text. A date without a year takes the one that puts it nearest. */
function datesIn(text, near) {
  const found = [];
  const add = (at, month, day, year) => {
    if (!(month >= 1 && month <= 12 && day >= 1 && day <= 31)) return;
    const options = (year ? [year] : [near.y - 1, near.y, near.y + 1]).map(y => dayNumber(Number(y), month, day));
    found.push({ at, day: options.sort((a, b) => Math.abs(a - near.day) - Math.abs(b - near.day))[0] });
  };
  for (const m of text.matchAll(NAMED)) {
    const month = MONTHS.indexOf(m[1].toLowerCase()) + 1;
    add(m.index, month, Number(m[2]), m[4]);
    if (m[3]) add(m.index, month, Number(m[3]), m[4]);
  }
  for (const m of text.matchAll(NUMERIC)) add(m.index, Number(m[1] ?? m[4]), Number(m[2] ?? m[5]), m[3]);
  return found.sort((a, b) => a.at - b.at);
}

/** For web pages: false if the dates or years they name do not include this day. Undated pages pass. */
export function aboutDate(text, date) {
  const near = local(date);
  const years = [...text.matchAll(/\b20[2-3]\d\b/g)].map(m => Number(m[0]));
  if (years.length && !years.includes(near.y)) return false;
  const days = datesIn(text, near).map(d => d.day);
  if (!days.length) return true;
  // Two dates read as a span: "Dec. 8 to Dec. 20" covers the days between.
  if (days.length === 2) return Math.min(...days) <= near.day && near.day <= Math.max(...days);
  return days.includes(near.day);
}

/** For closures: false if it is overnight and the drive is by day, or it starts after the drive. */
export function inEffect(text, from, to) {
  const start = local(from);
  const end = local(to);
  const daytime = start.day === end.day && start.hour >= 5 && end.hour < 21;
  if (daytime && NIGHT.test(text) && !/around the clock|24\/7|all day|continuous/i.test(text)) return false;
  const dates = datesIn(text, end);
  if (!dates.length || !dates.every(d => d.day > end.day)) return true;
  // Hide it only when the date is clearly a start. "Reopens Dec. 20" is closed today.
  const lead = text.slice(Math.max(0, dates[0].at - 35), dates[0].at);
  return /until|through|thru|till|reopen|complete/i.test(lead)
    || !/\b(starting|starts|beginning|begins|from|on|night of|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i.test(lead);
}

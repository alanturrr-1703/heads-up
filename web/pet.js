// What Pip wears today, from the rest of today's hourly forecast. Worst weather wins.
export const LINES = {
  snow: 'Snow today. Drive slow.',
  rain: 'Rain today. Take a jacket.',
  wind: 'Windy today. Hold your hat.',
  cold: 'Cold today. Wear a warm layer.',
  fog: 'Foggy today. Lights on.',
  sunny: 'Sunny today. Grab shades.',
  cloudy: 'Grey and dry today.',
};

/** Keeps a box of this size inside a window of that size. */
export const clampTo = (value, size, room) => Math.min(Math.max(value, 0), Math.max(room - size, 0));

const RAIN = h => parseInt(h.detail, 10) >= 50 || /rain|shower|drizzle|storm/i.test(h.title);

/** "Rain tonight" when it holds off until evening. firstHour is the Seattle hour of the first wet forecast. */
export const rainLine = firstHour => (firstHour >= 17 ? 'Rain tonight. Take a jacket.' : LINES.rain);
export const firstRain = hours => hours.find(RAIN);

/** hours: [{ title: "45°F Mostly Cloudy", detail: "10% chance of rain, wind 5 mph S" }] */
export function moodFor(hours) {
  if (!hours.length) return undefined;
  const any = test => hours.some(test);
  const sky = word => any(h => word.test(h.title));
  if (sky(/snow|sleet|flurr/i)) return 'snow';
  if (any(RAIN)) return 'rain';
  if (any(h => Number(/wind (?:\d+ to )?(\d+)/.exec(h.detail)?.[1]) >= 20)) return 'wind';
  if (any(h => parseInt(h.title, 10) <= 38)) return 'cold';
  if (sky(/fog/i)) return 'fog';
  if (/sunny|clear/i.test(hours[0].title) && !/partly|mostly cloudy/i.test(hours[0].title)) return 'sunny';
  return 'cloudy';
}

// Keep calendar text in the browser. An explicit event beats a venue hint
// (a concert at a stadium, or a Kraken game at an arena).
function eventKind(text) {
  if (/\b(dinner|restaurant|wedding|gala|interview|meeting|office)\b/i.test(text)) return 'smart';
  if (/\b(stadium|field|game|match|kraken|seahawks|mariners|sounders)\b/i.test(text)) return 'game';
  if (/\b(show|concert|theatre|theater|arena|bar|party)\b/i.test(text)) return 'night';
  if (/\b(gym|run|running|hike|hiking|yoga)\b/i.test(text)) return 'active';
  if (/\b(airport|station|flight)\b/i.test(text)) return 'travel';
}

// Shared by the 3D model and the SVG fallback.
export const shirts = {
  smart: { name: 'Dress shirt', color: '#485b7e' },
  night: { name: 'Party shirt', color: '#9d82cf' },
  game: { name: 'Team jersey', color: '#5596cd' },
  active: { name: 'Workout gear', color: '#f18c79' },
  travel: { name: 'Sneakers', color: '#567797' },
  casual: { name: 'Casual tee', color: '#72b1d4' },
};
export const jackets = { light: '#b4c8ed', warm: '#8171ac', rain: '#ffd064' };
const list = new Intl.ListFormat('en-US');

/** Conditions are already for the venue at arrival. Never substitute today's city forecast. */
export function outfitFor(trip) {
  if (!trip) return;
  const kind = eventKind(trip.title) ?? eventKind(trip.location) ?? 'casual';
  const forecast = trip.conditions?.find(item => item.kind === 'weather');
  const dark = trip.conditions?.some(item => item.kind === 'daylight' && /^Dark/i.test(item.title));
  const degrees = parseInt(forecast?.title, 10);
  let mood = forecast ? moodFor([forecast]) : 'plain';
  if (mood === 'sunny' && dark) mood = 'plain';

  const layer = degrees <= 38 || mood === 'snow' ? 'warm'
    : mood === 'rain' ? 'rain'
    : degrees < 65 || mood === 'wind' ? 'light' : 'none';
  const wear = [shirts[kind].name];
  if (kind === 'travel') wear.push('backpack');
  if (layer === 'rain') wear.push('rain jacket');
  if (layer === 'warm') wear.push('warm coat');
  if (layer === 'light') wear.push('light jacket');
  if (mood === 'rain') wear.push('umbrella');
  if (mood === 'sunny') wear.push('sunglasses');
  return { kind, mood, layer, line: `${list.format(wear)}.` };
}

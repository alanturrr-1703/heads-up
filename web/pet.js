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

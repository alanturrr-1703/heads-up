const KM_PER_DEG = 111.32;

/** Flat-earth projection, accurate to well under 1% across a metro area. */
function project([lat, lon], lat0) {
  return [lon * KM_PER_DEG * Math.cos((lat0 * Math.PI) / 180), lat * KM_PER_DEG];
}

export function kmBetween(a, b) {
  const [ax, ay] = project(a, a[0]);
  const [bx, by] = project(b, a[0]);
  return Math.hypot(ax - bx, ay - by);
}

/** Shortest distance in km from a [lat, lon] point to a polyline of [lat, lon] pairs. */
export function kmToRoute(point, route) {
  if (route.length === 1) return kmBetween(point, route[0]);
  const [px, py] = project(point, point[0]);
  let best = Infinity;
  for (let i = 1; i < route.length; i++) {
    const [ax, ay] = project(route[i - 1], point[0]);
    const [bx, by] = project(route[i], point[0]);
    const dx = bx - ax;
    const dy = by - ay;
    const t = dx || dy ? Math.max(0, Math.min(1, ((px - ax) * dx + (py - ay) * dy) / (dx * dx + dy * dy))) : 0;
    best = Math.min(best, Math.hypot(px - ax - t * dx, py - ay - t * dy));
  }
  return best;
}

/** When to leave: arrival time minus drive time minus the safety buffer. */
export function leaveBy(arriveAt, driveMinutes, bufferMinutes) {
  return new Date(arriveAt.getTime() - (driveMinutes + bufferMinutes) * 60_000);
}

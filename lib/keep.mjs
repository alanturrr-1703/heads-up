// Serves the last good answer at once and refreshes behind it. The key must hold everything that
// changes the answer, so a changed calendar never gets an old leave-by time.
export function keeper({ fresh = 5 * 60_000, stale = 30 * 60_000, retry = 30_000, max = 20 } = {}) {
  const cache = new Map();
  return (key, make) => {
    let entry = cache.get(key);
    if (!entry) {
      cache.set(key, (entry = { at: 0, next: 0 }));
      if (cache.size > max) cache.delete(cache.keys().next().value);
    }
    const recent = entry.value !== undefined && Date.now() - entry.at < stale;
    if (!entry.pending && (!recent || Date.now() >= entry.next)) {
      entry.pending = make()
        .then(
          value => {
            entry.next = Date.now() + (value.degraded ? retry : fresh);
            // A degraded answer never replaces a recent good one.
            if (!value.degraded || !recent || entry.value.degraded) Object.assign(entry, { value, at: Date.now() });
            return entry.value;
          },
          error => {
            entry.next = Date.now() + retry;
            throw error;
          },
        )
        .finally(() => { entry.pending = undefined; });
      if (recent) entry.pending.catch(error => console.error(error.message));
    }
    return recent ? Promise.resolve(entry.value) : entry.pending;
  };
}

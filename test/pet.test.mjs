import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { clampTo, moodFor, outfitFor, rainLine, shirts } from '../web/pet.js';

const hour = (title, detail = '0% chance of rain, wind 5 mph S') => ({ title, detail });

test('rain later today beats sun now', () => {
  assert.equal(moodFor([hour('45°F Sunny'), hour('44°F Cloudy', '80% chance of rain, wind 5 mph S')]), 'rain');
});

test('cold, windy, sunny and grey days', () => {
  assert.equal(moodFor([hour('33°F Cloudy')]), 'cold');
  assert.equal(moodFor([hour('45°F Cloudy', '0% chance of rain, wind 10 to 25 mph S')]), 'wind');
  assert.equal(moodFor([hour('60°F Sunny')]), 'sunny');
  assert.equal(moodFor([hour('45°F Mostly Cloudy')]), 'cloudy');
  assert.equal(moodFor([]), undefined);
});

test('evening rain is called tonight', () => {
  assert.match(rainLine(20), /tonight/);
  assert.match(rainLine(11), /today/);
});

test('a dragged pet stays inside the window', () => {
  assert.equal(clampTo(-40, 100, 800), 0);
  assert.equal(clampTo(900, 100, 800), 700);
  assert.equal(clampTo(50, 100, 60), 0);
});

const stop = (title, forecast, detail) => ({
  title, conditions: [{ kind: 'air', title: 'Good' }, { kind: 'weather', ...hour(forecast, detail) }],
});

test('Pip picks clothes from event words first, then the venue', () => {
  const words = {
    smart: 'dinner restaurant wedding gala interview meeting office',
    night: 'show concert theatre theater arena bar party',
    game: 'stadium field game match Kraken Seahawks Mariners Sounders',
    active: 'gym run hike yoga',
    travel: 'airport station flight',
    casual: 'Barnes Springfield brunch',
  };
  for (const [kind, list] of Object.entries(words)) {
    for (const word of list.split(' ')) {
      assert.equal(outfitFor({ title: word.toUpperCase() }).kind, kind, word);
      assert.equal(outfitFor({ title: 'Pick up a friend', location: word }).kind, kind, word);
    }
  }
  assert.equal(outfitFor({ title: 'Kraken', location: 'Climate Pledge Arena' }).kind, 'game');
  assert.equal(outfitFor({ title: 'Show', location: 'Lumen Field' }).kind, 'night');
  assert.equal(outfitFor({ title: 'Dinner', location: 'Airport' }).kind, 'smart');
});

test('arrival weather changes the layers over the same event outfit', () => {
  for (const [title, detail, mood, layer, advice] of [
    ['45°F, Mostly Cloudy', undefined, 'cloudy', 'light', /light jacket/],
    ['75°F, Sunny', undefined, 'sunny', 'none', /sunglasses/],
    ['58°F, Mostly Sunny', undefined, 'sunny', 'light', /light jacket, and sunglasses/],
    ['45°F, Cloudy', '60% chance of rain, wind 5 mph S', 'rain', 'rain', /rain jacket, and umbrella/],
    ['35°F, Rain Showers', undefined, 'rain', 'warm', /warm coat, and umbrella/],
    ['34°F, Snow', undefined, 'snow', 'warm', /warm coat/],
    ['37°F, Cloudy', undefined, 'cold', 'warm', /warm coat/],
    ['56°F, Cloudy', '0% chance of rain, wind 25 mph S', 'wind', 'light', /light jacket/],
    ['68°F, Fog', undefined, 'fog', 'none', /Dress shirt/],
  ]) {
    const outfit = outfitFor(stop('Dinner', title, detail));
    assert.equal(outfit.kind, 'smart');
    assert.equal(outfit.mood, mood, title);
    assert.equal(outfit.layer, layer, title);
    assert.match(outfit.line, advice);
  }
});

test('missing forecast keeps event clothes, darkness skips sunglasses', () => {
  assert.equal(outfitFor(), undefined);
  assert.deepEqual(outfitFor({ title: 'Game' }), { kind: 'game', mood: 'plain', layer: 'none', line: 'Team jersey.' });
  const trip = stop('Concert', '64°F, Clear');
  trip.conditions.push({ kind: 'daylight', title: 'Dark when you arrive' });
  assert.equal(outfitFor(trip).mood, 'plain');
});

test('captions stay short, with no private titles', () => {
  for (const kind of ['Dinner', 'Show', 'Match', 'Run', 'Flight', 'Coffee']) {
    for (const sky of ['33°F, Rain', '36°F, Snow', '45°F, Sunny', '61°F, Drizzle', '70°F, Clear']) {
      const { line } = outfitFor(stop(`Private ${kind}`, sky));
      assert.ok(line.split(/\s+/).length <= 8, line);
      assert.doesNotMatch(line, /Private|—/);
    }
  }
});

test('the shipped model contains all six outfits and the weather layers', () => {
  const data = readFileSync(new URL('../web/models/pip.glb', import.meta.url));
  assert.ok(data.length < 700_000);
  // The first GLB chunk is the JSON directory of nodes, animations and materials.
  const model = JSON.parse(data.toString('utf8', 20, 20 + data.readUInt32LE(12)));
  const nodes = new Set(model.nodes.map(n => n.name));
  for (const name of [...Object.keys(shirts), 'Shirt', 'Ballcap', 'Headband', 'Sneakers',
    'Jacket', 'SleeveL', 'SleeveR', 'Quilt', 'Beanie', 'Umbrella', 'Sunglasses']) {
    assert.ok(nodes.has(name), name);
  }
  assert.deepEqual(model.animations.map(clip => clip.name).sort(), ['Hop', 'Idle']);
});

import { test } from 'node:test';
import assert from 'node:assert/strict';
import { moodFor, rainLine } from '../web/pet.js';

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

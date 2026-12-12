// Toll segments around Seattle. The free router does not flag tolls, so match road number plus place.
import { kmToRoute } from './geo.mjs';

const TOLLED = [
  { ref: 'SR 520', near: [47.6406, -122.259], km: 0.6, text: 'SR 520 bridge toll' },
  { ref: 'SR 99', near: [47.607, -122.34], km: 0.8, text: 'SR 99 tunnel toll' },
];
const EXPRESS = [
  { ref: 'I 405', text: 'I-405 has optional express toll lanes' },
  { ref: 'SR 167', text: 'SR 167 has optional express toll lanes' },
];

/** steps: [{ ref, mode, line: [[lat, lon]] }] */
export function tollsOn(steps) {
  const uses = ref => step => (step.ref ?? '').split(';').some(r => r.trim() === ref);
  return [
    ...TOLLED.filter(t => steps.filter(uses(t.ref)).some(s => kmToRoute(t.near, s.line) <= t.km)).map(t => t.text),
    ...EXPRESS.filter(e => steps.some(uses(e.ref))).map(e => e.text),
    ...(steps.some(s => s.mode === 'ferry') ? ['Includes a ferry'] : []),
  ];
}

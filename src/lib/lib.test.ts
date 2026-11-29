import { test } from 'node:test';
import assert from 'node:assert/strict';
import { aqiBand, rampRGB } from './aqi.ts';
import { pointInGeom, haversine, bearing, compass, ringAreaM2 } from './geo.ts';

test('AQI bands match the reference wording', () => {
  assert.equal(aqiBand(164).label, 'Unhealthy');
  assert.equal(aqiBand(38).label, 'Good');
  assert.equal(aqiBand(312).label, 'Hazardous');
  assert.equal(aqiBand(50).label, 'Good');
  assert.equal(aqiBand(51).label, 'Moderate');
});

test('ramp interpolates and clamps', () => {
  assert.deepEqual(rampRGB(-10), rampRGB(0));
  assert.deepEqual(rampRGB(999), rampRGB(330));
  const mid = rampRGB(100);
  assert.ok(mid[0] > rampRGB(85)[0] && mid[0] < rampRGB(115)[0] + 1);
});

test('point in polygon respects holes', () => {
  const sq = (a: number, b: number): [number, number][] => [[a, a], [b, a], [b, b], [a, b], [a, a]];
  const g = { type: 'Polygon' as const, coordinates: [sq(0, 10), sq(4, 6)] };
  assert.equal(pointInGeom([1, 1], g), true);
  assert.equal(pointInGeom([5, 5], g), false);
  assert.equal(pointInGeom([11, 5], g), false);
});

test('distance, bearing, area sanity', () => {
  const chennai: [number, number] = [80.2707, 13.0827], delhi: [number, number] = [77.209, 28.6139];
  const d = haversine(chennai, delhi);
  assert.ok(d > 1740 && d < 1780, `got ${d}`);
  assert.equal(compass(bearing(chennai, delhi)), 'N');
  const a = ringAreaM2([[80, 13], [80.001, 13], [80.001, 13.001], [80, 13.001], [80, 13]]);
  assert.ok(a > 11000 && a < 12500, `got ${a}`);
});

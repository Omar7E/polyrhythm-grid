// Map geometry helpers shared by the app and the API.
import { feature } from 'topojson-client';
import type { Topology, GeometryCollection } from 'topojson-specification';
import type { Feature, MultiPolygon, Polygon } from 'geojson';
import { BY_CODE, distanceKm } from './core';

export type CountryFeature = Feature<Polygon | MultiPolygon, Record<string, never>> & { id: string };

export function featuresFrom(topo: Topology): Map<string, CountryFeature> {
  const fc = feature(topo, topo.objects.countries as GeometryCollection) as unknown as { features: CountryFeature[] };
  return new Map(fc.features.map((f) => [String(f.id), f]));
}

/** Points along a country's outline, thinned to at most `max` points, as [lat, lng]. */
function outline(f: CountryFeature | undefined, code: string, max = 400): [number, number][] {
  if (!f) return [BY_CODE[code].latlng];
  const polys = f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates;
  const pts: [number, number][] = [];
  for (const p of polys) for (const [lng, lat] of p[0]) pts.push([lat, lng]);
  const step = Math.max(1, Math.ceil(pts.length / max));
  return pts.filter((_, i) => i % step === 0);
}

/**
 * Shortest distance between two countries' borders in km (0 if they share a land border).
 * Used for the hot-and-cold game, where centre-to-centre distance would mislead for big countries.
 */
export function makeBorderDistance(features: Map<string, CountryFeature>) {
  const cache = new Map<string, [number, number][]>();
  const pts = (code: string) => {
    if (!cache.has(code)) cache.set(code, outline(features.get(code), code));
    return cache.get(code)!;
  };
  return (a: string, b: string): number => {
    if (a === b) return 0;
    if (BY_CODE[a]?.borders.includes(b)) return 0;
    const pa = pts(a), pb = pts(b);
    let best = Infinity;
    for (const p of pa) for (const q of pb) {
      if (Math.abs(p[0] - q[0]) * 111 > best) continue;
      const d = distanceKm(p, q);
      if (d < best) best = d;
    }
    return Math.round(best);
  };
}

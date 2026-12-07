// Loads the world map once and offers projection helpers.
import { useEffect, useState } from 'react';
import type { Topology } from 'topojson-specification';
import { geoNaturalEarth1, type GeoProjection } from 'd3-geo';
import { featuresFrom, makeBorderDistance, type CountryFeature } from '../../shared/world';
import type { Region } from '../../shared/modes';

export interface World { features: Map<string, CountryFeature>; borderDistance: (a: string, b: string) => number }
let world: World | null = null;
let loading: Promise<World> | null = null;

export function loadWorld(): Promise<World> {
  if (world) return Promise.resolve(world);
  loading ??= fetch('/world.json').then((r) => r.json()).then((topo: Topology) => {
    const features = featuresFrom(topo);
    world = { features, borderDistance: makeBorderDistance(features) };
    return world;
  });
  return loading;
}

export function useWorld(): World | null {
  const [w, setW] = useState<World | null>(world);
  useEffect(() => { if (!w) loadWorld().then(setW); }, [w]);
  return w;
}

/** View boxes [west, south, east, north] and the central meridian for each map region. */
export const VIEWS: Record<Region, { box: [number, number, number, number]; center: number }> = {
  World: { box: [-169, -56, 190, 80], center: 10 },
  Africa: { box: [-26, -36, 58, 38], center: 16 },
  Americas: { box: [-168, -56, -24, 74], center: -96 },
  Asia: { box: [26, -11, 150, 56], center: 88 },
  Europe: { box: [-25, 34, 46, 71], center: 10 },
  Oceania: { box: [110, -48, 210, 12], center: 160 },
};

export function boxPoints([w, s, e, n]: [number, number, number, number]) {
  const pts: [number, number][] = [];
  for (let i = 0; i <= 20; i++) {
    const x = w + ((e - w) * i) / 20, y = s + ((n - s) * i) / 20;
    pts.push([x, s], [x, n], [w, y], [e, y]);
  }
  return { type: 'MultiPoint' as const, coordinates: pts };
}

export function projectionFor(region: Region, width: number, height: number, pad = 8): GeoProjection {
  const v = VIEWS[region];
  return geoNaturalEarth1().rotate([-v.center, 0]).fitExtent([[pad, pad], [width - pad, height - pad]], boxPoints(v.box));
}

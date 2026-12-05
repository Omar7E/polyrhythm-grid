// Meridian County, present day. The San Ysidro valley (the rural west, built
// as one detailed heightfield) and, through the Ysidro Pass, the coastal city
// of Port Meridian, streamed in chunks. All world-space layout lives here.
import { smoothPath } from '../util.js';

export const WORLD_HALF = 900;
export const WATER_Y = 0;

export const PLACES = {
  deadwater: { name: 'Deadwater', x: 0, z: 0, r: 125, kind: 'town' },
  ranch: { name: 'Ridgemont Ranch', x: -400, z: 250, r: 115, kind: 'ranch' },
  chapel: { name: 'Hollow Creek', x: 300, z: 330, r: 85, kind: 'chapel' },
  blackrock: { name: 'Blackrock Camp', x: 440, z: -410, r: 70, kind: 'camp' },
  camp: { name: "Drifter's Camp", x: -170, z: -235, r: 28, kind: 'playercamp' },
};

export const LAKE = { x: 170, z: 500, r: 125 };

export const RIVER = smoothPath([
  [-720, -920], [-610, -660], [-480, -430], [-340, -200], [-265, 40], [-200, 270], [-60, 420], [60, 480], [120, 495],
], 10);

const R = (pts) => smoothPath(pts, 10);
export const ROADS = [
  R([[-96, 0], [-40, 0], [40, 0], [96, 0]]), // main street
  R([[-96, 0], [-170, 16], [-245, 80], [-320, 165], [-372, 214]]), // to ranch
  R([[96, 0], [155, 40], [212, 140], [262, 248], [292, 296]]), // to chapel
  R([[60, 0], [105, -85], [205, -175], [300, -255], [378, -335], [420, -385]]), // to blackrock
  R([[-60, 0], [-95, -85], [-148, -185], [-165, -222]]), // to drifter camp
  R([[96, 0], [300, -30], [560, -60], [900, -70]]), // east trail
  R([[-372, 214], [-600, 270], [-900, 290]]), // west trail
];
// The main-street road is wide; others narrow.
export const ROAD_WIDTH = [11, 5, 5, 4.5, 3.2, 4.5, 4.5];

// Restricted & hostile areas. Allowed = disguise ids that may be here without suspicion.
export const ZONES = [
  { id: 'sheriff', label: "Sheriff's Yard", type: 'restricted', allowed: ['lawman'], rect: [-35, -43, -13, -25.5] },
  { id: 'ranchhouse', label: 'Vane Homestead', type: 'restricted', allowed: ['ranchhand'], rect: [-460, 200, -350, 280] },
  { id: 'belltower', label: 'Chapel Sacristy', type: 'restricted', allowed: ['caretaker'], rect: [329, 333, 340, 344] },
  { id: 'blackrock', label: 'Blackrock Camp', type: 'hostile', allowed: ['outlaw'], circle: [440, -410, 62] },
];

export function zoneAt(x, z) {
  for (const zn of ZONES) {
    if (zn.rect) {
      const [x0, z0, x1, z1] = zn.rect;
      if (x >= x0 && x <= x1 && z >= z0 && z <= z1) return zn;
    } else {
      const [cx, cz, r] = zn.circle;
      if ((x - cx) ** 2 + (z - cz) ** 2 < r * r) return zn;
    }
  }
  return null;
}

// ---- the wider county (streamed) ----
export const EXT = { x0: -2100, x1: 4800, z0: -2400, z1: 2400 };
export const CHUNK = 300;
// Highway 9: leaves the valley's east trail, cuts through the Ysidro Pass and
// becomes Meridian Avenue across the city to the harbour.
export const HIGHWAY = smoothPath([
  [560, -60], [760, -66], [900, -70], [1080, -40], [1300, 10], [1550, 30], [1800, 6], [2160, 9], [3640, 9],
], 10);
export const CITY = { x0: 2160, x1: 3640, z0: -840, z1: 840, y: 5, block: 120, street: 18, coast: 3700 };
export const CITY_PLACES = {
  // landmarks sit on block centres: x = 2229 + 120 i, z = -771 + 120 j
  tower: { name: 'Meridian Tower', x: 2949, z: -51 },
  hotel: { name: 'Grand Meridian Hotel', x: 2829, z: -291 },
  precinct: { name: 'Port Meridian PD', x: 2709, z: 189 },
  club: { name: 'Club Velvet', x: 3189, z: 309 },
  docks: { name: 'Harbour Docks', x: 3560, z: -360 },
  park: { name: 'Meridian Park', x: 2829, z: 309 },
  safehouse: { name: 'Safehouse', x: 2349, z: -411 },
  diner: { name: "Rosie's Diner", x: 1640, z: 60 },
  suburbs: { name: 'Harbor Heights', x: 1950, z: -300 },
};

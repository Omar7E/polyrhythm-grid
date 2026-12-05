// The valley of San Ysidro, 1899: one continuous map. All world-space layout lives here.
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

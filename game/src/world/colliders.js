// Static 2D colliders (circles + axis-aligned boxes) with a spatial hash.
const CS = 20;
const grid = new Map();
const boxes = [];
const key = (i, j) => i * 100003 + j;

function insert(item, x0, z0, x1, z1) {
  for (let i = Math.floor(x0 / CS); i <= Math.floor(x1 / CS); i++)
    for (let j = Math.floor(z0 / CS); j <= Math.floor(z1 / CS); j++) {
      const k = key(i, j);
      let arr = grid.get(k);
      if (!arr) grid.set(k, (arr = []));
      arr.push(item);
    }
}

export function addCircle(x, z, r, opts = {}) {
  const c = { t: 0, x, z, r, ...opts };
  insert(c, x - r, z - r, x + r, z + r);
  return c;
}

export function addBox(x0, z0, x1, z1, opts = {}) {
  const b = { t: 1, x0: Math.min(x0, x1), z0: Math.min(z0, z1), x1: Math.max(x0, x1), z1: Math.max(z0, z1), h: 6, ...opts };
  insert(b, b.x0, b.z0, b.x1, b.z1);
  if (b.occlude !== false) boxes.push(b);
  return b;
}

const seen = new Set();
export function query(x, z, r, out = []) {
  out.length = 0; seen.clear();
  for (let i = Math.floor((x - r) / CS); i <= Math.floor((x + r) / CS); i++)
    for (let j = Math.floor((z - r) / CS); j <= Math.floor((z + r) / CS); j++) {
      const arr = grid.get(key(i, j));
      if (!arr) continue;
      for (const it of arr) if (!seen.has(it)) { seen.add(it); out.push(it); }
    }
  return out;
}

const tmp = [];
// Push a circle (pos.x,pos.z,radius) out of static geometry. Returns true if it collided.
export function resolve(pos, radius) {
  query(pos.x, pos.z, radius + 2, tmp);
  let hit = false;
  for (const c of tmp) {
    if (c.t === 0) {
      const dx = pos.x - c.x, dz = pos.z - c.z;
      const rr = radius + c.r;
      const d2 = dx * dx + dz * dz;
      if (d2 < rr * rr && d2 > 1e-8) {
        const d = Math.sqrt(d2);
        pos.x = c.x + (dx / d) * rr; pos.z = c.z + (dz / d) * rr; hit = true;
      }
    } else {
      const cx = Math.max(c.x0, Math.min(pos.x, c.x1)), cz = Math.max(c.z0, Math.min(pos.z, c.z1));
      const dx = pos.x - cx, dz = pos.z - cz;
      const d2 = dx * dx + dz * dz;
      if (d2 < radius * radius) {
        if (d2 > 1e-8) {
          const d = Math.sqrt(d2);
          pos.x = cx + (dx / d) * radius; pos.z = cz + (dz / d) * radius;
        } else {
          // inside the box: push out the nearest side
          const l = pos.x - c.x0, r = c.x1 - pos.x, b = pos.z - c.z0, t = c.z1 - pos.z;
          const m = Math.min(l, r, b, t);
          if (m === l) pos.x = c.x0 - radius; else if (m === r) pos.x = c.x1 + radius; else if (m === b) pos.z = c.z0 - radius; else pos.z = c.z1 + radius;
        }
        hit = true;
      }
    }
  }
  return hit;
}

// Line of sight test against building boxes (2D slab test with height).
export function losBlocked(ax, ay, az, bx, by, bz) {
  const dx = bx - ax, dz = bz - az;
  const len = Math.hypot(dx, dz);
  const minx = Math.min(ax, bx) - 1, maxx = Math.max(ax, bx) + 1, minz = Math.min(az, bz) - 1, maxz = Math.max(az, bz) + 1;
  query((minx + maxx) / 2, (minz + maxz) / 2, Math.max(maxx - minx, maxz - minz) / 2 + 1, tmp);
  for (const c of tmp) {
    if (c.t !== 1 || c.occlude === false) continue;
    let t0 = 0, t1 = 1;
    const sl = [[ax, dx, c.x0, c.x1], [az, dz, c.z0, c.z1]];
    let ok = true;
    for (const [o, d, lo, hi] of sl) {
      if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; }
      let ta = (lo - o) / d, tb = (hi - o) / d;
      if (ta > tb) [ta, tb] = [tb, ta];
      t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
      if (t0 > t1) { ok = false; break; }
    }
    if (!ok) continue;
    // height at entry point
    const y = ay + (by - ay) * t0;
    if (y < (c.top ?? 6)) return true;
  }
  return false;
}

// Ray vs boxes for bullets: returns distance t along (dir normalized, 3D) or Infinity
export function rayBoxes(ox, oy, oz, dx, dy, dz, maxD) {
  let best = Infinity;
  const ex = ox + dx * maxD, ez = oz + dz * maxD;
  const steps = Math.ceil(maxD / CS);
  const checked = new Set();
  for (let s = 0; s <= steps; s++) {
    const px = ox + (ex - ox) * (s / steps), pz = oz + (ez - oz) * (s / steps);
    query(px, pz, CS, tmp);
    for (const c of tmp) {
      if (checked.has(c)) continue; checked.add(c);
      if (c.t === 1) {
        const top = c.top ?? 6, bot = c.bottom ?? -50;
        let t0 = 0, t1 = maxD;
        const sl = [[ox, dx, c.x0, c.x1], [oy, dy, bot, top], [oz, dz, c.z0, c.z1]];
        let ok = true;
        for (const [o, d, lo, hi] of sl) {
          if (Math.abs(d) < 1e-9) { if (o < lo || o > hi) { ok = false; break; } continue; }
          let ta = (lo - o) / d, tb = (hi - o) / d;
          if (ta > tb) [ta, tb] = [tb, ta];
          t0 = Math.max(t0, ta); t1 = Math.min(t1, tb);
          if (t0 > t1) { ok = false; break; }
        }
        if (ok && t0 < best) best = t0;
      } else if (c.r > 0.3) {
        // tree trunk / rock as vertical cylinder
        const fx = ox - c.x, fz = oz - c.z;
        const a = dx * dx + dz * dz, b = 2 * (fx * dx + fz * dz), cc = fx * fx + fz * fz - c.r * c.r;
        const disc = b * b - 4 * a * cc;
        if (disc >= 0 && a > 1e-9) {
          const t = (-b - Math.sqrt(disc)) / (2 * a);
          if (t > 0 && t < best && oy + dy * t < (c.top ?? 8)) best = t;
        }
      }
    }
  }
  return best;
}

// Remove a collider added with addCircle/addBox (streamed chunks unload theirs).
export function removeCollider(item) {
  const x0 = item.t === 0 ? item.x - item.r : item.x0, x1 = item.t === 0 ? item.x + item.r : item.x1;
  const z0 = item.t === 0 ? item.z - item.r : item.z0, z1 = item.t === 0 ? item.z + item.r : item.z1;
  for (let i = Math.floor(x0 / CS); i <= Math.floor(x1 / CS); i++)
    for (let j = Math.floor(z0 / CS); j <= Math.floor(z1 / CS); j++) {
      const arr = grid.get(key(i, j));
      if (!arr) continue;
      const k = arr.indexOf(item);
      if (k >= 0) arr.splice(k, 1);
    }
  const b = boxes.indexOf(item);
  if (b >= 0) boxes.splice(b, 1);
}

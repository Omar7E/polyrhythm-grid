// A spinning, draggable 3D-looking globe (orthographic projection).
import { useEffect, useMemo, useRef } from 'react';
import { geoOrthographic, geoPath, geoGraticule10, geoDistance, geoContains } from 'd3-geo';
import { useWorld } from '../lib/world';
import { BY_CODE } from '../../shared/core';

const S = 520;

export default function Globe({ selected, onCountry, fills = {} }: { selected?: string | null; onCountry?: (code: string) => void; fills?: Record<string, string> }) {
  const world = useWorld();
  const svgRef = useRef<SVGSVGElement>(null);
  const rot = useRef<[number, number]>([-10, -20]);
  const spin = useRef(true);
  const proj = useMemo(() => geoOrthographic().scale(S / 2 - 6).translate([S / 2, S / 2]).clipAngle(90), []);
  const path = useMemo(() => geoPath(proj), [proj]);

  const draw = () => {
    const svg = svgRef.current;
    if (!svg || !world) return;
    proj.rotate([rot.current[0], rot.current[1]]);
    svg.querySelectorAll<SVGPathElement>('path[data-code]').forEach((p) => p.setAttribute('d', path(world.features.get(p.dataset.code!)!) ?? ''));
    svg.querySelector('.graticule')?.setAttribute('d', path(geoGraticule10()) ?? '');
  };

  useEffect(() => {
    let raf = 0, last = performance.now();
    const tick = (now: number) => {
      if (spin.current) { rot.current[0] += (now - last) * 0.006; draw(); }
      last = now;
      raf = requestAnimationFrame(tick);
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  });

  // Turn to the selected country.
  useEffect(() => {
    if (!selected || !BY_CODE[selected]) return;
    spin.current = false;
    const [lat, lng] = BY_CODE[selected].latlng;
    const from = [...rot.current] as [number, number], to: [number, number] = [-lng, -lat];
    const d = ((to[0] - from[0] + 540) % 360) - 180;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 900), e = 1 - (1 - t) ** 3;
      rot.current = [from[0] + d * e, from[1] + (to[1] - from[1]) * e];
      draw();
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [selected, world]);

  const drag = useRef<{ x: number; y: number; r: [number, number]; moved: boolean } | null>(null);
  const onDown = (e: React.PointerEvent) => {
    spin.current = false;
    drag.current = { x: e.clientX, y: e.clientY, r: [...rot.current] as [number, number], moved: false };
    (e.target as Element).setPointerCapture?.(e.pointerId);
  };
  const onMove = (e: React.PointerEvent) => {
    const d = drag.current;
    if (!d) return;
    const dx = e.clientX - d.x, dy = e.clientY - d.y;
    if (Math.abs(dx) + Math.abs(dy) > 3) d.moved = true;
    rot.current = [d.r[0] + dx * 0.35, Math.max(-80, Math.min(80, d.r[1] - dy * 0.35))];
    draw();
  };
  const onUp = (e: React.PointerEvent) => {
    const d = drag.current;
    drag.current = null;
    if (d && !d.moved && onCountry) {
      const box = svgRef.current!.getBoundingClientRect();
      const x = ((e.clientX - box.left) / box.width) * S, y = ((e.clientY - box.top) / box.height) * S;
      const ll = proj.invert!([x, y]);
      if (!ll || !world) return;
      const center: [number, number] = [-rot.current[0], -rot.current[1]];
      if (geoDistance(ll, center) > Math.PI / 2) return;
      for (const [code, f] of world.features) {
        if (geoContains(f, ll)) { onCountry(code); return; }
      }
    }
  };

  return (
    <svg ref={svgRef} viewBox={`0 0 ${S} ${S}`} className="globe" onPointerDown={onDown} onPointerMove={onMove} onPointerUp={onUp}>
      <defs>
        <radialGradient id="globe-shade" cx="35%" cy="30%" r="75%">
          <stop offset="0%" stopColor="#fff" stopOpacity="0.35" />
          <stop offset="100%" stopColor="#000" stopOpacity="0.25" />
        </radialGradient>
      </defs>
      <circle cx={S / 2} cy={S / 2} r={S / 2 - 6} className="globe-ocean" />
      <path className="graticule" />
      {world && [...world.features.keys()].map((code) => (
        <path key={code} data-code={code} className={`land ${selected === code ? 'target' : ''}`} style={fills[code] ? { fill: fills[code] } : undefined} />
      ))}
      <circle cx={S / 2} cy={S / 2} r={S / 2 - 6} fill="url(#globe-shade)" pointerEvents="none" />
    </svg>
  );
}

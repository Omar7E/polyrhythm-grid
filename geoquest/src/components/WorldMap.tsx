// Interactive SVG world map: zoom and pan, per-country colours, clickable countries and dots for tiny ones, pins and lines.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { geoPath, geoGraticule10, geoBounds } from 'd3-geo';
import { select } from 'd3-selection';
import { zoom as d3zoom, zoomIdentity, type ZoomBehavior, type ZoomTransform } from 'd3-zoom';
import { COUNTRIES, BY_CODE } from '../../shared/core';
import type { Region } from '../../shared/modes';
import { projectionFor, useWorld } from '../lib/world';

const W = 1000, H = 600;

export interface Pin { lat: number; lng: number; type: 'guess' | 'actual' | 'neutral'; label?: string }
interface Props {
  region?: Region;
  fills?: Record<string, string>;
  classes?: Record<string, string>;
  active?: Set<string> | null;
  onCountry?: (code: string) => void;
  onPoint?: (lat: number, lng: number) => void;
  pins?: Pin[];
  lines?: { from: [number, number]; to: [number, number] }[];
  focus?: string | null;
  focusZoom?: number;
  /** true: name every country on hover; a Set: name only those countries (e.g. ones already guessed). */
  tooltip?: boolean | ReadonlySet<string>;
  dots?: boolean;
  className?: string;
  children?: ReactNode;
}

export default function WorldMap({
  region = 'World', fills = {}, classes = {}, active = null, onCountry, onPoint, pins = [], lines = [],
  focus = null, focusZoom = 6, tooltip = false, dots = true, className = '', children,
}: Props) {
  const world = useWorld();
  const svgRef = useRef<SVGSVGElement>(null);
  const gRef = useRef<SVGGElement>(null);
  const zoomRef = useRef<ZoomBehavior<SVGSVGElement, unknown> | null>(null);
  const tRef = useRef<ZoomTransform>(zoomIdentity);
  const [hover, setHover] = useState<{ code: string; x: number; y: number } | null>(null);

  const projection = useMemo(() => projectionFor(region, W, H), [region]);
  const path = useMemo(() => geoPath(projection), [projection]);
  const shapes = useMemo(() => {
    if (!world) return [];
    return [...world.features.entries()].map(([code, f]) => ({ code, d: path(f) ?? '' }));
  }, [world, path]);
  const dotList = useMemo(() => COUNTRIES.filter((c) => c.dot && c.kind !== 'continent').map((c) => {
    const p = projection([c.latlng[1], c.latlng[0]]);
    return p ? { code: c.code, x: p[0], y: p[1] } : null;
  }).filter(Boolean) as { code: string; x: number; y: number }[], [projection]);
  const grat = useMemo(() => path(geoGraticule10()) ?? '', [path]);
  const sphere = useMemo(() => path({ type: 'Sphere' }) ?? '', [path]);

  const applyScale = (k: number) => {
    const g = gRef.current;
    if (!g) return;
    g.querySelectorAll<SVGCircleElement>('circle.dot').forEach((c) => c.setAttribute('r', String(Math.max(1.2, 4.2 / Math.sqrt(k)))));
    g.querySelectorAll<SVGGElement>('g[data-pin]').forEach((p) => p.setAttribute('transform', `translate(${p.dataset.x},${p.dataset.y}) scale(${1 / k})`));
  };

  // Zoom and pan.
  useEffect(() => {
    const svg = svgRef.current!;
    const z = d3zoom<SVGSVGElement, unknown>()
      .scaleExtent([1, 60])
      .translateExtent([[-W * 0.1, -H * 0.1], [W * 1.1, H * 1.1]])
      .on('zoom', (e) => {
        tRef.current = e.transform;
        gRef.current?.setAttribute('transform', e.transform.toString());
        applyScale(e.transform.k);
      });
    zoomRef.current = z;
    select(svg).call(z).on('dblclick.zoom', null);
    return () => { select(svg).on('.zoom', null); };
  }, []);

  useEffect(() => { applyScale(tRef.current.k); });

  // Reset when the region changes.
  useEffect(() => {
    if (svgRef.current && zoomRef.current) select(svgRef.current).call(zoomRef.current.transform, zoomIdentity);
  }, [region]);

  // Animate to a focused country.
  useEffect(() => {
    if (!world || !svgRef.current || !zoomRef.current) return;
    let target = zoomIdentity;
    if (focus) {
      const f = world.features.get(focus);
      const c = BY_CODE[focus];
      let cx: number, cy: number, k: number;
      if (f && !c?.dot) {
        const [[x0, y0], [x1, y1]] = path.bounds(f);
        const [[lon0], [lon1]] = geoBounds(f);
        const wraps = lon1 < lon0; // crosses the antimeridian
        const dx = wraps ? W / 3 : x1 - x0, dy = y1 - y0;
        k = Math.max(1, Math.min(focusZoom * 2, 0.45 / Math.max(dx / W, dy / H)));
        const p = projection([c.latlng[1], c.latlng[0]])!;
        [cx, cy] = wraps ? p : [(x0 + x1) / 2, (y0 + y1) / 2];
      } else {
        const p = projection([c.latlng[1], c.latlng[0]])!;
        [cx, cy] = p; k = focusZoom * 2;
      }
      target = zoomIdentity.translate(W / 2 - cx * k, H / 2 - cy * k).scale(k);
    }
    const from = tRef.current, svg = svgRef.current, z = zoomRef.current;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const t = Math.min(1, (now - start) / 600), e = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
      const k = from.k * Math.pow(target.k / from.k, e);
      const x = from.x + (target.x - from.x) * e, y = from.y + (target.y - from.y) * e;
      select(svg).call(z.transform, zoomIdentity.translate(x, y).scale(k));
      if (t < 1) raf = requestAnimationFrame(step);
    };
    raf = requestAnimationFrame(step);
    return () => cancelAnimationFrame(raf);
  }, [focus, world, path, projection, focusZoom]);

  const zoomBy = (f: number) => {
    if (svgRef.current && zoomRef.current) select(svgRef.current).call(zoomRef.current.scaleBy, f);
  };
  const reset = () => {
    if (svgRef.current && zoomRef.current) select(svgRef.current).call(zoomRef.current.transform, zoomIdentity);
  };

  const pointFromEvent = (e: React.MouseEvent) => {
    const svg = svgRef.current!;
    const pt = svg.createSVGPoint();
    pt.x = e.clientX; pt.y = e.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM()!.inverse());
    const [x, y] = tRef.current.invert([p.x, p.y]);
    return projection.invert!([x, y]);
  };

  const onSvgClick = (e: React.MouseEvent) => {
    if (!onPoint) return;
    const ll = pointFromEvent(e);
    if (ll) onPoint(ll[1], ((ll[0] + 540) % 360) - 180);
  };

  const isActive = (code: string) => !active || active.has(code);
  const cls = (code: string) => {
    const parts = ['land'];
    if (!isActive(code)) parts.push('muted');
    else if (onCountry) parts.push('clickable');
    if (classes[code]) parts.push(classes[code]);
    return parts.join(' ');
  };
  const handleCountry = (code: string) => (e: React.MouseEvent) => {
    if (!onCountry || !isActive(code)) return;
    if (!onPoint) e.stopPropagation();
    onCountry(code);
  };
  const hoverOn = (code: string) => (e: React.MouseEvent) => {
    if (!tooltip || (tooltip !== true && !tooltip.has(code))) { setHover(null); return; }
    const box = svgRef.current!.getBoundingClientRect();
    setHover({ code, x: e.clientX - box.left, y: e.clientY - box.top });
  };

  return (
    <div className={`map-wrap ${className}`}>
      <svg ref={svgRef} viewBox={`0 0 ${W} ${H}`} className={`world-map ${onPoint ? 'crosshair' : ''}`} onClick={onSvgClick}
        onMouseLeave={() => setHover(null)}>
        <rect width={W} height={H} className="ocean" />
        <g ref={gRef}>
          <path d={sphere} className="sphere" />
          <path d={grat} className="graticule" />
          {shapes.map(({ code, d }) => (
            <path key={code} data-code={code} d={d} className={cls(code)} style={fills[code] ? { fill: fills[code] } : undefined}
              onClick={handleCountry(code)} onMouseMove={hoverOn(code)} onMouseLeave={() => setHover(null)} />
          ))}
          {dots && dotList.filter((d) => isActive(d.code) || fills[d.code]).map((d) => (
            <circle key={d.code} cx={d.x} cy={d.y} r={4} className={`dot ${cls(d.code)}`}
              style={fills[d.code] ? { fill: fills[d.code] } : undefined} onClick={handleCountry(d.code)} onMouseMove={hoverOn(d.code)} />
          ))}
          {lines.map((l, i) => (
            <path key={i} className="guess-line" d={path({ type: 'LineString', coordinates: [[l.from[1], l.from[0]], [l.to[1], l.to[0]]] }) ?? ''} />
          ))}
          {pins.map((p, i) => {
            const xy = projection([p.lng, p.lat]);
            if (!xy) return null;
            return (
              <g key={i} data-pin="" data-x={xy[0]} data-y={xy[1]} transform={`translate(${xy[0]},${xy[1]})`} className={`pin pin-${p.type}`}>
                {p.type === 'actual'
                  ? <><circle r={9} className="pin-halo" /><circle r={5.5} className="pin-head" /></>
                  : <><path d="M0 0 C -2 -6 -8 -10 -8 -16 A 8 8 0 1 1 8 -16 C 8 -10 2 -6 0 0 Z" className="pin-head" /><circle cy={-16} r={3} className="pin-eye" /></>}
                {p.label && <text y={p.type === 'actual' ? -14 : -28} className="pin-label">{p.label}</text>}
              </g>
            );
          })}
          {children}
        </g>
      </svg>
      <div className="map-tools">
        <button type="button" onClick={() => zoomBy(1.6)} aria-label="Zoom in">+</button>
        <button type="button" onClick={() => zoomBy(1 / 1.6)} aria-label="Zoom out">−</button>
        <button type="button" onClick={reset} aria-label="Reset view">⟲</button>
      </div>
      {hover && BY_CODE[hover.code] && (
        <div className="map-tip" style={{ left: hover.x, top: hover.y }}>
          <img src={`/flags/${hover.code}.svg`} alt="" /> {BY_CODE[hover.code].name}
        </div>
      )}
      {!world && <div className="map-loading">Loading map…</div>}
    </div>
  );
}

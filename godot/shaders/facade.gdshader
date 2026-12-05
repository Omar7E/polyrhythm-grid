shader_type spatial;
// Procedural building facade for box-shaped towers: a window grid in world space,
// glass that reflects a sky gradient, a lobby storey and a few lit interiors.
uniform vec4 frame_color : source_color = vec4(0.36, 0.38, 0.41, 1.0);
uniform vec4 glass_color : source_color = vec4(0.08, 0.13, 0.18, 1.0);
uniform vec4 lit_color : source_color = vec4(1.0, 0.78, 0.5, 1.0);
uniform float style = 0.0;      // 0 curtain wall, 1 concrete with punched windows, 2 brick, 3 hotel stone
uniform float seed = 0.0;
uniform float col_w = 2.2;
uniform float floor_h = 3.6;
uniform float lobby_h = 5.4;
uniform vec3 sky_top : source_color = vec3(0.32, 0.5, 0.78);
uniform vec3 sky_horizon : source_color = vec3(0.92, 0.82, 0.68);
uniform float night = 0.0;

varying vec3 wpos;
varying vec3 wnorm;

float h21(vec2 p) {
	p = fract(p * vec2(123.34, 456.21));
	p += dot(p, p + 45.32);
	return fract(p.x * p.y);
}

void vertex() {
	wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	wnorm = normalize((MODEL_MATRIX * vec4(NORMAL, 0.0)).xyz);
}

void fragment() {
	vec3 n = normalize(wnorm);
	vec3 alb;
	float rough = 0.85;
	float spec = 0.3;
	vec3 emit = vec3(0.0);
	if (n.y > 0.6) {
		// roof: gravel with a slightly lighter parapet
		float g = h21(floor(wpos.xz * 3.0));
		alb = vec3(0.2, 0.2, 0.21) * (0.85 + 0.3 * g);
	} else {
		vec3 t = normalize(vec3(-n.z, 0.0, n.x));
		float u = dot(wpos, t) / col_w;
		float lobby = step(wpos.y, lobby_h);
		float v = (wpos.y - lobby_h) / floor_h;
		vec2 cell = floor(vec2(u, v));
		vec2 f = fract(vec2(u, v));
		float r = h21(cell + vec2(seed * 7.13, seed * 3.7) + floor(n.xz * 2.0) * 19.0);
		float win;
		vec3 wall = frame_color.rgb;
		if (style < 0.5) {
			// curtain wall: thin mullions, a spandrel band at each floor
			win = step(0.05, f.x) * step(f.x, 0.95) * step(0.2, f.y) * step(f.y, 0.97);
		} else if (style < 1.5) {
			win = step(0.16, f.x) * step(f.x, 0.84) * step(0.3, f.y) * step(f.y, 0.86);
			wall *= 0.92 + 0.08 * h21(floor(wpos.xz * 0.7) + floor(wpos.y * 0.7));
		} else if (style < 2.5) {
			win = step(0.22, f.x) * step(f.x, 0.78) * step(0.28, f.y) * step(f.y, 0.85);
			// brick courses
			vec2 b = vec2(dot(wpos, t) * 4.0, wpos.y * 8.0);
			b.x += step(1.0, mod(floor(b.y), 2.0)) * 0.5;
			vec2 bf = fract(b);
			float mortar = step(bf.x, 0.06) + step(bf.y, 0.1);
			wall *= mix(0.85 + 0.3 * h21(floor(b)), 0.7, clamp(mortar, 0.0, 1.0));
			// lintel above each window
			win *= 1.0;
			wall = mix(wall, vec3(0.78, 0.72, 0.6), step(0.22, f.x) * step(f.x, 0.78) * step(0.85, f.y) * step(f.y, 0.92));
		} else {
			win = step(0.2, f.x) * step(f.x, 0.8) * step(0.25, f.y) * step(f.y, 0.88);
			wall *= 0.95 + 0.05 * h21(floor(wpos.xz * 2.0) + floor(wpos.y * 2.0));
			wall = mix(wall, wall * 0.75, step(0.94, f.y)); // cornice line per floor
		}
		if (lobby > 0.5) {
			// tall storefront glass with a dark frame
			float lu = fract(dot(wpos, t) / 4.0);
			win = step(0.04, lu) * step(lu, 0.96) * step(0.3, wpos.y) * step(wpos.y, lobby_h - 0.9);
			wall = mix(frame_color.rgb * 0.45, wall, 0.3);
			r = 0.9;
		}
		vec3 vdir = normalize(wpos - CAMERA_POSITION_WORLD);
		vec3 rf = reflect(vdir, n);
		vec3 sky = mix(sky_horizon, sky_top, clamp(rf.y * 1.6, 0.0, 1.0));
		sky = mix(sky * 0.35, sky, step(0.0, rf.y)); // below the horizon: the street
		float fres = 0.18 + 0.82 * pow(1.0 - clamp(dot(-vdir, n), 0.0, 1.0), 4.0);
		vec3 glass = glass_color.rgb * (0.75 + 0.5 * r);
		float lit = step(0.78 - night * 0.45, r) * (0.25 + night * 1.4);
		if (lobby > 0.5) lit = 0.55 + night;
		alb = mix(wall, glass, win);
		emit = win * (sky * fres * 0.55 + lit_color.rgb * lit * (1.0 - fres) * 0.6);
		rough = mix(0.85, 0.08, win);
		spec = mix(0.3, 0.9, win);
	}
	ALBEDO = alb;
	ROUGHNESS = rough;
	SPECULAR = spec;
	EMISSION = emit;
}

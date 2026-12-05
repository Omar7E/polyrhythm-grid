shader_type spatial;
// Ground cover in world space: two greens, dry patches and fine speckle so large fields don't look flat.
uniform vec3 green_a : source_color = vec3(0.2, 0.27, 0.11);
uniform vec3 green_b : source_color = vec3(0.28, 0.33, 0.14);
uniform vec3 dry : source_color = vec3(0.44, 0.39, 0.24);
varying vec3 wpos;

float h(vec2 p) { return fract(sin(dot(p, vec2(12.9898, 78.233))) * 43758.5453); }
float vnoise(vec2 p) {
	vec2 i = floor(p); vec2 f = fract(p);
	f = f * f * (3.0 - 2.0 * f);
	return mix(mix(h(i), h(i + vec2(1, 0)), f.x), mix(h(i + vec2(0, 1)), h(i + vec2(1, 1)), f.x), f.y);
}
void vertex() { wpos = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz; }
void fragment() {
	vec2 p = wpos.xz;
	float n1 = vnoise(p * 0.03) * 0.6 + vnoise(p * 0.11) * 0.3 + vnoise(p * 0.5) * 0.1;
	float n2 = vnoise(p * 0.017 + 40.0);
	vec3 c = mix(green_a, green_b, n1);
	c = mix(c, dry, smoothstep(0.55, 0.8, n2) * 0.7);
	c *= 0.85 + 0.3 * h(floor(p * 6.0));
	ALBEDO = c;
	ROUGHNESS = 0.95;
	SPECULAR = 0.2;
}

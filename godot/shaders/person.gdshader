shader_type spatial;
// Dresses the bare base body: a baked mask says where the top, trousers, shoes and inner shirt go.
uniform sampler2D albedo_tex : source_color, filter_linear_mipmap;
uniform sampler2D normal_tex : hint_normal, filter_linear_mipmap;
uniform sampler2D mask_tex : filter_linear_mipmap;
uniform vec4 top_color : source_color = vec4(0.12, 0.13, 0.16, 1.0);
uniform vec4 pants_color : source_color = vec4(0.10, 0.10, 0.12, 1.0);
uniform vec4 shoes_color : source_color = vec4(0.05, 0.04, 0.04, 1.0);
uniform vec4 inner_color : source_color = vec4(0.85, 0.85, 0.82, 1.0);
uniform vec4 skin_tint : source_color = vec4(1.0);
uniform float flash = 0.0;

float hash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }

void fragment() {
	vec3 skin = texture(albedo_tex, UV).rgb * skin_tint.rgb;
	vec4 m = texture(mask_tex, UV);
	// weave: a little high-frequency variation so cloth isn't flat plastic
	float weave = 0.93 + 0.07 * hash(floor(UV * 900.0));
	vec3 c = skin;
	c = mix(c, top_color.rgb * weave, m.r);
	c = mix(c, pants_color.rgb * weave, m.g);
	c = mix(c, shoes_color.rgb, m.b);
	c = mix(c, inner_color.rgb * weave, m.a);
	float cloth = clamp(m.r + m.g + m.b + m.a, 0.0, 1.0);
	ALBEDO = mix(c, vec3(1.0, 0.25, 0.2), flash);
	ROUGHNESS = mix(0.55, 0.9, cloth) - m.b * 0.45;
	NORMAL_MAP = mix(texture(normal_tex, UV).rgb, vec3(0.5, 0.5, 1.0), cloth * 0.85);
	SPECULAR = mix(0.5, 0.25, cloth);
}

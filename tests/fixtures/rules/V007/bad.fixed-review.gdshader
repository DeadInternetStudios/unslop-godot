shader_type spatial;
render_mode unshaded;

uniform vec4 tint : source_color = vec4(1.0);
uniform sampler2D albedo_tex : source_color;
uniform sampler2D dark_tex : source_color, hint_default_black;
uniform sampler2D mask_tex : hint_default_white;
uniform sampler2D flow_tex : hint_anisotropy;
uniform sampler2D normal_tex : hint_normal;

// WORLD_MATRIX and NORMALMAP in a comment are only words.
void vertex() {
	vec3 world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
	vec3 cam = INV_VIEW_MATRIX[3].xyz;
	vec3 view = VIEW_MATRIX[3].xyz;
}

void fragment() {
	ALBEDO = tint.rgb * texture(albedo_tex, UV).rgb;
	/* TRANSMISSION in a block comment, too. */
	NORMAL_MAP = texture(normal_tex, UV).rgb;
	NORMAL_MAP_DEPTH = 0.5;
	BACKLIGHT = vec3(0.2);
	ALPHA_SCISSOR_THRESHOLD = 0.5;
}

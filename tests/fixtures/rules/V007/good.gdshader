shader_type spatial;
render_mode unshaded, depth_prepass_alpha;

uniform vec4 tint : source_color = vec4(1.0);
uniform sampler2D albedo_tex : source_color, hint_default_black;
uniform sampler2D screen_texture : hint_screen_texture, repeat_disable, filter_nearest;
uniform sampler2D depth_texture : hint_depth_texture, repeat_disable, filter_nearest;

// The Godot 3 names only appear in comments: WORLD_MATRIX, hint_color, SCREEN_TEXTURE.
void vertex() {
	vec3 world = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xyz;
}

void fragment() {
	vec3 behind = texture(screen_texture, SCREEN_UV).rgb;
	float depth = texture(depth_texture, SCREEN_UV).x;
	ALBEDO = tint.rgb * texture(albedo_tex, UV).rgb + behind * depth;
	NORMAL_MAP = vec3(0.5, 0.5, 1.0);
	ALPHA_SCISSOR_THRESHOLD = 0.5;
}

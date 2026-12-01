shader_type spatial;
render_mode unshaded, depth_prepass_alpha;

uniform sampler2D screen_texture : hint_screen_texture, repeat_disable, filter_nearest;
uniform sampler2D depth_texture : hint_depth_texture, repeat_disable, filter_nearest;

void fragment() {
	vec3 behind = texture(screen_texture, SCREEN_UV).rgb;
	vec3 blur = textureLod(screen_texture, SCREEN_UV, 2.0).rgb;
	float depth = texture(depth_texture, SCREEN_UV).x;
	ALBEDO = mix(behind, blur, depth);
}

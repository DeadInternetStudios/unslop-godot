shader_type spatial;
render_mode unshaded, depth_draw_alpha_prepass; //~ V007

void fragment() {
	vec3 behind = texture(SCREEN_TEXTURE, SCREEN_UV).rgb; //~ V007
	vec3 blur = textureLod(SCREEN_TEXTURE, SCREEN_UV, 2.0).rgb; //~ V007
	float depth = texture(DEPTH_TEXTURE, SCREEN_UV).x; //~ V007
	ALBEDO = mix(behind, blur, depth);
}

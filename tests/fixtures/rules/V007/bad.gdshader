shader_type spatial;
render_mode unshaded;

uniform vec4 tint : hint_color = vec4(1.0); //~ V007
uniform sampler2D albedo_tex : hint_albedo; //~ V007
uniform sampler2D dark_tex : hint_black_albedo; //~ V007
uniform sampler2D mask_tex : hint_white; //~ V007
uniform sampler2D flow_tex : hint_aniso; //~ V007
uniform sampler2D normal_tex : hint_normal;

// WORLD_MATRIX and NORMALMAP in a comment are only words.
void vertex() {
	vec3 world = (WORLD_MATRIX * vec4(VERTEX, 1.0)).xyz; //~ V007
	vec3 cam = CAMERA_MATRIX[3].xyz; //~ V007
	vec3 view = INV_CAMERA_MATRIX[3].xyz; //~ V007
}

void fragment() {
	ALBEDO = tint.rgb * texture(albedo_tex, UV).rgb;
	/* TRANSMISSION in a block comment, too. */
	NORMALMAP = texture(normal_tex, UV).rgb; //~ V007
	NORMALMAP_DEPTH = 0.5; //~ V007
	TRANSMISSION = vec3(0.2); //~ V007
	ALPHA_SCISSOR = 0.5; //~ V007
}

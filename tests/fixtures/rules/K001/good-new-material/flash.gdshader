shader_type canvas_item;
uniform float flash = 0.0;
void fragment() { COLOR.rgb += vec3(flash); }

extends Sprite2D


func flicker(strength: float) -> void:
	material.set_shader_parameter("glow", strength) #~ K001

extends Camera2D

@onready var target: Node2D = get_node("../Player")

func _process(_delta: float) -> void:
	global_position = global_position.lerp(target.global_position, 0.1)

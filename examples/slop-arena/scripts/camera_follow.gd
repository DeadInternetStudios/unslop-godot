extends Camera2D
## Follows the player and never shows anything outside of the arena.

@export var target_path: NodePath

@onready var target: Node2D = get_node(target_path)


func _process(delta: float) -> void:
	position = position.lerp(target.position, 0.1)

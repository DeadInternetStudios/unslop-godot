extends Node2D

@onready var agent: NavigationAgent2D = $NavigationAgent2D


func _ready() -> void:
	agent.target_position = Vector2(190, 190)


func _physics_process(delta: float) -> void:
	if agent.is_navigation_finished():
		return
	global_position = global_position.move_toward(agent.get_next_path_position(), 100.0 * delta)

extends Node

func _ready() -> void:
	get_tree().auto_accept_quit = false  #~ X012
	process_mode = Node.PROCESS_MODE_ALWAYS

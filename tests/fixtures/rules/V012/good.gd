#! godot 4.3
extends Control

@onready var anim: AnimationPlayer = $AnimationPlayer

func _ready():
	auto_translate_mode = Node.AUTO_TRANSLATE_MODE_DISABLED
	anim.callback_mode_process = AnimationMixer.ANIMATION_CALLBACK_MODE_PROCESS_PHYSICS
	print(anim.root_node)

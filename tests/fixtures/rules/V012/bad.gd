#! godot 4.3
extends Control

@onready var anim: AnimationPlayer = $AnimationPlayer

func _ready():
	auto_translate = false  #~ V012
	anim.method_call_mode = 0  #~ V012
	anim.set_process_callback(AnimationPlayer.ANIMATION_PROCESS_PHYSICS)  #~ V012, V012
	print(anim.get_root())  #~ V012
	print(anim.get_root())

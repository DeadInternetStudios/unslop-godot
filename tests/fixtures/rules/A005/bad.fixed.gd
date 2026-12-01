#! godot 4.3
extends Node2D

func _ready():
	var player = get_node("Player")
	player.QueueFree()  #~ A005
	var t = get_tree().create_timer(1.0)
	print(t, Vector2.ZERO, Vector2.ONE)
	var p: Node2D = $Sprite
	print(p.position, p.global_position)
	p.visible = false
	print(Color.RED)
	print(Input.is_action_pressed("jump"))

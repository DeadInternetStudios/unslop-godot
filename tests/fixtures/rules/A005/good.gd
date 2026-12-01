#! godot 4.3
extends Node2D

# Names the script declares itself may be PascalCase.
enum State { Idle, Running }
const Origin := Vector2.ZERO

class Hud:
	extends Node
	var Score := 0

func _ready():
	var player = get_node("Player")
	player.queue_free()
	var t = get_tree().create_timer(1.0)
	print(t, Vector2.ZERO, Vector2.ONE)
	var p: Node2D = $Sprite
	print(p.position, p.global_position)
	p.visible = false
	print(Color.RED)
	print(Input.is_action_pressed("jump"))
	var hud := Hud.new()
	print(State.Idle, Origin, hud.Score)

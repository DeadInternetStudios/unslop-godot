#! godot 4.3
extends Node2D

func _ready():
	var player = get_node("Player")
	player.QueueFree()  #~ A005
	var t = get_tree().CreateTimer(1.0)  #~ A005
	print(t, Vector2.Zero, Vector2.One)  #~ A005, A005
	var p: Node2D = $Sprite
	print(p.Position, p.GlobalPosition)  #~ A005, A005
	p.Visible = false  #~ A005
	print(Color.Red)  #~ A005
	print(Input.IsActionPressed("jump"))  #~ A005

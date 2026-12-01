#! godot 4.3
extends Area2D

@onready var shape: CollisionShape2D = $CollisionShape2D

func _ready():
	body_entered.connect(_on_hit)

func _on_hit(body):
	set_deferred("monitoring", false)
	shape.set_deferred("disabled", true)

func _on_area_2d_body_entered(body):
	$CollisionShape2D.set_deferred("disabled", true)
	set_deferred("monitorable", false)

func _on_area_2d_area_exited(area):
	area.set_deferred("monitoring", false)

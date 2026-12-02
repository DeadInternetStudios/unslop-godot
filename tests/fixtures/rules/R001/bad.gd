#! godot 4.3
extends Area2D

@onready var shape: CollisionShape2D = $CollisionShape2D

func _ready():
	body_entered.connect(_on_hit)

func _on_hit(body):
	monitoring = false  #~ R001
	shape.disabled = true  #~ R001

func _on_area_2d_body_entered(body):
	$CollisionShape2D.disabled = true  #~ R001
	set_monitorable(false)  #~ R001

func _on_area_2d_area_exited(area):
	area.monitoring = false  #~ R001

func _on_body_entered(body):
	$CollisionShape2D.disabled = true  #~ R001

func _on_body_shape_exited(body_rid, body, body_shape_index, local_shape_index):
	monitoring = false  #~ R001

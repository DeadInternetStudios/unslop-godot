#! godot 4.3
extends Area2D

@onready var shape: CollisionShape2D = $CollisionShape2D

func _ready():
	body_entered.connect(_on_hit)

func _on_hit(body):
	set_deferred("monitoring", false)
	shape.set_deferred("disabled", true)
	call_deferred("set_monitorable", false)

func _on_area_2d_body_entered(body):
	$CollisionShape2D.set_deferred("disabled", true)

# Not a physics signal handler: the same assignments are fine here.
func disable_all():
	monitoring = false
	shape.disabled = true

func _on_body_entered(body):
	$CollisionShape2D.set_deferred("disabled", true)

func _on_online_body_count_changed():
	monitoring = false

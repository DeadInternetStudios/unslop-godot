extends Area2D

var direction := Vector2.RIGHT
var speed := 300.0
var damage := 1


func _ready():
	body_entered.connect(_on_body_entered)


func _physics_process(delta):
	position += direction * speed * delta


func _on_body_entered(body):
	if body.is_in_group("enemies"):
		body.hurt(damage)
		queue_free()

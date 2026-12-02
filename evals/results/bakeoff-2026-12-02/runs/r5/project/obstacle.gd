extends Area2D

signal hit

var speed := 120.0


func _ready():
	body_entered.connect(_on_body_entered)


func _process(delta):
	position.x -= speed * delta
	if position.x < -20:
		queue_free()


func _on_body_entered(body):
	if body.name == "Player":
		$CollisionShape2D.set_deferred("disabled", true)
		hit.emit()

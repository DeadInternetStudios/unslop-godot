extends Area2D
## A bat that patrols the arena from side to side.

@export var left_limit: float = 40.0
@export var right_limit: float = 920.0

var going_right := true

@onready var sprite: AnimatedSprite2D = $Body


func _ready() -> void:
	sprite.play("flying_right")


func _process(delta: float) -> void:
	if going_right:
		position.x += 2
		if position.x >= right_limit:
			going_right = false
			sprite.play("flying_left")
	else:
		position.x -= 2
		if position.x <= left_limit:
			going_right = true
			sprite.play("flying_right")


func _on_body_entered(body: Node2D) -> void:
	if body.has_method("take_damage"):
		body.take_damage(1)

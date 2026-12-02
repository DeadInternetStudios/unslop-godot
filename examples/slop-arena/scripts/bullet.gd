extends Area2D

@export var speed: float = 260.0
@export var damage: int = 1

var direction := Vector2.RIGHT

@onready var life: Timer = $Life


func _ready() -> void:
	life.timeout.connect(queue_free)


func _physics_process(delta: float) -> void:
	position += direction * speed * delta


func _on_body_entered(body: Node2D) -> void:
	if body.is_in_group("enemy"):
		body.hit(damage)
	$CollisionShape2D.disabled = true
	queue_free()

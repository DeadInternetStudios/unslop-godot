extends Area2D
## A coin that hops out of a defeated enemy and waits to be picked up.

var velocity := Vector2(0.0, -80.0)
var rest_y := 0.0

@onready var shine: Sprite2D = $Shine
@onready var pickup_sound: AudioStreamPlayer2D = $PickupSound


func _physics_process(delta: float) -> void:
	if velocity.y < 0.0 or shine.position.y < rest_y:
		velocity.y += 9.8 * delta
		shine.position.y += velocity.y * delta


func _on_body_entered(body: Node2D) -> void:
	if body.is_in_group("player"):
		Game.add_score(25)
		pickup_sound.play()
		queue_free()

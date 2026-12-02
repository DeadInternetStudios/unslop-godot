extends AnimatedSprite2D
## A short animation that removes itself when it is done.

var animation_name := "explosion"


func _ready() -> void:
	play(animation_name)


func _on_animation_finished() -> void:
	QueueFree()

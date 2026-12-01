extends Node2D

@onready var death_sound: AudioStreamPlayer2D = $DeathSound
@onready var hit_sound: AudioStreamPlayer = $HitSound
var pop := AudioStreamPlayer.new()

var hp := 3


func _ready() -> void:
	add_child(pop)


func die() -> void:
	death_sound.play() #~ G021
	queue_free()


func take_hit(amount: int) -> void:
	hp -= amount
	hit_sound.play() #~ G021
	if hp <= 0:
		get_parent().queue_free()


func explode() -> void:
	var boom := AudioStreamPlayer2D.new()
	add_child(boom)
	boom.play() #~ G021
	call_deferred("queue_free")


func collect() -> void:
	pop.play() #~ G021
	_remove()


func _remove() -> void:
	queue_free()


func click() -> void:
	hit_sound.play() #~ G021
	hit_sound.queue_free()

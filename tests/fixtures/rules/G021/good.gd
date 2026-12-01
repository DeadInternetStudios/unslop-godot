extends Node2D

@onready var death_sound: AudioStreamPlayer2D = $DeathSound
@onready var coin_sound: AudioStreamPlayer = $CoinSound
@onready var level_sound: AudioStreamPlayer = $"../LevelSound"
@onready var anim: AnimationPlayer = $Anim
@onready var sprite: AnimatedSprite2D = $Sprite
@export var shared_player: AudioStreamPlayer


func die() -> void:
	death_sound.play()
	hide()
	await death_sound.finished
	queue_free()


func die_later() -> void:
	death_sound.play()
	await get_tree().create_timer(2.0).timeout
	queue_free()


func pick_up() -> void:
	coin_sound.play()
	coin_sound.reparent(get_tree().current_scene)
	queue_free()


func hit(body: Node) -> void:
	death_sound.play()
	body.queue_free()


func from_export() -> void:
	shared_player.play()
	queue_free()


func from_level() -> void:
	level_sound.play()
	queue_free()


func either(loud: bool) -> void:
	if loud:
		death_sound.play()
	else:
		queue_free()


func relay() -> void:
	death_sound.play()
	death_sound.finished.connect(queue_free)


func later() -> void:
	death_sound.play()
	get_tree().create_timer(2.0).timeout.connect(queue_free)


func guarded() -> void:
	death_sound.play()
	if not death_sound.playing:
		queue_free()


func animate() -> void:
	anim.play("die")
	sprite.play("explode")
	queue_free()


func deferred_free() -> void:
	death_sound.play()
	var done := func() -> void:
		queue_free()
	done.call_deferred()

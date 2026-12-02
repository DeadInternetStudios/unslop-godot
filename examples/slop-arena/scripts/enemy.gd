extends CharacterBody2D
class_name Enemy

signal died(where: Vector2, points: int)

const EFFECT := preload("res://scenes/effect.tscn")

@export var speed: float = 38.0
@export var hp: int = 3
@export var points: int = 10
@export var walk_animation: String = "running"

var target: Node2D
var path := PackedVector2Array()
var path_index := 0
var facing := "down"
var knockback := Vector2.ZERO

@onready var body: AnimatedSprite2D = $Body


func _ready() -> void:
	target = get_tree().get_first_node_in_group("player")
	var map := get_world_2d().navigation_map
	path = NavigationServer2D.map_get_path(map, global_position, target.global_position, true)


func _physics_process(delta: float) -> void:
	if target == null:
		return
	var aim := target.global_position - global_position
	if path.size() > path_index:
		aim = path[path_index] - global_position
		if aim.length() < 4.0:
			path_index += 1
	velocity = aim.normalized() * speed
	if knockback.length() > 1.0:
		position += knockback * delta
		knockback = knockback.move_toward(Vector2.ZERO, 300.0 * delta)
	move_and_slide()
	_update_animation()


func hit(damage: int) -> void:
	hp -= damage
	knockback = -velocity.normalized() * 90.0
	body.material.set_shader_parameter("flash", 1.0)
	Audio.play_sfx(preload("res://assets/audio/hit.wav"))
	await get_tree().create_timer(0.08).timeout
	body.material.set_shader_parameter("flash", 0.0)
	if hp <= 0:
		_die()


func _die() -> void:
	died.emit(global_position, points)
	Audio.play_sfx(preload("res://assets/audio/explosion.wav"))
	var blast := EFFECT.instantiate()
	blast.position = global_position
	blast.animation_name = "explosion"
	get_parent().add_child(blast)
	queue_free()


func _update_animation() -> void:
	if velocity.length() < 1.0:
		return
	if absf(velocity.x) > absf(velocity.y):
		facing = "right" if velocity.x > 0.0 else "left"
	else:
		facing = "down" if velocity.y > 0.0 else "up"
	body.play(walk_animation + "_" + facing)


func _on_hurtbox_body_entered() -> void:
	target.take_damage(1)


func _on_repath_timer_timeout() -> void:
	var map := get_world_2d().navigation_map
	path = NavigationServer2D.map_get_path(map, global_position, target.global_position, true)
	path_index = 0

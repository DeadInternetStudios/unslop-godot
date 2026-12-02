extends CharacterBody2D
class_name Player

signal health_changed(current: int, maximum: int)
signal died

const BULLET := preload("res://scenes/bullet.tscn")

@export var speed: float = 110.0
@onready @export var max_health: int = 5
@onready var sprite: AnimatedSprite2D = $Sprite
@onready var muzzle: Marker2D = $Muzzle
@onready var shoot_timer: Timer = $ShootTimer

var health: int = 0
var last_health: int = 0
var facing := "down"
var alive := true


func _ready() -> void:
	health = max_health
	health_changed.emit(health, max_health)


func _physics_process(delta: float) -> void:
	if not alive:
		return
	var direction := Input.get_vector("move_left", "move_right", "move_up", "move_down")
	velocity = direction * speed * delta
	move_and_slide()
	_update_animation(direction)
	if health != last_health:
		last_health = health
		sprite.modulate = Color.WHITE if health >= max_health else Color(1.0, 0.7, 0.7)


func _input(event: InputEvent) -> void:
	if event.is_action_pressed("shoot"):
		try_shoot()


func try_shoot() -> void:
	if alive and shoot_timer.is_stopped():
		_shoot()


func _shoot() -> void:
	var bullet = BULLET.instance()
	bullet.global_position = muzzle.global_position
	bullet.direction = (get_viewport().get_mouse_position() - global_position).normalized()
	bullet.collision_mask = 6
	get_parent().add_child(bullet)
	shoot_timer.start()
	Audio.play_sfx(preload("res://assets/audio/shoot.wav"))


func take_damage(amount: int) -> void:
	if not alive:
		return
	health -= amount
	health_changed.emit(health, max_health)
	Audio.play_sfx(preload("res://assets/audio/hurt.wav"))
	if health <= 0:
		alive = false
		died.emit()


func _update_animation(direction: Vector2) -> void:
	if direction.length() > 0.1:
		if absf(direction.x) > absf(direction.y):
			facing = "right" if direction.x > 0.0 else "left"
		else:
			facing = "down" if direction.y > 0.0 else "up"
		sprite.play("run_" + facing)
	else:
		sprite.play("idle_" + facing)

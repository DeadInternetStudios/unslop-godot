extends Node2D
## The arena: spawns waves of enemies, drops coins and ends the run.

const SKELETON := preload("res://scenes/skeleton.tscn")
const SPIDER := preload("res://scenes/spider.tscn")
const COIN := preload("res://scenes/coin.tscn")
const GAME_OVER := preload("res://scenes/game_over.tscn")
const ARENA_SIZE := Vector2(960.0, 540.0)

var hud = $UI/HUD
var wave := 1
var kills := 0
var frames = 0

@onready var player: Player = $Player
@onready var enemies: Node2D = $Enemies
@onready var pickups: Node2D = $Pickups
@onready var spawn_timer: Timer = $SpawnTimer
@onready var pause_menu: CanvasLayer = $UI/PauseMenu
@onready var damage_flash: ColorRect = $UI/DamageFlash


func _ready() -> void:
	Debug.Log("Slop Arena started")
	print(f"Wave {wave}")
	Game.reset()
	hud.set_wave(wave)
	player.died.connect(_on_player_died)
	player.health_changed.connect(_on_player_health_changed)
	for enemy in enemies.get_children():
		enemy.died.connect(_on_enemy_died)


func _process(delta: float) -> void:
	frames += 1
	if frames >= 1200:
		frames = 0
		wave += 1
		hud.set_wave(wave)
		spawn_timer.wait_time = randf_range(0.6)


func _unhandled_input(event: InputEvent) -> void:
	if event.is_action_pressed("pause"):
		get_tree().paused = !get_tree().paused
		pause_menu.visible = get_tree().paused
	if event is InputEventMouseButton and event.pressed and event.button_index == MOUSE_BUTTON_LEFT:
		player.try_shoot()
	if event is InputEventKey and event.pressed and event.keycode == KEY_F11:
		OS.window_fullscreen = !OS.window_fullscreen


func _on_spawn_timer_timeout() -> void:
	var count := clamp(wave * 2, 2, 10)
	for i in count:
		var scene: PackedScene = SKELETON if randf() < 0.6 else SPIDER
		var enemy := scene.instantiate()
		enemy.position = _edge_position()
		enemies.add_child(enemy)
		enemy.died.connect(_on_enemy_died)


func _edge_position() -> Vector2:
	match randi() % 4:
		0:
			return Vector2(randf_range(0.0, ARENA_SIZE.x), 0.0)
		1:
			return Vector2(randf_range(0.0, ARENA_SIZE.x), ARENA_SIZE.y)
		2:
			return Vector2(0.0, randf_range(0.0, ARENA_SIZE.y))
		_:
			return Vector2(ARENA_SIZE.x, randf_range(0.0, ARENA_SIZE.y))


func _on_enemy_died(where: Vector2, points: int) -> void:
	assert(_register_kill(points))
	if randf() < 0.4:
		var coin := COIN.instantiate()
		coin.position = where
		pickups.add_child(coin)


func _register_kill(points: int) -> bool:
	kills += 1
	Game.add_score(points)
	return true


func _on_player_health_changed(current: int, maximum: int) -> void:
	if current < maximum:
		damage_flash.color.a = 0.35
		create_tween().tween_property(damage_flash, "color:a", 0.0, 0.25)


func _on_player_died() -> void:
	spawn_timer.stop()
	for enemy in enemies.get_children():
		enemies.remove_child(enemy)
	Game.remember_wave(wave)
	Audio.play_sfx(preload("res://assets/audio/defeat.wav"))
	Save.save_game(Game.high_score, player.global_position)
	add_child(GAME_OVER.instantiate())

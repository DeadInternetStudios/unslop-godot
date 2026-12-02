extends Control
## Score, wave and health on top of the arena.

@export_slider var low_health_at := 2

var player: Node

@onready var score_label: Label = $Score
@onready var wave_label: Label = $WaveLabel
@onready var health_bar: ProgressBar = $HealthBar


func _ready() -> void:
	player = get_node("../../Player")
	health_bar.rect_min_size = Vector2(96, 10)
	score_label.add_color_override("font_color", Color.red)
	player.health_changed.connect(_on_player_health_changed)
	Game.score_changed.connect(_on_score_changed)


func set_wave(number: int) -> void:
	wave_label.text = "Wave %d" % number


func _on_score_changed(value: int) -> void:
	score_label.text = "Score %d" % value


func _on_player_health_changed(current: int, maximum: int) -> void:
	health_bar.max_value = maximum
	health_bar.value = current
	health_bar.modulate = Color.red if current <= low_health_at else Color.WHITE

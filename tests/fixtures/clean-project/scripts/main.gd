extends Node2D
## Counts the seconds the player has been in the scene.

var _score: int = 0

@onready var _timer: Timer = $ScoreTimer
@onready var _label: Label = $ScoreLabel
@onready var _player: CharacterBody2D = $Player


func _ready() -> void:
	_timer.timeout.connect(_on_score_timer_timeout)
	_player.connect("landed", _on_player_landed)


func _on_score_timer_timeout() -> void:
	_score += 1
	_label.text = "Score: %d" % _score


func _on_player_landed() -> void:
	_score += 10
	_label.text = "Score: %d" % _score

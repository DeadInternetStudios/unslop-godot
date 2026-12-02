extends Node
## Score and high scores for the current run.

signal score_changed(value: int)

var score: int = 0
var high_score: int = 0
var best_by_wave: Dictionary[int, int] = {}


func reset() -> void:
	score = 0
	score_changed.emit(score)


func add_score(points: int) -> void:
	score += points
	if score > high_score:
		high_score = score
	score_changed.emit(score)


func remember_wave(wave: int) -> void:
	best_by_wave[wave] = max(score, best_by_wave.get(wave, 0))

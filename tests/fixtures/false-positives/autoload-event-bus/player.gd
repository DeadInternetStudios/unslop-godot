extends CharacterBody2D

# An event bus, settings and other global services as autoloads are fine.
func die():
	Events.player_died.emit()
	Events.score_changed.emit(10)
	print(Settings.volume)

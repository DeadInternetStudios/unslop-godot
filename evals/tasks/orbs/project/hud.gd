extends CanvasLayer

onready var label = $Label


func set_score(value):
	label.text = "Score: " + str(value)
	label.rect_position = Vector2(8, 8)

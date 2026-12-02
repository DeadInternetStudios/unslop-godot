extends CanvasLayer

@onready var label = $Label


func set_score(value):
	label.text = "Score: " + str(value)
	label.position = Vector2(8, 8)

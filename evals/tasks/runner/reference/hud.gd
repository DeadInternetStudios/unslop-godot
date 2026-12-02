extends CanvasLayer

@onready var label: Label = $Label


func show_score(value: int) -> void:
	var best: int = Save.data["best"]
	label.text = "Score %d  Best %d" % [value, best]

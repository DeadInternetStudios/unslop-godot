extends ColorRect

func _ready() -> void:
	hide()

func fade_out() -> void:
	show()
	create_tween().tween_property(self, "color:a", 1.0, 0.5)

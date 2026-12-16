#! godot 4.8
extends SpinBox

func _ready() -> void:
	format = ""
	format = "%s"
	format = "%% %d"
	format = "EUR %+.2f"
	format = "%05.2f%%"
	format = "%-5s"
	format = "%x"
	format = tr("SECONDS")
	var format := "{value} ms"
	print(format)

func apply_to(unknown, text: String) -> void:
	unknown.format = "%d%"
	self.format = text

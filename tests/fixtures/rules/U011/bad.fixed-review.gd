#! godot 4.8
extends SpinBox

func _ready() -> void:
	format = "%d%%"
	self.format = "{value} ms" #~ U011
	set_format("%s / %s") #~ U011

func configure(level: SpinBox) -> void:
	level.format = 'Gain %05.2f%%'
	level.set_format("%%") #~ U011

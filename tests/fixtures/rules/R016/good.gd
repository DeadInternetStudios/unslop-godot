extends Node

signal died(who: Node, cause: String)
signal moved

@onready var play_button: Button = $PlayButton
@onready var hurtbox: Area2D = $Hurtbox
@onready var loose = $Loose
var timer := Timer.new()

func _ready() -> void:
	play_button.pressed.connect(_on_play_pressed)
	play_button.pressed.connect(_on_slot_pressed.bind(3))
	play_button.toggled.connect(_on_toggled)
	hurtbox.body_entered.connect(_on_body_entered)
	hurtbox.body_entered.connect(_on_body_with_id.bind(7))
	hurtbox.body_entered.connect(_on_nothing.unbind(1))
	hurtbox.body_entered.connect(Callable(self, "_on_body_entered"))
	hurtbox.connect("area_entered", _on_area_entered)
	timer.timeout.connect(_on_timer_timeout)
	timer.timeout.connect(func(): print("tick"))
	died.connect(_on_died)
	died.connect(func(who, cause): print(who, cause))
	moved.connect(_on_moved)
	loose.some_signal.connect(_on_whatever)
	play_button.pressed.connect(_on_optional)

func _on_play_pressed() -> void:
	pass

func _on_slot_pressed(slot: int) -> void:
	print(slot)

func _on_toggled(on: bool) -> void:
	print(on)

func _on_body_entered(body: Node2D) -> void:
	print(body)

func _on_body_with_id(body: Node2D, id: int) -> void:
	print(body, id)

func _on_nothing() -> void:
	pass

func _on_area_entered(area: Area2D) -> void:
	print(area)

func _on_timer_timeout() -> void:
	pass

func _on_died(who: Node, cause: String) -> void:
	print(who, cause)

func _on_moved() -> void:
	pass

func _on_whatever(a, b, c) -> void:
	print(a, b, c)

func _on_optional(extra = 1) -> void:
	print(extra)

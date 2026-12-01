extends Node

signal died(who: Node, cause: String)

@onready var play_button: Button = $PlayButton
@onready var hurtbox: Area2D = $Hurtbox
var timer := Timer.new()
var http := HTTPRequest.new()

func _ready() -> void:
	play_button.pressed.connect(_on_play_pressed)
	hurtbox.body_entered.connect(_on_hurtbox_body_entered)
	hurtbox.area_entered.connect(_on_hurtbox_area_entered)
	timer.timeout.connect(_on_timer_timeout)
	http.request_completed.connect(_on_request_completed)
	died.connect(_on_died)
	play_button.pressed.connect(func(a): print(a)) #~ R016

func _on_play_pressed(id) -> void: #~ R016
	print(id)

func _on_hurtbox_body_entered(_body) -> void:
	print("hit")

func _on_hurtbox_area_entered(area: Area2D) -> void:
	print(area)

func _on_timer_timeout() -> void:
	print("tick")

func _on_request_completed(result, _response_code, _headers, _body) -> void:
	print(result)

func _on_died(who, _cause) -> void:
	print(who)

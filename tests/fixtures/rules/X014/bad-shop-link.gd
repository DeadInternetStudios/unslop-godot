extends Control

func _on_buy_pressed() -> void:
	OS.shell_open("https://example.itch.io/my-game")  #~ X014

func _on_credits_pressed() -> void:
	OS.shell_open("https://example.com/credits")

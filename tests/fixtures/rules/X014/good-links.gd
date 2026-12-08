extends Control

func _on_credits_pressed() -> void:
	OS.shell_open("https://example.com/credits")

func _on_wiki_pressed() -> void:
	OS.shell_open("https://example.com/wiki")

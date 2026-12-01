#! godot 4.7
extends Node

# `String % Variant` is a String from 4.7 on and a Variant before: no verdict either way.
func label(value):
	var text := "score: %d" % value
	var line := "%s: %s" % [value, value]
	return [text, line]

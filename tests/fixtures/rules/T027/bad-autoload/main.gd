extends Node

var game: Game

func _ready():
	Game.add(5)
	print(Settings.volume, Game.score)

extends Node

var game: Game

func _ready():
	Game.add(Game.bonus())
	print(game, Game.score)

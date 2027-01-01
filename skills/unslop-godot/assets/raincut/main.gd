## The game loop binds the duel rules to the stage, input, menus and sound.
extends Node

const Combat = preload("res://combat.gd")
const Stage = preload("res://addons/wet_pixels/stage.gd")
const Interface = preload("res://hud.gd")
const Sparks = preload("res://sparks.gd")
const SAVE := "user://raincut.cfg"
const MUSIC = preload("res://sounds/raincut.mp3")
const RAIN = preload("res://sounds/rain.mp3")
const CUT = preload("res://sounds/cut.wav")
const STEEL = preload("res://sounds/steel.wav")
const KEYS := {
	"cut": [KEY_J], "parry": [KEY_K], "dash": [KEY_SPACE],
	"left": [KEY_A, KEY_LEFT], "right": [KEY_D, KEY_RIGHT],
	"mute": [KEY_M], "pause": [KEY_ESCAPE, KEY_P],
}

@onready var stage: Stage = $Stage
@onready var hud: Interface = $HUD
@onready var sparks: Sparks = $Sparks

var fight: Combat
var screen := "title"
var total := 0
var best := 0
var survival_best := 0
var audio_enabled := false
var rendered := DisplayServer.get_name() != "headless"
var finish_ticks := 0
var missed_ticks := 0
var missed_pose := ""
var missed_face := 1
var settings := ConfigFile.new()
var score: AudioStreamPlayer
var rain: AudioStreamPlayer
var cut: AudioStreamPlayer
var steel: AudioStreamPlayer


func _ready() -> void:
	process_mode = Node.PROCESS_MODE_ALWAYS
	for key in KEYS:
		if not InputMap.has_action(key):
			InputMap.add_action(key)
			for code in KEYS[key]:
				var button := InputEventKey.new()
				button.physical_keycode = code
				InputMap.action_add_event(key, button)
	if settings.load(SAVE) == OK:
		best = settings.get_value("game", "one_cut_best", 0)
		survival_best = settings.get_value("game", "one_cut_survival", 0)
		hud.loud = settings.get_value("game", "sound", true)
		hud.violence = settings.get_value("game", "blood", true)
	score = _channel(MUSIC, -7.0)
	rain = _channel(RAIN, -5.0)
	cut = _channel(CUT, -2.0)
	steel = _channel(STEEL, -5.0)
	hud.choose.connect(_choose)
	stage.set_process(false)
	stage.defer_updates = true
	_title()


func _channel(stream: AudioStream, volume: float) -> AudioStreamPlayer:
	if stream is AudioStreamMP3:
		stream.loop = true
	var player := AudioStreamPlayer.new()
	player.stream = stream
	player.volume_db = volume
	player.max_polyphony = 3
	add_child(player)
	return player


func _sync_audio() -> void:
	var capturing := not Engine.get_write_movie_path().is_empty()
	audio_enabled = hud.loud and (AudioServer.get_driver_name() != "Dummy" or capturing)
	if not audio_enabled:
		for player in [rain, score, cut, steel]:
			player.stop()
		return
	if not rain.playing:
		rain.play()
	if screen == "battle" and not fight.ended and not score.playing:
		score.volume_db = -7.0
		score.play()
	score.stream_paused = screen == "paused"
	if screen in ["title", "lost"]:
		score.stop()


func _save() -> void:
	settings.set_value("game", "sound", hud.loud)
	settings.set_value("game", "blood", hud.violence)
	settings.set_value("game", "one_cut_best", best)
	settings.set_value("game", "one_cut_survival", survival_best)
	settings.save(SAVE)


func _screen(next: String) -> void:
	screen = next
	get_tree().paused = next == "paused"
	hud.layout(screen, fight, total, survival_best if fight.wave else best)
	_sync_audio()


func _title() -> void:
	fight = Combat.new(Combat.RIVALS.size() - 1)
	total = 0
	missed_ticks = 0
	sparks.clear()
	stage.restore_light("rim")
	stage.set_weather({"rain": 0.47}, 0.35)
	_screen("title")


func _duel(index: int, wave := 0) -> void:
	fight = Combat.new(index, wave)
	fight.effect.connect(_effect)
	score.volume_db = -7.0
	finish_ticks = 0
	missed_ticks = 0
	hud.flash_ticks = 0
	sparks.clear()
	stage.set_weather({"rain": fight.rival.rain}, 0.8)
	stage.set_light("rim", fight.rival.rim, 2.1, 180, 0)
	_screen("battle")


func _choose(action: String) -> void:
	match action:
		"start":
			total = 0
			_duel(0)
		"survival":
			total = 0
			_duel(0, 1)
		"next":
			total += fight.score
			if fight.wave:
				_duel((fight.duel + 1) % Combat.RIVALS.size(), fight.wave + 1)
			else:
				_duel(fight.duel + 1)
		"pause":
			_screen("paused")
		"resume":
			_screen("battle")
		"title":
			_title()
		"sound":
			hud.loud = not hud.loud
			_save()
			_screen(screen)
		"blood":
			hud.violence = not hud.violence
			if not hud.violence:
				sparks.clear()
			_save()
			_screen(screen)
		"guide":
			_screen("guide")
		"cut", "guard", "dash":
			if screen == "battle":
				fight.press(action)


func _unhandled_input(event: InputEvent) -> void:
	if not event.is_pressed() or event.is_echo():
		return
	if event.is_action_pressed("mute"):
		_choose("sound")
	elif event.is_action_pressed("pause"):
		if screen == "battle":
			_choose("pause")
		elif screen == "paused":
			_choose("resume")
		elif screen != "title":
			_choose("title")
	elif screen == "battle":
		if event.is_action_pressed("cut"):
			fight.press("cut")
		elif event.is_action_pressed("parry"):
			fight.press("guard")
		elif event.is_action_pressed("dash"):
			fight.press("dash")
	elif event.is_action_pressed("ui_accept"):
		var primary := {"title": "start", "guide": "title", "paused": "resume",
			"lost": "survival" if fight.wave else "start", "won": "next", "cleared": "start"}
		_choose(primary[screen])


func _effect(kind: String, x: float, side: int) -> void:
	if kind == "evade":
		# Let the edge pass through empty air before the rival turns around.
		missed_ticks = 7
		missed_pose = "sweep" if fight.intent == "sweep" else "cut"
		missed_face = side
		return
	if kind == "swing":
		if audio_enabled:
			cut.volume_db = -5.0
			cut.pitch_scale = randf_range(0.92, 1.08)
			cut.play()
		return
	if audio_enabled:
		# Contact follows the swing in the same tick, before the next audio mix.
		if kind in ["finish", "wound"]:
			cut.pitch_scale = 0.7
			cut.volume_db = -1.0
		elif kind in ["parry", "perfect", "block"]:
			cut.volume_db = -10.0
			steel.pitch_scale = 1.12 if kind == "perfect" else 0.92
			steel.play()
	match kind:
		"perfect":
			hud.announce("Guard broken")
		"parry":
			hud.announce("Parried")
		"block":
			hud.announce("Blocked")
		"finish":
			score.volume_db = -15.0
			hud.announce("Killing stroke" if fight.counter else "Back cut")
		"wound":
			score.volume_db = -22.0
			hud.announce(fight.death_hint)
	if rendered:
		sparks.spray(kind, x, side, hud.violence)
		stage.footstep(Vector2(x, 134), 1.4, side, 1.2)


func _actor(id: String, actor: Combat.Fighter, prefix: String, y: int) -> void:
	var foot := Vector2i(roundi(actor.x), y)
	var pose := actor.pose
	var age := actor.age
	var face := actor.face
	if fight.freeze and not fight.ended and not fight.deflect:
		# The rules already know the next attack. Hold both blades at contact.
		pose = "guard" if actor == fight.hero else "cut"
		age = Combat.FIRST
	elif actor == fight.foe and missed_ticks and not fight.ended:
		pose = missed_pose
		age = Combat.FIRST + 7 - missed_ticks
		face = missed_face
	elif actor == fight.foe and fight.deflect and actor.pose != "cut":
		pose = "guard"
	elif actor == fight.foe and fight.intent == "sweep":
		if pose == "ready":
			pose = "low"
		elif pose == "cut":
			pose = "sweep"
	if fight.ended and actor.alive and actor.age >= Combat.END:
		pose = "idle"
	stage.place_actor(id, foot)
	stage.flip_actor(id, face == -1)
	stage.play_actor(id, prefix + pose)
	stage.pose_actor(id, roundi(age * 1000.0 / 60.0))
	if fight.freeze == 0 and ((pose == "run" and actor.age % 22 == 0) or (pose == "dash" and actor.age % 3 == 0)):
		stage.footstep(foot, 0.8, actor.face)


func _physics_process(delta: float) -> void:
	if screen == "paused":
		return
	if rendered:
		sparks.advance()
	if screen == "battle":
		missed_ticks = maxi(0, missed_ticks - 1)
		var axis := int(Input.is_action_pressed("right")) - int(Input.is_action_pressed("left"))
		fight.tick(axis)
		if fight.ended:
			finish_ticks += 1
			if finish_ticks == 62:
				_complete()
	elif screen in ["title", "guide"]:
		fight.hero.age += 1
		fight.foe.age += 1
	hud.advance()
	# The water simulation and light cache have no bearing on the rules or cues.
	if not rendered:
		return
	_actor("reed", fight.hero, "", 135)
	_actor("oni", fight.foe, fight.rival.prefix, 134)
	stage.move_light("contact", Vector2(sparks.origin.x, 137), 22)
	stage.set_light("contact", sparks.tint, sparks.power, 68.0, sparks.power * 0.1)
	stage.advance(delta)


func _complete() -> void:
	if fight.wave:
		survival_best = maxi(survival_best, total + fight.score)
	else:
		best = maxi(best, total + fight.score)
	_save()
	if not fight.hero.alive:
		_screen("lost")
	elif not fight.wave and fight.duel == Combat.RIVALS.size() - 1:
		_screen("cleared")
	else:
		_screen("won")

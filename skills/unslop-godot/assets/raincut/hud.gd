## All controls have real text so a playtest can use the same buttons as a player.
extends CanvasLayer

signal choose(action: String)

const Combat = preload("res://combat.gd")
const FACE = preload("res://letters.fnt")
const TITLE = preload("res://title.png")
const INK := Color("#090b16")
const PAPER := Color("#fff3d4")
const MUTED := Color("#b8c2d4")
const GOLD := Color("#ffc164")
const SKY := Color("#86f7ff")
const RED := Color("#ff5742")
const GLASS := Color("#0a0c19e6")

var paper := Node2D.new()
var controls := Control.new()
var screen := ""
var fight: Combat
var points: Label
var cue: Label
var callout: Label
var cue_color := GOLD
var cue_fill := 0.0
var cue_ready := false
var active_key := 0
var beat := 0
var loud := true
var violence := true
var total := 0
var best := 0
var flash := ""
var flash_ticks := 0


func _ready() -> void:
	add_child(paper)
	paper.draw.connect(_paint)
	add_child(controls)
	controls.name = "Controls"
	controls.mouse_filter = Control.MOUSE_FILTER_IGNORE
	controls.size = Vector2(320, 180)


func _place(node: Control, x: int, y: int, wide: int, tall: int) -> void:
	node.position = Vector2(x, y)
	node.add_theme_font_override("font", FACE)
	node.add_theme_font_size_override("font_size", 7)
	controls.add_child(node, true)
	node.size = Vector2(wide, tall)


func _text(words: String, x: int, y: int, wide: int, color := PAPER, align := HORIZONTAL_ALIGNMENT_CENTER) -> Label:
	var label := Label.new()
	label.text = words
	label.mouse_filter = Control.MOUSE_FILTER_IGNORE
	label.horizontal_alignment = align
	label.add_theme_color_override("font_color", color)
	label.add_theme_color_override("font_shadow_color", INK)
	label.add_theme_constant_override("shadow_offset_x", 0)
	label.add_theme_constant_override("shadow_offset_y", 1)
	_place(label, x, y, wide, 8)
	return label


func _line(words: String, y: int, color := PAPER) -> Label:
	return _text(words, 0, y, 320, color)


func _style(bg: Color, edge: Color) -> StyleBoxFlat:
	var style := StyleBoxFlat.new()
	style.bg_color = bg
	style.set_content_margin_all(0)
	style.border_color = edge
	style.border_width_bottom = 1
	return style


func _button(words: String, action: String, x: int, y: int, wide: int, tall: int, main := false) -> Button:
	var button := Button.new()
	button.name = action.capitalize().replace(" ", "")
	button.text = words
	button.focus_mode = Control.FOCUS_NONE
	button.mouse_default_cursor_shape = Control.CURSOR_POINTING_HAND
	button.add_theme_stylebox_override("normal", _style(Color("#b6242e"), RED) if main else _style(GLASS, Color("#495065")))
	button.add_theme_stylebox_override("hover", _style(Color("#d23129") if main else Color("#412233"), GOLD))
	button.add_theme_stylebox_override("pressed", _style(Color("#791b28"), INK))
	button.add_theme_color_override("font_color", PAPER if main else MUTED)
	button.add_theme_color_override("font_hover_color", Color.WHITE)
	button.add_theme_color_override("font_pressed_color", GOLD)
	_place(button, x, y, wide, tall)
	button.pressed.connect(choose.emit.bind(action))
	return button


func _primary(words: String, action: String, y: int) -> void:
	_button(words, action, 111, y, 98, 20, true)


func _options(y: int) -> void:
	_button("Sound on" if loud else "Sound off", "sound", 77, y, 80, 16)
	_button("Blood on" if violence else "Blood off", "blood", 163, y, 80, 16)


func layout(next: String, battle: Combat, previous_points: int, record: int) -> void:
	screen = next
	fight = battle
	total = previous_points
	best = record
	for child in controls.get_children():
		controls.remove_child(child)
		child.queue_free()
	match screen:
		"title":
			_line("One cut kills", 72)
			_primary("Draw blade", "start", 137)
			_button("How to play", "guide", 116, 159, 88, 16)
			_button("Sound on" if loud else "Sound off", "sound", 247, 6, 66, 15)
			_button("Survival", "survival", 7, 6, 66, 15)
		"guide":
			_line("One cut kills either fighter.", 19, PAPER)
			_line("Wait for NOW above your rival.", 35, MUTED)
			_line("Gold      K      Parry", 49, GOLD)
			_line("Red     Space    Dash ", 62, RED)
			_line("Blue      J      Cut  ", 75, SKY)
			_line("A / D to move. Parry at the last", 91, MUTED)
			_line("instant to break their guard.", 102, MUTED)
			_line("Three duels. One life.", 114)
			_options(125)
			_primary("Back", "title", 145)
		"battle":
			_text("Reed", 10, 6, 104, SKY, HORIZONTAL_ALIGNMENT_LEFT)
			_text(fight.rival.name, 206, 6, 104, RED, HORIZONTAL_ALIGNMENT_RIGHT)
			_line("Wave %d" % fight.wave if fight.wave else "Duel %d / %d" % [fight.duel + 1, Combat.RIVALS.size()], 6)
			points = _line("%05d" % (total + fight.score), 18, GOLD)
			callout = _line("", 36)
			cue = _text("", 0, 62, 70)
			_button("Pause", "pause", 9, 155, 44, 18)
			for item in [["Cut", "cut", "J", 86], ["Parry", "guard", "K", 151], ["Dash", "dash", "Space", 216]]:
				var x: int = item[3]
				_text(item[2], x, 144, 60)
				var button := _button(item[0], item[1], x, 154, 60, 20)
				button.action_mode = BaseButton.ACTION_MODE_BUTTON_PRESS
			update_cue()
		"paused":
			_line("Paused", 36, GOLD)
			var round_name := "Wave %d" % fight.wave if fight.wave else "Duel %d" % (fight.duel + 1)
			_line("%s    %s" % [round_name, fight.rival.name], 53)
			_primary("Resume", "resume", 72)
			_options(100)
			_button("End run", "title", 117, 124, 86, 17)
		"lost", "won", "cleared":
			var victory := screen != "lost"
			var headline := "Shrine cleared" if screen == "cleared" else "Duel won" if victory else "You fell"
			_line(headline, 34, GOLD if victory else RED)
			if not victory:
				_line(fight.death_hint, 50)
				var progress := "Wave %d" % fight.wave if fight.wave else "Duel %d" % (fight.duel + 1)
				_line("%s    %s" % [progress, fight.rival.name], 67, MUTED)
			else:
				if screen == "cleared":
					_line("%d duels. One life." % Combat.RIVALS.size(), 50)
				elif fight.wave:
					_line("Wave %d    %s" % [fight.wave, fight.rival.name], 50)
				else:
					_line("%s defeated" % fight.rival.name, 50)
				_line("Parries %d   Dodges %d" % [fight.parries, fight.dodges], 67, MUTED)
			_line("Score %05d    Best %05d" % [fight.score + total, best], 82, GOLD)
			if screen == "won":
				_primary("Next wave" if fight.wave else "Next duel", "next", 99)
			elif screen == "cleared":
				_primary("Play again", "start", 99)
			else:
				_primary("New run", "survival" if fight.wave else "start", 99)
			_button("Title", "title", 126, 124, 68, 16)
	paper.queue_redraw()


func announce(what: String) -> void:
	flash = what
	flash_ticks = 34


func update_cue() -> void:
	points.text = "%05d" % (total + fight.score)
	callout.text = flash if flash_ticks > 0 else ""
	flash_ticks = maxi(0, flash_ticks - 1)
	var foe := fight.foe
	cue.visible = false
	if fight.ended:
		return
	if fight.opening > 0:
		_tell("Cut", SKY, float(fight.opening) / Combat.OPEN_TICKS, true)
	elif foe.pose == "ready" or (foe.pose == "cut" and foe.age < Combat.FIRST):
		var sweep := fight.intent == "sweep"
		var duration := fight.windup + Combat.FIRST
		var elapsed := foe.age if foe.pose == "ready" else fight.windup + foe.age
		var window := Combat.DASH_TICKS if sweep else Combat.PARRY_TICKS
		var repeated: bool = fight.pattern_index > 1 and fight.rival.pattern[fight.pattern_index - 2] == "slash"
		var verb := "Dash" if sweep else "Again" if repeated else "Parry"
		_tell(verb, RED if sweep else GOLD, float(elapsed) / duration, duration - elapsed <= window)


func _tell(verb: String, color: Color, progress: float, ready: bool) -> void:
	cue_color = color
	active_key = 86 if verb == "Cut" else 216 if verb == "Dash" else 151
	cue_fill = progress
	cue_ready = ready
	cue.visible = true
	cue.position.x = clampi(roundi(fight.foe.x) - 35, 3, 247)
	cue.text = verb + (" now" if ready else "")
	cue.add_theme_color_override("font_color", INK if ready else color)


func advance() -> void:
	beat += 1
	if screen == "battle":
		update_cue()
	paper.queue_redraw()


func _box(x: int, y: int, wide: int, tall: int, color: Color) -> void:
	paper.draw_rect(Rect2(x, y, wide, tall), color)


func _diamond(x: int, y: int, color: Color) -> void:
	for i in range(-2, 3):
		_box(x - 2 + absi(i), y + i, 5 - 2 * absi(i), 1, color)


func _katana(x: int, side: int, alive: bool, color: Color) -> void:
	# One blade for each life. The broken tip falls away on the fatal frame.
	var ink := color if alive else Color("#786877")
	var hilt := x + 20 * side
	var tip := hilt + (77 if alive else 26) * side
	paper.draw_line(Vector2(x, 20), Vector2(hilt, 20), ink, 3.0)
	for i in range(5):
		var wrap := x + (2 + 4 * i) * side
		_box(wrap, 19, 2, 2, INK)
	_box(hilt - 1, 16, 2, 8, GOLD if alive else ink)
	_box(mini(hilt, tip) + (2 if side == 1 else 0), 19, absi(tip - hilt) - 1, 2, ink)
	if alive:
		_box(mini(hilt, tip) + (2 if side == 1 else 0), 19, 76, 1, PAPER)
		_box(tip - (0 if side == 1 else 6), 18, 7, 1, ink)
		_box(tip - (0 if side == 1 else 2), 19, 3, 1, ink)
	else:
		var drop := mini(6, Combat.HIT_STOP - fight.freeze)
		paper.draw_line(Vector2(tip + side * 4, 20 + drop), Vector2(tip + side * 40, 23 + drop), ink, 2.0)


func _paint() -> void:
	if screen == "title":
		paper.draw_texture(TITLE, Vector2(72, 24))
		for sign_ in [-1, 1]:
			var x: int = 160 + sign_ * 44
			_box(x if sign_ > 0 else x - 19, 75, 20, 1, RED)
			_diamond(x, 75, GOLD)
			_diamond(160 + sign_ * (55 + roundi(sin(beat * 0.075))), 146, PAPER)
	elif screen == "battle":
		_box(0, 0, 320, 27, Color("#080913a8"))
		_katana(10, 1, fight.hero.alive, SKY)
		_katana(310, -1, fight.foe.alive, RED)
		# Keep the keys legible when reflected steel crosses the bottom of the lane.
		_box(109, 142, 14, 11, GLASS)
		_box(174, 142, 14, 11, GLASS)
		_box(228, 142, 36, 11, GLASS)
		if cue.visible:
			var x := roundi(cue.position.x)
			_box(x + 2, 59, 66, 13, cue_color if cue_ready else GLASS)
			_box(x + 2, 73, 66, 2, INK)
			_box(x + 2, 73, roundi(66 * cue_fill), 2, cue_color)
			_diamond(clampi(roundi(fight.foe.x), 5, 314), 78, cue_color)
			_box(active_key, 153, 60, 1, cue_color)
			if cue_ready:
				_diamond(active_key + 6, 147, cue_color)
				_diamond(active_key + 53, 147, cue_color)
		if fight.guard_cooldown:
			_box(151, 172, roundi(60.0 * fight.guard_cooldown / Combat.GUARD_COOLDOWN), 2, GOLD)
		if fight.dash_cooldown:
			_box(216, 172, roundi(60.0 * fight.dash_cooldown / Combat.DASH_COOLDOWN), 2, SKY)
	else:
		var low := 9 if screen == "guide" else 23
		_box(0, 0, 320, 180, Color("#07081674"))
		_box(50, low, 220, 180 - 2 * low, GLASS)
		for y in [low, 179 - low]:
			_box(50, y, 220, 1, Color("#ad4237"))
			_diamond(160, y, GOLD)

# Godot 3 property names that Godot 4 still takes (rules V010, V012, V013).
#
# A class that renamed a property can keep a `_set` for the old name (and sometimes a `_get`). The
# class reference does not list these names, so only the engine can say whether a line works.
# Each step sets the old name by its string, which cannot fail, and prints the Godot 4 property
# that should have changed. The last line reads a set-only name on purpose: it is a runtime error.
#
#   node tools/run-probe.mjs tools/probes/compat-names.gd --godot 4.2
#
# Measured on 4.2.2 and 4.7.2: every step below worked on both, except `Label.align` and `valign`,
# which only 4.3 and later take, and the last line, which failed on both.
extends SceneTree


func _init() -> void:
	quit()

	var label := Label.new()
	label.set("align", 1)
	label.set("valign", 1)
	print("Label.align -> horizontal_alignment=", label.horizontal_alignment, " valign -> vertical_alignment=", label.vertical_alignment)

	var rich := RichTextLabel.new()
	rich.bbcode_enabled = true
	rich.set("bbcode_text", "[b]hi[/b]")
	print("RichTextLabel.bbcode_text -> text=", rich.text)

	var rect := TextureRect.new()
	rect.set("expand", true)
	print("TextureRect.expand -> expand_mode=", rect.expand_mode)

	var frames := SpriteFrames.new()
	var sprite := AnimatedSprite2D.new()
	sprite.set("frames", frames)
	print("AnimatedSprite2D.frames -> sprite_frames is the same resource: ", sprite.sprite_frames == frames)

	var box := CSGBox3D.new()
	box.set("width", 5.0)
	print("CSGBox3D.width -> size.x=", box.size.x)

	var shape := RectangleShape2D.new()
	shape.set("extents", Vector2(3, 4))
	print("RectangleShape2D.extents -> size=", shape.size, " (the old name was half of it)")

	var environment := Environment.new()
	var sky := Sky.new()
	environment.set("background_sky", sky)
	print("Environment.background_sky -> sky is the same resource: ", environment.sky == sky)

	var material := StandardMaterial3D.new()
	material.set("params_cull_mode", 2)
	material.set("emission_energy", 3.0)
	material.set("flags_transparent", true)
	print("StandardMaterial3D cull_mode=", material.cull_mode, " emission_energy_multiplier=", material.emission_energy_multiplier, " transparency=", material.transparency)

	var agent := NavigationAgent2D.new()
	agent.set("time_horizon", 3.5)
	print("NavigationAgent2D.time_horizon -> time_horizon_agents=", agent.time_horizon_agents)

	# Assignment on a typed receiver compiles and works. The same name read back does not.
	var shaded := StandardMaterial3D.new()
	shaded.flags_unshaded = true
	print("typed assignment of flags_unshaded -> shading_mode=", shaded.shading_mode, " (0 is unshaded)")
	print("get() of flags_unshaded gives ", shaded.get("flags_unshaded"))
	shape.extents = Vector2(2, 3)
	print("a name with a _get reads back: extents=", shape.extents, " size=", shape.size)
	var seen = shaded.flags_unshaded
	print("unreachable on a build that refuses the read: ", seen)

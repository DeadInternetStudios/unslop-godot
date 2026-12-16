# P004. node tools/run-probe.mjs tools/probes/streaming-overrides.gd --godot 4.8 \
#   --setting rendering/textures/streaming/enabled=true --setting rendering/renderer/rendering_method=gl_compatibility
# Measure the startup warning and settings a build selects, not GPU memory use.
extends SceneTree

func _init() -> void:
	print("method=", RenderingServer.get_current_rendering_method())
	for tags in [[], ["pc"], ["mobile"], ["web"], ["android", "mobile"]]:
		var features := PackedStringArray(tags)
		var renderer = ProjectSettings.get_setting_with_override_and_custom_features("rendering/renderer/rendering_method", features)
		var enabled = ProjectSettings.get_setting_with_override_and_custom_features("rendering/textures/streaming/enabled", features)
		print(features, " renderer=", renderer, " streaming=", enabled)
	quit()

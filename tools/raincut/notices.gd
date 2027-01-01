## Collect notices from the same local build of Godot used to make the export.
extends SceneTree

func _initialize() -> void:
	var dest := OS.get_cmdline_user_args()[0]
	var output := FileAccess.open(dest, FileAccess.WRITE)
	if output == null:
		push_error("Cannot write the engine notices.")
		quit(1)
		return
	output.store_line("Godot Engine\n\n" + Engine.get_license_text())
	for component in Engine.get_copyright_info():
		output.store_line("\n" + component.name)
		for part in component.parts:
			for author in part.copyright:
				output.store_line("  " + author)
			output.store_line("  " + part.license)
	var licenses := Engine.get_license_info()
	for key in licenses:
		output.store_line("\n" + key + "\n\n" + licenses[key])
	output.close()
	quit()

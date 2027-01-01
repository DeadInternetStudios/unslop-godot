## Every attack in a pattern must be answered before the rival drops their guard.
## One word per strike. Timing is in ticks (60 per second), speed in pixels per tick.
extends RefCounted

const LIST := [
	{
		"name": "Ash Guard", "prefix": "ash-",
		"speed": 0.94, "windup": 47,
		"pattern": ["slash"], "rain": 0.33, "rim": Color("#90cdff"),
	},
	{
		"name": "Pale Fox", "prefix": "ghost-",
		"speed": 1.17, "windup": 39,
		"pattern": ["sweep", "slash"],
		"rain": 0.6, "rim": Color("#58ffff"),
	},
	{
		"name": "Oni King", "prefix": "",
		"speed": 1.46, "windup": 32,
		"pattern": ["slash", "slash", "sweep", "slash"],
		"rain": 0.86, "rim": Color("#ff8396"),
	},
]

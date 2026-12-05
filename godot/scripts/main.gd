extends Node3D
## Boots Port Meridian: builds the world and its systems behind a loading screen, then shows the title.

var title_cam: Camera3D
var _orbit := 0.0

func _ready() -> void:
	var hud = load("res://scripts/hud.gd").new()
	add_child(hud)
	G.hud = hud
	hud.loading(true)
	# let the loading text draw before the heavy build
	await get_tree().process_frame
	await get_tree().process_frame
	var world = load("res://scripts/world.gd").new()
	add_child(world)
	G.world = world
	world.build()
	var s: Dictionary = world.spots
	s.odette = Vector3(-18.0, 0, 80.2)
	s.player_start = Vector3(-37.0, 0, 80.6)
	s.car_start = Vector3(-44.0, 0, world.road(4) + 4.6)
	G.sfx = load("res://scripts/sfx.gd").new()
	add_child(G.sfx)
	G.fx = load("res://scripts/fx.gd").new()
	add_child(G.fx)
	G.traffic = load("res://scripts/traffic.gd").new()
	add_child(G.traffic)
	G.crowd = load("res://scripts/crowd.gd").new()
	add_child(G.crowd)
	var pl = load("res://scripts/player.gd").new()
	add_child(pl)
	pl.setup()
	G.player = pl
	pl.spawn_at(s.player_start, PI / 2.0)
	G.mission = load("res://scripts/mission.gd").new()
	add_child(G.mission)
	G.mission.setup()
	G.traffic.build(16)
	var mine: Car = G.traffic.add_car("SportsCar", s.car_start, PI / 2.0)
	mine.owned = true
	G.crowd.fill(s.player_start)
	G.noise.connect(_on_noise)
	title_cam = Camera3D.new()
	title_cam.far = 2600.0
	title_cam.fov = 60.0
	add_child(title_cam)
	title_cam.current = true
	hud.loading(false)
	hud.show_title(true)
	Input.mouse_mode = Input.MOUSE_MODE_VISIBLE
	print("Pale Ledger ready")
	if OS.get_cmdline_user_args().has("--autostart"):
		G.mission.begin()

func _on_noise(pos: Vector3, radius: float, kind: String) -> void:
	for p in G.people:
		if p.position.distance_to(pos) < radius:
			p.hear(pos, kind)

func _process(dt: float) -> void:
	if G.started or title_cam == null:
		return
	_orbit += dt * 0.03
	var c := Vector3(60.0, 0.0, 40.0)
	var eye := c + Vector3(cos(_orbit) * 150.0, 55.0, sin(_orbit) * 150.0)
	title_cam.look_at_from_position(eye, c + Vector3(0, 18, 0))

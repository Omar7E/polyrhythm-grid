extends Node
# Screenshot harness. Run: godot res://tools/shot.tscn -- outprefix mode
# mode "city": world only from several cameras. mode "game": full game, scripted steps.
var frames := 0
var cams := []
var world
var out := ""
var mode := "city"
var k := 0
func _ready():
	var args := OS.get_cmdline_user_args()
	out = args[0]
	if args.size() > 1: mode = args[1]
	get_window().size = Vector2i(1280, 720)
	world = load("res://scripts/world.gd").new()
	add_child(world)
	var t0 = Time.get_ticks_msec()
	world.build()
	print("build ms ", Time.get_ticks_msec() - t0)
	var cam := Camera3D.new(); cam.far = 3000; cam.name = "ShotCam"; add_child(cam); cam.current = true
	cams = [
		[Vector3(-40, 60, 160), Vector3(40, 10, 0)],
		[Vector3(-35, 1.7, 84), Vector3(-10, 4, 60)],
		[Vector3(140, 22, 95), Vector3(105, 0, 45)],
		[Vector3(-300, 30, 40), Vector3(-100, 0, 0)],
		[Vector3(-118, 2.0, 92), Vector3(-108, 3, 30)],
	]
	if args.size() > 2:
		var v = args[2].split(",")
		cams = [[Vector3(float(v[0]), float(v[1]), float(v[2])), Vector3(float(v[3]), float(v[4]), float(v[5]))]]
func _process(_dt):
	frames += 1
	if frames % 8 == 0:
		var cam: Camera3D = get_node("ShotCam")
		if k > 0:
			get_viewport().get_texture().get_image().save_png(out + "_%d.png" % (k - 1))
			print("shot ", k - 1, " prims ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_PRIMITIVES_IN_FRAME), " draws ", RenderingServer.get_rendering_info(RenderingServer.RENDERING_INFO_TOTAL_DRAW_CALLS_IN_FRAME))
		if k < cams.size():
			cam.look_at_from_position(cams[k][0], cams[k][1])
		else:
			get_tree().quit()
		k += 1

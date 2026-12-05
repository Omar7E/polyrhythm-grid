extends SceneTree
# Renders a grid of assets to a PNG. Usage: godot --script tools/sheet.gd -- out.png file1 file2 ...
var frames := 0
func _init():
	var args := OS.get_cmdline_user_args()
	var out: String = args[0]
	var root := Node3D.new(); get_root().add_child(root)
	var env := WorldEnvironment.new(); env.environment = Environment.new()
	env.environment.background_mode = Environment.BG_COLOR; env.environment.background_color = Color(0.6,0.7,0.8)
	env.environment.ambient_light_source = Environment.AMBIENT_SOURCE_COLOR; env.environment.ambient_light_color = Color(0.6,0.6,0.6)
	root.add_child(env)
	var sun := DirectionalLight3D.new(); sun.rotation_degrees = Vector3(-50, 30, 0); root.add_child(sun)
	var n := args.size() - 1; var cols := int(ceil(sqrt(n)))
	var sp := float(OS.get_environment("SP")) if OS.get_environment("SP") != "" else 30.0
	for i in n:
		var r = load("res://assets/" + args[i+1])
		var node: Node3D
		if r is PackedScene: node = r.instantiate()
		else: node = MeshInstance3D.new(); node.mesh = r
		node.position = Vector3((i % cols) * sp, 0, (i / cols) * sp)
		root.add_child(node)
		var l := Label3D.new(); l.text = args[i+1].get_file(); l.font_size = int(sp*3); l.position = node.position + Vector3(0, 0.2, sp*0.3); l.rotation_degrees.x = -60; root.add_child(l)
	var cam := Camera3D.new(); root.add_child(cam)
	var c := Vector3((cols-1)*sp/2, 0, ((n-1)/cols)*sp/2)
	cam.look_at_from_position(c + Vector3(0, cols*sp*0.35, cols*sp*1.0), c + Vector3(0,1.5,0))
	get_root().size = Vector2i(1600, 1200)
	process_frame.connect(func():
		frames += 1
		if frames == 8:
			get_root().get_texture().get_image().save_png(out); quit())

extends SceneTree
func _init():
	var an = load("res://assets/anims/UAL1_Standard.glb").instantiate()
	var ap: AnimationPlayer = an.find_children("*", "AnimationPlayer", true, false)[0]
	print("ap path from root: ", an.get_path_to(ap))
	for c in an.find_children("*", "", true, false): print("  ", an.get_path_to(c), " ", c.get_class())
	var a: Animation = ap.get_animation("Walk")
	print("len ", a.length, " loop ", a.loop_mode, " tracks ", a.get_track_count())
	for i in min(6, a.get_track_count()): print("  ", a.track_get_path(i), " type ", a.track_get_type(i))
	print("root_node ", ap.root_node)
	var sk: Skeleton3D = an.find_children("*", "Skeleton3D", true, false)[0]
	var ch = load("res://assets/chars/Superhero_Male_FullBody.gltf").instantiate()
	var sk2: Skeleton3D = ch.find_children("*", "Skeleton3D", true, false)[0]
	for b in ["pelvis","spine_01","thigh_l","upperarm_l","Head"]:
		var i1 = sk.find_bone(b); var i2 = sk2.find_bone(b)
		print(b, " anim rest ", sk.get_bone_rest(i1).origin, " char rest ", sk2.get_bone_rest(i2).origin if i2>=0 else "none")
	print("hair:")
	var h = load("res://assets/hair/Hair_SimpleParted.gltf").instantiate()
	for c in h.find_children("*", "", true, false): print("  ", h.get_path_to(c), " ", c.get_class())
	quit()

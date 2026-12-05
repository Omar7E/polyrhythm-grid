extends SceneTree
func aabb_of(n: Node) -> AABB:
	var a := AABB(); var first := true
	for m in n.find_children("*", "MeshInstance3D", true, false):
		var b: AABB = (m as MeshInstance3D).global_transform * (m as MeshInstance3D).get_aabb()
		if first: a = b; first = false
		else: a = a.merge(b)
	return a
func _init():
	var root := Node3D.new(); get_root().add_child(root)
	var ch = load("res://assets/chars/Superhero_Male_FullBody.gltf").instantiate(); root.add_child(ch)
	print("CHAR tree:"); for c in ch.find_children("*", "", true, false): print("  ", ch.get_path_to(c), " ", c.get_class())
	var sk: Skeleton3D = ch.find_children("*", "Skeleton3D", true, false)[0]
	var bones := []; for i in sk.get_bone_count(): bones.append(sk.get_bone_name(i))
	print("BONES ", bones)
	var an = load("res://assets/anims/UAL1_Standard.glb").instantiate(); root.add_child(an)
	var ap: AnimationPlayer = an.find_children("*", "AnimationPlayer", true, false)[0]
	print("ANIMS ", ap.get_animation_list())
	print("ANIM tree root:", an.get_path_to(ap), " skel:", an.find_children("*", "Skeleton3D", true, false)[0].get_path())
	for f in ["city/Building_Small_1.gltf","city/Building_Medium_2_001.gltf","city/Building_Large_2.gltf","city/Street_4Lane.gltf","city/Street_2Lane.gltf","city/Street_4WayIntersection.gltf","city/Sidewalk_Straight_3m.gltf","city/Sidewalk_Corner_Round_3m.gltf","city/Brick_Plain_3.gltf","city/Brick_Window_Square_Single.gltf","city/Metal_FullWindow.gltf","city/Roof_4x4.gltf","city/Floor_4x4.gltf","city/Street_Asphalt_9x9.gltf","nature/CommonTree_1.gltf","nature/Pine_1.gltf","nature/Rock_Medium_1.gltf","nature/Bush_Common.gltf","cars/Cop.obj","cars/NormalCar1.obj","cars/SUV.obj","cars/Taxi.obj","cars/SportsCar.obj","streets/Streetlight_Double.obj","streets/TrafficLight.obj","props/Container_Long.gltf"]:
		var r = load("res://assets/" + f)
		var n: Node
		if r is PackedScene: n = r.instantiate()
		else:
			n = MeshInstance3D.new(); n.mesh = r
		root.add_child(n)
		print(f, " ", aabb_of(n))
	quit()

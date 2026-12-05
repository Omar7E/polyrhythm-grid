extends CharacterBody3D
## The player: third-person movement, over-the-shoulder camera, pistol, subdue, disguises, cars.

var model: Node3D
var ap: AnimationPlayer
var look := {}
var disguise := "agent"
var cam_pivot: Node3D
var spring: SpringArm3D
var cam: Camera3D
var cam_yaw := PI
var cam_pitch := -0.18
var yaw := 0.0
var health := 100.0
var ammo := 12
var reserve := 60
var aiming := false
var reload_t := 0.0
var fire_cd := 0.0
var car: Car = null
var dead := false
var action_t := 0.0
var illegal_t := 0.0
var locked := false
var crouching := false
var gun: Node3D
var hand: BoneAttachment3D
var hurt_t := 0.0
var cur_anim := ""
var shape: CollisionShape3D
var mouse_idle := 0.0
var items := {}
var prompt_target := {}

func setup() -> void:
	look = A.random_look(G.rng, "m", "agent")
	look.skin = Color(0.95, 0.85, 0.78)
	look.hair = "Hair_Buzzed"
	look.beard = false
	look.hair_color = Color(0.05, 0.04, 0.04)
	model = A.make_person("m", look)
	add_child(model)
	ap = model.get_node("AP")
	collision_layer = 8
	collision_mask = 1 | 2
	floor_snap_length = 0.4
	floor_max_angle = deg_to_rad(50)
	shape = CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.32
	cap.height = 1.8
	shape.shape = cap
	shape.position = Vector3(0, 0.9, 0)
	add_child(shape)
	cam_pivot = Node3D.new()
	cam_pivot.top_level = true
	add_child(cam_pivot)
	spring = SpringArm3D.new()
	spring.spring_length = 3.2
	spring.margin = 0.25
	spring.collision_mask = 1
	cam_pivot.add_child(spring)
	cam = Camera3D.new()
	cam.far = 2600.0
	cam.fov = 68.0
	cam.h_offset = 0.55
	spring.add_child(cam)
	_make_gun()

func _make_gun() -> void:
	var sk: Skeleton3D = model.find_children("*", "Skeleton3D", true, false)[0]
	var ba := BoneAttachment3D.new()
	ba.bone_name = "hand_r"
	sk.add_child(ba)
	hand = ba
	gun = Node3D.new()
	ba.add_child(gun)
	gun.top_level = true
	var dark := A.color_mat(Color(0.06, 0.06, 0.07), 0.35)
	var parts := [[Vector3(0.035, 0.05, 0.22), Vector3(0, 0.02, 0.06)], [Vector3(0.03, 0.11, 0.05), Vector3(0, -0.04, -0.02)], [Vector3(0.02, 0.02, 0.1), Vector3(0, 0.035, 0.2)]]
	for p in parts:
		var mi := MeshInstance3D.new()
		var bm := BoxMesh.new()
		bm.size = p[0]
		mi.mesh = bm
		mi.material_override = dark
		mi.position = p[1]
		gun.add_child(mi)
	# hand_r points down the forearm; turn the gun to lie in the palm, barrel forward
	gun.visible = false

func spawn_at(p: Vector3, facing: float) -> void:
	global_position = p
	yaw = facing
	model.rotation.y = yaw
	cam_yaw = facing + PI
	cam_pivot.global_position = p + Vector3(0, 1.55, 0)

func set_disguise(o: String) -> void:
	disguise = o
	if o == "agent":
		look.colors = A.OUTFITS["agent"].duplicate()
	else:
		look.colors = A.OUTFITS[o].duplicate()
	A.apply_look(model, look)
	G.hud.toast("Disguise: " + G.mission.outfit_name(o))

func play(anim: String, blend := 0.2, spd := 1.0) -> void:
	if cur_anim != anim:
		cur_anim = anim
		ap.play(anim, blend)
	ap.speed_scale = spd

func trespassing() -> bool:
	var r: Dictionary = G.world.restricted_at(position)
	return not r.is_empty() and not (disguise in r.allow)

func illegal_visible() -> bool:
	return illegal_t > 0.0 or (aiming and car == null)

func disguise_area_matches(_who) -> bool:
	return true

# ---------------------------------------------------------------- input

func _unhandled_input(e: InputEvent) -> void:
	if not G.started:
		return
	if e is InputEventMouseMotion and Input.mouse_mode == Input.MOUSE_MODE_CAPTURED:
		var sens := 0.0022 * (0.6 if aiming else 1.0)
		cam_yaw -= e.relative.x * sens
		cam_pitch = clampf(cam_pitch - e.relative.y * sens, -1.25, 0.65)
		mouse_idle = 0.0
	elif e is InputEventMouseButton and e.pressed and Input.mouse_mode != Input.MOUSE_MODE_CAPTURED and not G.hud.blocking():
		Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
		get_viewport().set_input_as_handled()

func _physics_process(dt: float) -> void:
	if not G.started:
		return
	fire_cd -= dt
	illegal_t -= dt
	hurt_t -= dt
	mouse_idle += dt
	if action_t > 0.0:
		action_t -= dt
	if dead:
		return
	if hurt_t < -5.0 and health < 100.0:
		health = minf(100.0, health + 7.0 * dt)
	if car:
		_drive(dt)
		return
	if reload_t > 0.0:
		reload_t -= dt
		if reload_t <= 0.0:
			var need := 12 - ammo
			var take := mini(need, reserve)
			ammo += take
			reserve -= take
	var input := Vector2.ZERO
	if not locked and action_t <= 0.0:
		input = Input.get_vector("move_l", "move_r", "move_b", "move_f")
	var f := Vector3(-sin(cam_yaw), 0, -cos(cam_yaw))
	var r := Vector3(cos(cam_yaw), 0, -sin(cam_yaw))
	var move := (f * input.y + r * input.x)
	if move.length() > 1.0:
		move = move.normalized()
	aiming = Input.is_action_pressed("aim") and not locked and action_t <= 0.0
	if Input.is_action_just_pressed("crouch") and not locked:
		crouching = not crouching
	var sprint := Input.is_action_pressed("sprint") and not aiming
	if sprint:
		crouching = false
	var spd := 2.3
	if crouching:
		spd = 1.5
	elif sprint:
		spd = 5.8
	if aiming:
		spd = 1.8
	if aiming:
		yaw = lerp_angle(yaw, atan2(f.x, f.z), clampf(dt * 18.0, 0.0, 1.0))
	elif move.length() > 0.05:
		yaw = lerp_angle(yaw, atan2(move.x, move.z), clampf(dt * 10.0, 0.0, 1.0))
	model.rotation.y = yaw
	velocity.x = move.x * spd
	velocity.z = move.z * spd
	if is_on_floor():
		if Input.is_action_just_pressed("jump") and not locked and not aiming:
			velocity.y = 4.6
			crouching = false
	else:
		velocity.y -= 14.0 * dt
	move_and_slide()
	gun.visible = aiming or reload_t > 0.0
	# animation
	if action_t > 0.0:
		pass
	elif reload_t > 0.0:
		play("Pistol_Reload")
	elif aiming:
		if fire_cd > 0.1:
			play("Pistol_Shoot", 0.05)
		else:
			play("Pistol_Aim_Neutral", 0.12)
	elif not is_on_floor() and velocity.y > 0.5:
		play("Jump", 0.1)
	elif crouching:
		play("Crouch_Fwd" if move.length() > 0.05 else "Crouch_Idle")
	elif move.length() > 0.05:
		play("Sprint" if sprint else "Walk", 0.2, 1.0 if sprint else 1.15)
	else:
		play("Idle")
	# actions
	if locked:
		return
	if aiming and Input.is_action_pressed("shoot") and fire_cd <= 0.0 and reload_t <= 0.0:
		if ammo > 0:
			_fire()
		elif Input.is_action_just_pressed("shoot"):
			G.sfx.click()
	if Input.is_action_just_pressed("reload") and ammo < 12 and reserve > 0 and reload_t <= 0.0:
		reload_t = 1.5
	_interactions()

func _fire() -> void:
	ammo -= 1
	fire_cd = 0.3
	illegal_t = 3.0
	cam_pitch += 0.025
	G.sfx.shot(position + Vector3(0, 1.4, 0), 1.0, true)
	var muzzle := gun.global_position + (-cam.global_basis.z) * 0.3
	G.fx.muzzle(muzzle)
	G.make_noise(position, 55.0, "gunshot")
	var from := cam.global_position
	var dir := -cam.global_basis.z
	# start the ray in front of the player so it can't hit our own shoulder
	from += dir * (spring.get_hit_length() + 0.6)
	var q := PhysicsRayQueryParameters3D.create(from, from + dir * 250.0, 1 | 2 | 4)
	q.exclude = [get_rid()]
	var hit := get_world_3d().direct_space_state.intersect_ray(q)
	if hit.is_empty():
		G.fx.tracer(muzzle, from + dir * 120.0)
		return
	G.fx.tracer(muzzle, hit.position)
	var c = hit.collider
	if c is Person:
		var head: bool = hit.position.y - c.position.y > 1.5
		c.hit(position, head)
		G.fx.blood(hit.position)
	else:
		G.fx.spark(hit.position, hit.normal)
		if c is Car:
			c.shot()

func damage(amount: float, from: Vector3) -> void:
	if dead:
		return
	health -= amount
	hurt_t = 0.0
	G.hud.hurt(from)
	if health <= 0.0:
		health = 0.0
		die()

func die() -> void:
	dead = true
	aiming = false
	if car:
		exit_car(true)
	play("Death01", 0.1)
	G.mission.on_player_death()

func respawn(p: Vector3, facing: float) -> void:
	dead = false
	health = 100.0
	ammo = 12
	reserve = maxi(reserve, 36)
	crouching = false
	cur_anim = ""
	velocity = Vector3.ZERO
	spawn_at(p, facing)
	play("Idle")

# ---------------------------------------------------------------- interactions

func _interactions() -> void:
	var best := {}
	var best_d := 99.0
	var fwd := Vector3(sin(yaw), 0, cos(yaw))
	# subdue: someone close in front of us, not looking at us in a fight
	var sub: Person = null
	for p in G.people:
		if not p.alive or p.ko:
			continue
		var d: float = position.distance_to(p.position)
		if d < 1.7 and fwd.dot((p.position - position).normalized()) > 0.4 and p.state != "combat":
			sub = p
			break
	# bodies for disguises
	var body: Person = null
	for p in G.people:
		if (p.alive and not p.ko) or not (p.outfit in ["guard", "staff", "enforcer", "police"]):
			continue
		if position.distance_to(p.position) < 2.2 and p.outfit != disguise:
			body = p
			break
	for it in G.mission.interactables:
		if it.has("cond") and not it.cond.call():
			continue
		var d: float = position.distance_to(it.pos)
		if d < it.get("r", 2.0) and d < best_d:
			best = it
			best_d = d
	var near_car: Car = null
	var cd := 3.2
	for c in G.cars:
		var d: float = position.distance_to(c.position)
		if d < cd and not c.wrecked:
			near_car = c
			cd = d
	var lines := []
	if not best.is_empty():
		lines.append("[E] " + best.text)
	elif near_car:
		lines.append("[E] " + ("Get in" if near_car.owned else ("Carjack" if near_car.ai else "Break into car")))
	if sub:
		lines.append("[Q] Subdue")
	if body:
		lines.append("[F] Take disguise: " + G.mission.outfit_name(body.outfit))
	G.hud.prompt("    ".join(lines))
	if Input.is_action_just_pressed("interact"):
		if not best.is_empty():
			best.cb.call()
		elif near_car:
			enter_car(near_car)
	if sub and Input.is_action_just_pressed("subdue"):
		_subdue(sub)
	if body and Input.is_action_just_pressed("disguise"):
		action_t = 1.1
		play("PickUp_Table" if ap.has_animation("PickUp_Table") else "Interact", 0.15)
		var o: String = body.outfit
		body.strip()
		set_disguise(o)
		illegal_t = 1.2

func _subdue(p: Person) -> void:
	yaw = atan2(p.position.x - position.x, p.position.z - position.z)
	model.rotation.y = yaw
	action_t = 0.9
	play("Punch_Cross", 0.08)
	illegal_t = 1.5
	G.sfx.punch(p.position)
	p.knock_out()

# ---------------------------------------------------------------- driving

func enter_car(c: Car) -> void:
	if c.ai:
		c.eject_driver()
		illegal_t = 2.0
		G.mission.on_crime("carjack", c.position)
	elif not c.owned:
		illegal_t = 1.5
		G.sfx.glass(c.position)
	car = c
	c.take_control()
	model.visible = false
	shape.disabled = true
	collision_layer = 0
	aiming = false
	crouching = false
	cam_pitch = -0.22
	cam_yaw = c.yaw + PI
	G.hud.toast("Driving. [E] to get out, [H] horn, [Space] handbrake")

func exit_car(forced := false) -> void:
	if car == null:
		return
	var c := car
	car = null
	c.release_control()
	var side := Vector3(cos(c.yaw), 0, -sin(c.yaw))
	var p := c.position + side * 1.8
	if not forced:
		var q := PhysicsRayQueryParameters3D.create(c.position + Vector3(0, 1, 0), p + Vector3(0, 1, 0), 1 | 2)
		q.exclude = [c.get_rid()]
		if not get_world_3d().direct_space_state.intersect_ray(q).is_empty():
			p = c.position - side * 1.8
	p.y = G.world.ground_y(p.x, p.z) + 0.05
	global_position = p
	velocity = Vector3.ZERO
	model.visible = true
	shape.disabled = false
	collision_layer = 8
	yaw = c.yaw
	model.rotation.y = yaw

func _drive(dt: float) -> void:
	global_position = car.position
	if Input.is_action_just_pressed("interact") and not locked and absf(car.speed) < 6.0:
		exit_car()
		return
	if Input.is_action_just_pressed("horn"):
		G.sfx.horn(car.position)
		G.make_noise(car.position, 20.0, "horn")
	var throttle := 0.0 if locked else Input.get_axis("move_b", "move_f")
	var steer := 0.0 if locked else Input.get_axis("move_r", "move_l")
	car.drive(dt, throttle, steer, Input.is_action_pressed("jump") and not locked)
	if mouse_idle > 1.2:
		cam_yaw = lerp_angle(cam_yaw, car.yaw + (PI if car.speed > -1.0 else 0.0), clampf(dt * 2.5, 0.0, 1.0))
		cam_pitch = lerpf(cam_pitch, -0.2, clampf(dt * 1.5, 0.0, 1.0))
	_interactions_driving()

func _interactions_driving() -> void:
	G.hud.prompt("[E] Get out" if absf(car.speed) < 6.0 else "")

# ---------------------------------------------------------------- camera

func _process(dt: float) -> void:
	if gun.visible and hand:
		var aim_dir := Vector3(sin(yaw), 0, cos(yaw))
		if aiming and cam:
			aim_dir = -cam.global_transform.basis.z
		gun.global_transform = Transform3D(Basis.looking_at(-aim_dir, Vector3.UP), hand.global_position + aim_dir * 0.04)
	if not G.started:
		return
	var target := global_position + Vector3(0, 1.55 if not crouching else 1.15, 0)
	var arm := 3.2
	var fov := 68.0
	var hoff := 0.55
	if car:
		target = car.position + Vector3(0, 1.9, 0)
		arm = 7.5 + absf(car.speed) * 0.06
		fov = 70.0 + absf(car.speed) * 0.35
		hoff = 0.0
	elif aiming:
		arm = 1.55
		fov = 52.0
		hoff = 0.62
	if dead:
		arm = 5.0
	var k := 1.0 - exp(-dt * (16.0 if car == null else 10.0))
	cam_pivot.global_position = cam_pivot.global_position.lerp(target, k)
	cam_pivot.rotation = Vector3(0, cam_yaw, 0)
	spring.rotation.x = cam_pitch
	spring.spring_length = lerpf(spring.spring_length, arm, 1.0 - exp(-dt * 10.0))
	cam.fov = lerpf(cam.fov, fov, 1.0 - exp(-dt * 10.0))
	cam.h_offset = lerpf(cam.h_offset, hoff, 1.0 - exp(-dt * 10.0))

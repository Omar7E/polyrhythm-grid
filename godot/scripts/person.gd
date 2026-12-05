class_name Person
extends CharacterBody3D
## A person in the city: pedestrian, guard, guest, target. Walks routes or sidewalk loops,
## notices the player, gets suspicious, fights or flees, and can be killed or knocked out.

var model: Node3D
var ap: AnimationPlayer
var sex := "m"
var look := {}
var outfit := "civ"
var role := "civ"          # civ, guard, enforcer, target, giver, guest, staff, bounty, goon
var group := ""            # guards share alerts within a group
var display_name := ""
var state := "idle"        # idle, route, loop, flee, combat, escort, cower, dead
var idle_anim := "Idle"
var route: Array = []      # [{p, wait, anim, face}]
var route_i := 0
var wait_t := 0.0
var walk_speed := 1.35
var walk_anim := "Walk"
var yaw := 0.0
var alive := true
var ko := false
var suspicion := 0.0
var alerted := false
var can_see_player := false
var _see_t := 0.0
var _body_t := 0.0
var fire_t := 1.0
var flee_from := Vector3.ZERO
var flee_t := 0.0
var loop: Rect2
var loop_t := 0.0
var loop_dir := 1.0
var cur_anim := ""
var found := false
var poisoned := false
var pitch := 1.0
var tag: Label3D
var escort_of: Person
var last_seen := Vector3.ZERO
var lost_t := 0.0
var bark_t := 0.0
var warned := false
var despawnable := false
var stop_t := 0.0
var lines: Array = []      # things this person says when the player lingers nearby
var line_t := 4.0

func setup(p_sex: String, p_look: Dictionary, p_outfit: String, p_role: String) -> void:
	sex = p_sex
	look = p_look
	outfit = p_outfit
	role = p_role
	model = A.make_person(sex, look)
	add_child(model)
	ap = model.get_node("AP")
	collision_layer = 4
	collision_mask = 1
	motion_mode = CharacterBody3D.MOTION_MODE_FLOATING
	var cs := CollisionShape3D.new()
	var cap := CapsuleShape3D.new()
	cap.radius = 0.3
	cap.height = 1.8
	cs.shape = cap
	cs.position = Vector3(0, 0.9, 0)
	cs.name = "Shape"
	add_child(cs)
	pitch = (0.8 + G.rng.randf() * 0.3) if sex == "m" else (1.05 + G.rng.randf() * 0.3)
	tag = Label3D.new()
	tag.billboard = BaseMaterial3D.BILLBOARD_ENABLED
	tag.position = Vector3(0, 2.25, 0)
	tag.font_size = 72
	tag.outline_size = 12
	tag.no_depth_test = true
	tag.fixed_size = false
	tag.pixel_size = 0.006
	tag.visible = false
	add_child(tag)
	play("Idle")

func is_guard() -> bool:
	return role == "guard" or role == "enforcer" or role == "goon"

func play(anim: String, blend := 0.25, spd := 1.0) -> void:
	if cur_anim != anim:
		cur_anim = anim
		ap.play(anim, blend)
	ap.speed_scale = spd

func set_marker(text: String, col: Color) -> void:
	tag.text = text
	tag.modulate = col
	tag.visible = text != ""

func place(p: Vector3, y_rot := 0.0) -> void:
	position = Vector3(p.x, G.world.ground_y(p.x, p.z), p.z)
	yaw = y_rot
	model.rotation.y = yaw

func face(dir: Vector3, dt: float, rate := 8.0) -> void:
	if dir.length_squared() < 0.0001:
		return
	yaw = lerp_angle(yaw, atan2(dir.x, dir.z), clampf(dt * rate, 0.0, 1.0))
	model.rotation.y = yaw

func _walk_to(target: Vector3, spd: float, dt: float, slide := false) -> bool:
	var d := target - position
	d.y = 0.0
	var dist := d.length()
	if dist < 0.25:
		return true
	var dir := d / dist
	face(dir, dt)
	if slide:
		velocity = dir * spd
		move_and_slide()
	else:
		position += dir * minf(spd * dt, dist)
	position.y = G.world.ground_y(position.x, position.z)
	return false

func _physics_process(dt: float) -> void:
	if not alive or ko:
		return
	if bark_t > 0.0:
		bark_t -= dt
	match state:
		"route":
			_do_route(dt)
		"loop":
			_do_loop(dt)
		"idle":
			play(idle_anim)
		"flee":
			_do_flee(dt)
		"combat":
			_do_combat(dt)
		"escort":
			_do_escort(dt)
		"cower":
			play("Crouch_Idle")
	if G.started and G.player and not G.player.dead:
		_perceive(dt)

# ---------------------------------------------------------------- movement states

func _do_route(dt: float) -> void:
	if route.is_empty():
		play(idle_anim)
		return
	var step: Dictionary = route[route_i]
	if wait_t > 0.0:
		wait_t -= dt
		play(step.get("anim", idle_anim))
		if step.has("face"):
			face(Vector3(sin(step.face), 0, cos(step.face)), dt, 4.0)
		if wait_t <= 0.0:
			route_i = (route_i + 1) % route.size()
			G.mission.on_route_step(self, route_i)
		return
	play(walk_anim, 0.25, walk_speed / 1.35)
	if _walk_to(step.p, walk_speed, dt):
		wait_t = step.get("wait", 0.0)
		if wait_t <= 0.0:
			route_i = (route_i + 1) % route.size()
		else:
			G.mission.on_arrive(self, step)

func _do_loop(dt: float) -> void:
	if stop_t > 0.0:
		stop_t -= dt
		play(idle_anim)
		return
	var per := 2.0 * (loop.size.x + loop.size.y)
	loop_t = fposmod(loop_t + loop_dir * walk_speed * dt / per, 1.0)
	var p: Vector3 = G.world.sidewalk_point(loop, loop_t)
	var ahead: Vector3 = G.world.sidewalk_point(loop, loop_t + loop_dir * 0.6 / per)
	face(ahead - p, dt, 6.0)
	position = Vector3(p.x, 0.0, p.z)
	play(walk_anim, 0.25, walk_speed / 1.35)
	if G.rng.randf() < dt * 0.02:
		stop_t = G.rng.randf_range(2.0, 6.0)

func _do_flee(dt: float) -> void:
	flee_t -= dt
	if loop.size.x > 0.0:
		var per := 2.0 * (loop.size.x + loop.size.y)
		loop_t = fposmod(loop_t + loop_dir * 5.0 * dt / per, 1.0)
		var p: Vector3 = G.world.sidewalk_point(loop, loop_t)
		var ahead: Vector3 = G.world.sidewalk_point(loop, loop_t + loop_dir * 0.6 / per)
		face(ahead - p, dt, 10.0)
		position = Vector3(p.x, 0.0, p.z)
		play("Sprint", 0.2)
		if flee_t <= 0.0:
			state = "loop"
			walk_speed = 1.6
	else:
		var away := position - flee_from
		away.y = 0.0
		if away.length() > 45.0 or flee_t <= 0.0:
			state = "cower"
			return
		play("Sprint", 0.2)
		_walk_to(position + away.normalized() * 3.0, 5.0, dt, true)

func _do_escort(dt: float) -> void:
	if escort_of == null or not escort_of.alive:
		state = "route" if not route.is_empty() else "idle"
		return
	var back := Vector3(sin(escort_of.yaw), 0, cos(escort_of.yaw))
	var spot := escort_of.position - back * 2.2 + Vector3(-back.z, 0, back.x) * 1.0
	if position.distance_to(spot) > 0.8:
		play(walk_anim, 0.25, 1.15)
		_walk_to(spot, 1.6, dt)
	else:
		play("Idle")
		face(G.player.position - position if can_see_player else back, dt, 3.0)

func _do_combat(dt: float) -> void:
	var pp: Vector3 = G.player.position
	var d := position.distance_to(pp)
	if can_see_player:
		last_seen = pp
		lost_t = 0.0
	else:
		lost_t += dt
	if lost_t > 25.0 or (G.player.dead):
		calm_down()
		return
	if can_see_player and d < 16.0:
		face(pp - position, dt, 10.0)
		play("Pistol_Aim_Neutral", 0.15)
		fire_t -= dt
		if fire_t <= 0.0:
			fire_t = G.rng.randf_range(0.8, 1.4)
			_shoot()
	else:
		play("Jog_Fwd", 0.2)
		_walk_to(last_seen, 4.0, dt, true)

func _shoot() -> void:
	var pp: Vector3 = G.player.position
	var d := position.distance_to(pp)
	G.sfx.shot(position + Vector3(0, 1.4, 0), 0.9)
	G.fx.muzzle(position + Vector3(0, 1.35, 0) + Vector3(sin(yaw), 0, cos(yaw)) * 0.6)
	var chance := clampf(0.7 - d * 0.025 - (0.2 if G.player.velocity.length() > 3.0 else 0.0) - (0.25 if G.player.car else 0.0), 0.12, 0.7)
	if G.rng.randf() < chance:
		G.player.damage(11.0 if not G.player.car else 6.0, position)

func calm_down() -> void:
	alerted = false
	suspicion = 0.35
	state = "route" if not route.is_empty() else ("escort" if escort_of else "idle")
	set_marker("", Color.WHITE)

# ---------------------------------------------------------------- perception

func _perceive(dt: float) -> void:
	_see_t -= dt
	var pl = G.player
	var pp: Vector3 = pl.car.position if pl.car else pl.position
	var d := position.distance_to(pp)
	if _see_t <= 0.0:
		_see_t = 0.2 + G.rng.randf() * 0.1
		can_see_player = false
		if d < 45.0:
			var fwd := Vector3(sin(yaw), 0, cos(yaw))
			var to := (pp - position).normalized()
			var fov := 0.35 if is_guard() else 0.45
			if d < 2.5 or fwd.dot(to) > fov or state == "combat":
				can_see_player = _ray_clear(position + Vector3(0, 1.6, 0), pp + Vector3(0, 1.3, 0))
		_body_t -= 0.25
		if _body_t <= 0.0 and state != "flee" and state != "combat":
			_body_t = 1.0
			_look_for_bodies()
	if state == "flee" or state == "cower" or state == "combat":
		return
	var illegal: bool = pl.illegal_visible()
	if is_guard():
		var rate := 0.0
		if can_see_player:
			if illegal:
				rate = 4.0
			elif pl.trespassing():
				rate = 0.55 if d > 10.0 else 1.3
			elif role == "enforcer" and pl.disguise in ["guard", "staff"] and d < 7.0 and pl.disguise_area_matches(self):
				rate = 0.4
			elif pl.car == null and pl.velocity.length() > 4.5 and d < 6.0 and G.world.restricted_at(position).size() > 0:
				rate = 0.25
		if rate > 0.0:
			suspicion += rate * dt
			if suspicion > 0.15 and bark_t <= 0.0:
				_bark_suspicious(illegal)
		else:
			suspicion = maxf(0.0, suspicion - 0.12 * dt)
		if suspicion >= 1.0:
			alert()
		elif suspicion > 0.05:
			set_marker("?", Color(1.0, 0.75 + (1.0 - suspicion) * 0.2, 0.2))
			if state != "escort":
				face(pp - position, dt, 3.0)
		elif tag.text == "?":
			set_marker("", Color.WHITE)
	else:
		if can_see_player and illegal and d < 30.0:
			panic(pp)
			G.mission.on_witness(self)
		elif can_see_player and lines.size() > 0 and d < 5.0 and pl.car == null:
			line_t -= dt
			if line_t <= 0.0:
				line_t = 9.0
				G.hud.bark(self, lines[G.rng.randi() % lines.size()])

func _bark_suspicious(illegal: bool) -> void:
	bark_t = 6.0
	var pool: Array
	if illegal:
		pool = ["Hey! Drop it!", "Weapon! Weapon!"]
	elif role == "enforcer" and G.player.disguise in ["guard", "staff"]:
		pool = ["Wait. I've never seen you on my roster.", "You. Turn around. Let me see your face."]
	else:
		pool = ["Hey. You. Stop right there.", "Sir, this area is private.", "Do I know you?", "You're not supposed to be back here."]
	G.hud.bark(self, pool[G.rng.randi() % pool.size()])

func _ray_clear(a: Vector3, b: Vector3) -> bool:
	var q := PhysicsRayQueryParameters3D.create(a, b, 1)
	var hit := get_world_3d().direct_space_state.intersect_ray(q)
	return hit.is_empty()

func _look_for_bodies() -> void:
	for p in G.people:
		if p == self or p.alive and not p.ko or p.found:
			continue
		var d := position.distance_to(p.position)
		if d > 18.0:
			continue
		var fwd := Vector3(sin(yaw), 0, cos(yaw))
		if fwd.dot((p.position - position).normalized()) < 0.3 and d > 3.0:
			continue
		if not _ray_clear(position + Vector3(0, 1.6, 0), p.position + Vector3(0, 0.4, 0)):
			continue
		p.found = true
		G.mission.on_body_found(p, self)
		if is_guard():
			G.hud.bark(self, "We've got a body here!")
			suspicion = maxf(suspicion, 0.6)
		else:
			G.hud.bark(self, "Oh God... somebody help!")
			panic(p.position)
		return

func panic(from: Vector3) -> void:
	if not alive or ko or is_guard():
		return
	if state != "flee":
		if bark_t <= 0.0 and G.rng.randf() < 0.5:
			bark_t = 8.0
			G.hud.bark(self, ["He's got a gun!", "Run!", "Somebody call the police!", "Oh my god!"][G.rng.randi() % 4])
	state = "flee"
	flee_from = from
	flee_t = G.rng.randf_range(12.0, 20.0)
	if loop.size.x > 0.0:
		var per := 2.0 * (loop.size.x + loop.size.y)
		var a: Vector3 = G.world.sidewalk_point(loop, loop_t + 2.0 / per)
		loop_dir = 1.0 if a.distance_to(from) > position.distance_to(from) else -1.0
	set_marker("", Color.WHITE)

func alert() -> void:
	if alerted or not alive or ko:
		return
	alerted = true
	suspicion = 1.0
	state = "combat"
	last_seen = G.player.position
	lost_t = 0.0
	fire_t = 0.6
	set_marker("!", Color(1.0, 0.2, 0.15))
	if bark_t <= 0.0:
		bark_t = 5.0
		G.hud.bark(self, ["He's armed! Take him down!", "Contact! Contact!", "Code red, code red!"][G.rng.randi() % 3])
	G.mission.on_alert(self)

func hear(pos: Vector3, kind: String) -> void:
	if not alive or ko:
		return
	if is_guard():
		if kind == "gunshot":
			if state != "combat":
				alert()
	else:
		panic(pos)

# ---------------------------------------------------------------- damage

func hit(from: Vector3, headshot: bool, cause := "gun") -> void:
	if not alive:
		return
	die(cause, from)

func die(cause: String, from := Vector3.ZERO) -> void:
	if not alive:
		return
	alive = false
	state = "dead"
	if from != Vector3.ZERO:
		face(position - from, 1.0, 100.0)
		yaw += PI
		model.rotation.y = yaw
	play("Death01", 0.1)
	set_marker("", Color.WHITE)
	collision_layer = 0
	G.mission.on_death(self, cause)

func knock_out() -> void:
	if not alive or ko:
		return
	ko = true
	state = "dead"
	play("Death01", 0.1)
	set_marker("", Color.WHITE)
	collision_layer = 0
	G.mission.on_ko(self)

func strip() -> void:
	var bare: Array = A.OUTFITS["bare"]
	look.colors = bare.duplicate()
	A.apply_look(model, look)
	outfit = "bare"

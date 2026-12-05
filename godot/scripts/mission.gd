extends Node3D
## Story and work: Odette's contract on Victor Hale at the Marlowe, and the precinct bounty board.

var interactables: Array = []
var stage := "intro"          # intro, contract, escape, free
var odette: Person
var hale: Person
var marek: Person
var cast: Array = []
var has_poison := false
var tray_poisoned := false
var hale_drinking := false
var stats := {}
var bounties: Array = []      # active: {name, p, pay, alive_pay, goon, loc}
var taken := {}
var done_bounties := {}
var _dead_t := 0.0
var _flash := 0.0

const OUTFIT_NAMES := {
	"agent": "Suit (none)", "guard": "Security guard", "staff": "Waiter",
	"enforcer": "Head of security", "police": "Police officer", "bare": "Undershirt",
	"target": "Linen suit", "civ": "Civilian", "suit": "Business suit",
}

const BOUNTIES := [
	{"id": "varga", "name": "Dmitri \"Coins\" Varga", "pay": 4000, "alive": 6000, "where": "yard",
	 "blurb": "Fence and loan shark. Broke a dock worker's hands over forty dollars. Hiding in the freight yard with a hired gun."},
	{"id": "brask", "name": "Lena Brask", "pay": 2500, "alive": 3750, "where": "park",
	 "blurb": "Skipped bail on a fraud charge. Meets a buyer in Linden Park most afternoons."},
]

func outfit_name(o: String) -> String:
	return OUTFIT_NAMES.get(o, o.capitalize())

func _w():
	return G.world

# ---------------------------------------------------------------- setup

func setup() -> void:
	stats = {"kills": 0, "witnessed": false, "alerts": 0, "bodies": 0, "accident": false, "spotted": false}
	var s: Dictionary = _w().spots
	odette = _spawn("f", "target", "giver", s.odette, -PI / 2.0)
	odette.display_name = "Odette Laurent"
	odette.look.colors = [Color(0.55, 0.08, 0.1), Color(0.08, 0.08, 0.09), Color(0.05, 0.03, 0.03), Color(0.9, 0.88, 0.84)]
	A.apply_look(odette.model, odette.look)
	odette.idle_anim = "Idle_Talking" if odette.ap.has_animation("Idle_Talking") else "Idle"
	odette.set_marker("!", Color(1.0, 0.85, 0.3))
	odette.pitch = 1.05
	interactables.append({"pos": s.odette, "text": "Talk to Odette", "cb": _odette_talk, "cond": func(): return stage == "intro", "r": 2.6})
	interactables.append({"pos": s.board, "text": "Read the wanted board", "cb": _board, "r": 2.4})
	_objective()

func begin() -> void:
	G.hud.show_title(false)
	G.started = true
	Input.mouse_mode = Input.MOUSE_MODE_CAPTURED
	G.player.cam.current = true
	G.sfx.start_ambience()
	G.hud.radio([
		{"who": "Odette (phone)", "text": "You made it into Port Meridian. Good. I'm a little way up the sidewalk from you. Red coat. Come and say hello, quietly.", "pitch": 1.05},
	])

func _spawn(sex: String, outfit: String, role: String, pos: Vector3, rot: float) -> Person:
	var p := Person.new()
	add_child(p)
	p.setup(sex, A.random_look(G.rng, sex, outfit), outfit, role)
	p.place(pos, rot)
	G.people.append(p)
	return p

func _objective() -> void:
	match stage:
		"intro":
			G.hud.set_objective("Port Meridian", ["Meet Odette Laurent (red coat, up the sidewalk)", "Optional: the precinct wanted board pays for bounties"])
		"contract":
			var lines := ["Eliminate Victor Hale at The Marlowe"]
			if not has_poison and not tray_poisoned:
				lines.append("Opportunity: staff use the service alley on the east side")
			elif has_poison and not tray_poisoned:
				lines.append("Opportunity: poison the champagne tray at the garden bar")
			elif tray_poisoned and hale and hale.alive:
				lines.append("The tray is poisoned. Wait for Hale's next drink.")
			lines.append("Optional: make it look like an accident")
			G.hud.set_objective("Contract: Black Tie", lines)
		"escape":
			G.hud.set_objective("Contract: Black Tie", ["Hale is dead. Leave the area (get clear of The Marlowe)"])
		"free":
			var l := ["Port Meridian is yours to roam"]
			l.append("Check the precinct wanted board for bounties")
			for b in bounties:
				l.append("Bounty: %s (%s)" % [b.name, "Freight yard" if b.where == "yard" else "Linden Park"])
			G.hud.set_objective("Between contracts", l)

func markers() -> Array:
	var out := []
	var s: Dictionary = _w().spots
	if stage == "intro" and odette:
		out.append({"pos": odette.position, "col": Color(1.0, 0.85, 0.3), "label": "Odette"})
	if stage == "contract" and hale and hale.alive:
		out.append({"pos": hale.position, "col": Color(1.0, 0.25, 0.2), "label": "Victor Hale"})
		if not has_poison and not tray_poisoned:
			out.append({"pos": _crates_pos(), "col": Color(0.6, 0.9, 1.0), "label": "Service alley"})
		elif has_poison and not tray_poisoned:
			out.append({"pos": s.bar_tray, "col": Color(0.6, 0.9, 1.0), "label": "Champagne tray"})
	out.append({"pos": s.board, "col": Color(0.6, 0.75, 1.0), "label": "Wanted board"})
	for b in bounties:
		if b.p.alive and not b.p.ko:
			out.append({"pos": b.p.position, "col": Color(1.0, 0.55, 0.15), "label": b.name})
	return out

# ---------------------------------------------------------------- Odette

func _o(text: String) -> Dictionary:
	return {"who": "Odette Laurent", "text": text, "pitch": 1.05}

func _me(text: String) -> Dictionary:
	return {"who": "You", "text": text, "pitch": 0.8}

func _odette_talk() -> void:
	odette.face(G.player.position - odette.position, 1.0, 100.0)
	var menu := {"choices": [
		{"text": "Who wants him dead?", "loop": true, "then": [
			_me("Who's paying?"),
			_o("The Ferrante family. Hale washed their money through that hotel for six years and skimmed every load."),
			_o("Now he's been talking to a federal prosecutor. He testifies on Monday. The Ferrantes would rather he didn't."),
		]},
		{"text": "How do I get in?", "loop": true, "then": [
			_me("Security?"),
			_o("Two at the front gate, two walking the garden, and Marek Duval, his shadow. Marek doesn't trust a face he hasn't hired himself."),
			_o("The staff use a service door off the alley on the east side. Waiters smoke out there when they think nobody's counting."),
			_o("And Hale drinks champagne at the garden bar like a man keeping an appointment. If something were to happen to the tray... nobody calls that murder."),
		]},
		{"text": "Consider it done.", "end": true, "then": [
			_me("Consider it done."),
			_o("Twenty thousand on the usual terms. More if it's clean, and more again if nobody remembers you were there."),
			_o("The Marlowe is east of here, past the towers. Don't be late, and don't be memorable."),
			{"cb": _accept},
		]},
		{"text": "Not tonight.", "end": true, "then": [
			_me("Not tonight."),
			_o("Then don't keep me standing here too long. Hale's party won't last forever."),
		]},
	]}
	G.hud.dialog([
		_o("There you are. Stay where you are. Better we look like two strangers waiting for the same bus."),
		_o("Victor Hale. He's the accountant for half the port, and tonight he's hosting his investors in the garden at The Marlowe."),
		menu,
	])

func _accept() -> void:
	stage = "contract"
	odette.set_marker("", Color.WHITE)
	_spawn_marlowe()
	interactables.append({"pos": _crates_pos(), "text": "Search the crates (rat poison)", "cb": _take_poison, "r": 2.4,
		"cond": func(): return stage == "contract" and not has_poison and not tray_poisoned})
	interactables.append({"pos": _w().spots.bar_tray, "text": "Poison the champagne tray", "cb": _poison_tray, "r": 1.8,
		"cond": func(): return stage == "contract" and has_poison and not tray_poisoned})
	_objective()
	G.hud.toast("Contract accepted: Victor Hale")

func _crates_pos() -> Vector3:
	var d: Vector3 = _w().spots.service_door
	return Vector3(d.x + 4.5, 0, d.z + 5.0)

func _take_poison() -> void:
	has_poison = true
	G.player.action_t = 0.8
	G.player.play("PickUp_Table" if G.player.ap.has_animation("PickUp_Table") else "Interact", 0.15)
	G.sfx.click()
	G.hud.toast("Picked up: rat poison")
	_objective()

func _poison_tray() -> void:
	has_poison = false
	tray_poisoned = true
	G.player.action_t = 1.0
	G.player.illegal_t = 1.0
	G.player.play("Interact" if G.player.ap.has_animation("Interact") else "Idle", 0.15)
	G.sfx.click()
	G.hud.toast("The champagne is poisoned")
	_objective()

# ---------------------------------------------------------------- The Marlowe

func _spawn_marlowe() -> void:
	var s: Dictionary = _w().spots
	var tables: Array = s.tables
	hale = _spawn("m", "target", "target", s.lobby, 0.0)
	hale.display_name = "Victor Hale"
	hale.walk_speed = 1.05
	hale.walk_anim = "Walk_Formal" if hale.ap.has_animation("Walk_Formal") else "Walk"
	hale.route = [
		{"p": s.bar, "wait": 12.0, "anim": "Idle", "face": PI / 2.0, "tag": "bar"},
		{"p": tables[0] + Vector3(-1.2, 0, 0), "wait": 14.0, "anim": "Idle_Talking", "face": PI / 2.0},
		{"p": s.fountain, "wait": 10.0, "anim": "Idle", "face": PI},
		{"p": tables[2] + Vector3(1.2, 0, 0), "wait": 14.0, "anim": "Idle_Talking", "face": -PI / 2.0},
		{"p": s.terrace, "wait": 10.0, "anim": "Idle"},
	]
	hale.state = "route"
	hale.set_marker("TARGET", Color(1.0, 0.3, 0.25))
	hale.lines = ["Six years of numbers and they still can't read a balance sheet.", "Another glass, if you'd be so kind.", "Marek, stop hovering."]
	cast.append(hale)
	marek = _spawn("m", "enforcer", "enforcer", s.lobby + Vector3(-1.5, 0, -1.0), 0.0)
	marek.display_name = "Marek Duval"
	marek.group = "marlowe"
	marek.escort_of = hale
	marek.state = "escort"
	cast.append(marek)
	for side in [s.gate_l, s.gate_r]:
		var g := _spawn("m", "guard", "guard", side, 0.0)
		g.group = "marlowe"
		g.lines = ["Guest list only tonight.", "Keep it moving, pal."]
		cast.append(g)
	for path in [s.patrol_a, s.patrol_b]:
		var g := _spawn("m" if cast.size() % 2 else "f", "guard", "guard", path[0], 0.0)
		g.group = "marlowe"
		g.route = []
		for i in path.size():
			g.route.append({"p": path[i], "wait": 3.0 if i % 2 == 0 else 0.0, "anim": "Idle"})
		g.state = "route"
		cast.append(g)
	var chat := [
		"Hale says the port contract is a sure thing.", "Did you see who's here? Half the harbour board.",
		"The champagne alone must have cost a fortune.", "I heard Victor's been nervous all week.",
		"Marek watches everyone like they owe him money.",
	]
	for i in tables.size():
		for k in 2:
			var sex := "m" if (i + k) % 2 == 0 else "f"
			var off := Vector3(cos(i + k * PI) * 1.2, 0, sin(i + k * PI) * 1.2)
			var gst := _spawn(sex, "suit", "guest", tables[i] + off, 0.0)
			gst.face(-off, 1.0, 100.0)
			gst.idle_anim = "Idle_Talking" if k == 0 else "Idle"
			gst.lines = [chat[(i * 2 + k) % chat.size()]]
			cast.append(gst)
	var bt := _spawn("m", "staff", "staff", s.bar + Vector3(0.0, 0, -1.6), 0.0)
	bt.lines = ["Champagne's on the tray, sir. Mr Hale likes it poured before he arrives."]
	cast.append(bt)
	var smoker := _spawn("f", "staff", "staff", s.alley_smoke, PI / 2.0)
	smoker.idle_anim = "Idle"
	smoker.lines = ["Five minutes. That's all I want. Five minutes without Duval breathing on me.", "If you're looking for the kitchen, it's through the door. Don't tell anyone I let you in."]
	cast.append(smoker)

func on_route_step(_p, _i: int) -> void:
	pass

func on_arrive(p, step: Dictionary) -> void:
	if p == hale and step.get("tag", "") == "bar" and tray_poisoned and hale.alive:
		hale_drinking = true
		G.hud.bark(hale, "Ah. Just the thing.")
		get_tree().create_timer(3.5).timeout.connect(func():
			if hale and hale.alive:
				G.hud.bark(hale, "Something's... wrong with...")
				hale.die("poison"))

# ---------------------------------------------------------------- events

func on_alert(p) -> void:
	stats.alerts += 1
	stats.spotted = true
	if p.group == "":
		return
	for o in G.people:
		if o != p and o.group == p.group and o.alive and not o.ko and not o.alerted and o.position.distance_to(p.position) < 45.0:
			o.alert()

func on_witness(_p) -> void:
	stats.witnessed = true

func on_body_found(body, by) -> void:
	if body.found:
		return
	body.found = true
	stats.bodies += 1
	if body == hale:
		return
	if by.is_guard():
		for o in G.people:
			if o.group == by.group and o.alive and not o.ko and o.state != "combat":
				o.suspicion = maxf(o.suspicion, 0.6)

func on_crime(kind: String, pos: Vector3) -> void:
	for p in G.people:
		if p.alive and not p.ko and not p.is_guard() and p.position.distance_to(pos) < 18.0 and p.can_see_player:
			p.panic(pos)
			stats.witnessed = true

func on_death(p, cause: String) -> void:
	if p == hale:
		stats.accident = cause == "poison"
		_target_down()
		return
	if p == odette:
		G.hud.toast("You killed your handler. Nobody hires you again.", 5.0)
	_bounty_done(p, false)
	if p.role != "bounty":
		stats.kills += 1

func on_ko(p) -> void:
	_bounty_done(p, true)

func on_player_death() -> void:
	G.stop_speech()
	_dead_t = 3.0
	G.hud.toast("You're down.", 3.0)

func _process(dt: float) -> void:
	if _dead_t > 0.0:
		_dead_t -= dt
		G.hud.fade.color.a = clampf(1.0 - _dead_t / 3.0, 0.0, 1.0)
		if _dead_t <= 0.0:
			_respawn()
	elif G.hud and G.hud.fade.color.a > 0.0:
		G.hud.fade.color.a = maxf(0.0, G.hud.fade.color.a - dt)
	if stage == "escape" and G.player and not G.player.dead:
		var c: Vector3 = _w().spots.hotel_center
		var pp: Vector3 = G.player.car.position if G.player.car else G.player.position
		if Vector2(pp.x - c.x, pp.z - c.z).length() > 140.0:
			_complete()

func _respawn() -> void:
	var s: Dictionary = _w().spots
	G.player.respawn(s.player_start, PI / 2.0)
	G.player.set_disguise("agent")
	for p in G.people:
		if p.alive and not p.ko and (p.state == "combat" or p.suspicion > 0.0):
			p.calm_down()
			p.suspicion = 0.0
		if p.state in ["flee", "cower"]:
			p.state = "loop" if p.loop.size.x > 0.0 else "idle"
	G.hud.toast("Back on the street. The city forgets quickly.", 3.5)

# ---------------------------------------------------------------- contract end

func _target_down() -> void:
	stage = "escape"
	hale.set_marker("", Color.WHITE)
	G.hud.toast("Target eliminated: Victor Hale" + (" (accident)" if stats.accident else ""), 4.0)
	_objective()

func _complete() -> void:
	stage = "free"
	var rating := "Butcher"
	if stats.kills == 0 and not stats.spotted and not stats.witnessed and stats.bodies <= (1 if stats.accident else 0):
		rating = "Silent Assassin"
	elif stats.kills == 0:
		rating = "Professional"
	elif stats.kills <= 3:
		rating = "Contractor"
	var pay := 20000
	var rows := [["Contract fee", "$20,000"]]
	if stats.accident:
		pay += 5000
		rows.append(["Accident bonus", "$5,000"])
	if not stats.spotted:
		pay += 5000
		rows.append(["Never spotted", "$5,000"])
	if stats.kills > 0:
		var fine := mini(stats.kills * 2500, 15000)
		pay -= fine
		rows.append(["Non-target casualties (%d)" % stats.kills, "-$%s" % G.hud._fmt(fine), Color(1, 0.45, 0.4)])
	rows.append(["Rating", rating])
	rows.append(["Paid", "$" + G.hud._fmt(pay)])
	G.money += pay
	G.sfx.ui()
	G.hud.show_result("Contract complete", rows, func():
		_objective()
		var lines := []
		if rating == "Silent Assassin":
			lines.append(_o("A heart attack at his own party. The papers will call it tragic. The Ferrantes are calling it art."))
		elif stats.accident:
			lines.append(_o("Poisoned champagne. Messy at the edges, but the coroner will sign whatever he's told."))
		elif stats.kills > 0:
			lines.append(_o("Hale's dead, and so are people who weren't on my list. I'll smooth it over. Once."))
		else:
			lines.append(_o("Hale's gone. Noisy, but done."))
		lines.append(_o("Lie low a while. The precinct board always needs a professional, and Port Meridian is a big city."))
		lines.append(_o("When the next envelope comes, I'll call."))
		G.hud.radio(lines))

# ---------------------------------------------------------------- bounty board

func _board() -> void:
	var opts := []
	for b in BOUNTIES:
		if taken.has(b.id) or done_bounties.has(b.id):
			continue
		opts.append({"text": "%s: $%s dead, $%s alive" % [b.name, G.hud._fmt(b.pay), G.hud._fmt(b.alive)], "end": true,
			"then": [{"who": "Wanted", "text": b.blurb}, {"cb": _take_bounty.bind(b)}]})
	if opts.is_empty():
		G.hud.toast("Nothing new on the board today.")
		return
	opts.append({"text": "Leave it", "end": true})
	G.hud.dialog([{"who": "Wanted board", "text": "Port Meridian Police. Rewards for information leading to arrest. Bring them in alive and it pays half again."}, {"choices": opts}])

func _take_bounty(b: Dictionary) -> void:
	taken[b.id] = true
	var s: Dictionary = _w().spots
	var e := b.duplicate()
	if b.where == "yard":
		var p := _spawn("m", "suit", "bounty", s.yard + Vector3(2, 0, 0), 0.0)
		p.display_name = b.name
		p.idle_anim = "Idle_Talking" if p.ap.has_animation("Idle_Talking") else "Idle"
		p.lines = ["You lost? This yard's private.", "Forty dollars is forty dollars."]
		var g := _spawn("m", "guard", "goon", s.yard + Vector3(-1, 0, 2), 0.0)
		g.group = "varga"
		g.lines = ["Walk away, friend."]
		e.p = p
		e.goon = g
	else:
		var c: Vector3 = s.park
		var p := _spawn("f", "civ", "bounty", c + Vector3(7, 0, 6), PI)
		p.display_name = b.name
		p.lines = ["I'm waiting for someone. Not you."]
		e.p = p
	e.p.set_marker("WANTED", Color(1.0, 0.55, 0.15))
	bounties.append(e)
	G.hud.toast("Bounty taken: " + b.name)
	_objective()

func _bounty_done(p, alive: bool) -> void:
	for b in bounties:
		if b.p == p:
			bounties.erase(b)
			done_bounties[b.id] = true
			var pay: int = b.alive if alive else b.pay
			G.money += pay
			p.set_marker("", Color.WHITE)
			G.sfx.ui()
			G.hud.toast("Bounty %s: %s. +$%s" % ["brought in" if alive else "closed", b.name, G.hud._fmt(pay)], 4.0)
			_objective()
			return

# Pale Ledger (Godot 4)

This is the Godot 4 version of *Pale Ledger*, a modern contract-killer game set in Port Meridian. It sits alongside the original three.js game in `../game`. The engine and the free Quaternius art kits give it real character models, a city built from modular street pieces and proper lighting, which the hand-built three.js version couldn't match.

**What's in this build (vertical slice):**

- Port Meridian: a 6 × 6 block downtown with:
  - glass towers and brick blocks;
  - The Marlowe hotel and its garden party;
  - a police precinct with a wanted board;
  - Linden Park and a freight yard.
- Highway 9 runs west out of the city through forest and hills.
- Traffic that drives the street grid and stops for people and cars, plus parked cars to break into. Your own sports car is parked at the start.
- A sidewalk crowd that streams in and out around you.
- Third-person movement, aiming, shooting, subduing, disguises from bodies, and restricted areas.
- Guards that grow suspicious, call out and fight. A head of security who sees through staff disguises. Bodies that get found.
- **Contract: Black Tie.** Odette Laurent briefs you in a branching conversation; Victor Hale is the target.
  - Get in through the service alley.
  - Take the rat poison and poison the champagne tray for an accident kill, or do it any other way.
  - Escape, then get a rating (Silent Assassin / Professional / Contractor / Butcher) and payout.
- **Wanted board** at the precinct, with two bounties. Bringing a target in alive (subdued) pays 50% more.
- Spoken dialogue through the platform's text-to-speech, plus subtitles.
- HUD: objectives, minimap, full map (M), prompts, suspicion meter, health and ammo.

**Still to port from the three.js game:**

- the San Ysidro valley;
- the horse;
- the rest of the three-act story;
- day/night cycle and weather;
- police pursuit;
- saving.

## Controls

| Key | Action | Key | Action |
|---|---|---|---|
| WASD | Move / drive | Mouse | Look |
| Shift | Run | C | Crouch |
| Space | Jump / handbrake | E | Talk, use, get in or out of a car |
| RMB / LMB | Aim / shoot | R | Reload |
| Q | Subdue (non-lethal) | F | Take a disguise from a body |
| M | Map | N | Voices on / off |
| P / Esc | Pause | Enter, 1–4 | Skip a line, pick a dialogue choice |
| H | Horn | | |

## Run and build

You need Godot 4.7 (the Compatibility renderer, so it runs on WebGL 2 and older GPUs).

```bash
cd godot
godot --import                 # first time: imports the art
godot res://scenes/main.tscn   # play
./tools/export_web.sh          # web build in build/web (wasm and pck shipped as gzipped base64 text, see tools/web_post.py)
```

`tools/export_web.sh` needs the Godot web export templates. The web export only packs the assets the game actually loads. That list lives in `export_presets.cfg`. Regenerate it with `godot --headless res://tools/deps.tscn`, which writes `build/used.txt`.

Test harnesses (they need a display, e.g. `xvfb-run`):

- `tools/play.tscn -- OUT`: a scripted playthrough of the contract with a screenshot at each step.
- `tools/shot.tscn -- OUT`: screenshots of the city only.

## Code

All game code lives in `scripts/`:

| File | What it does |
|---|---|
| `world.gd` | Builds the city, highway and countryside. Static meshes are batched into MultiMeshes per 225 m chunk, with distance culling and far LOD boxes. |
| `assets.gd` | Autoload `A`: loads models, clothing recolours (`shaders/person.gdshader`), materials, the animation library. |
| `game.gd` | Autoload `G`: shared state, input map, speech. |
| `player.gd` | Player movement, camera, shooting, interactions, driving. |
| `person.gd` | NPCs: routes, sidewalk loops, fleeing, perception, suspicion, combat. |
| `car.gd`, `traffic.gd` | Car handling and AI traffic on the grid. |
| `crowd.gd` | Pedestrians that stream in and out around the player. |
| `mission.gd` | Odette, the Marlowe contract, the wanted board. |
| `hud.gd` | Interface and dialogue. |
| `sfx.gd`, `fx.gd` | Procedural sound and hit effects. |

`shaders/facade.gdshader` draws tower windows procedurally, so the glass towers cost one box each.

## Credits

All 3D art is by [Quaternius](https://quaternius.com), released under CC0 1.0 (public domain):

- Downtown City MegaKit
- Stylized Nature MegaKit
- Universal Base Characters
- Universal Animation Library
- Modular Streets / Street Pack
- Cars pack
- Toon Shooter Game Kit (props)

Code, shaders and sound are generated or hand-written for this project.

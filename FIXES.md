# Fixes (20 Dec 2026)

This copy is the original `PYRASENSE.zip` with the fixes below. On 20 Dec, every file not listed at the
end was byte-for-byte the original. Later work is documented where it lives, for example the
multi-dataset wildlife model in `ai_engine/README.md`.

## 1. Wind model (Python engine 1.2)

| Bug | Fix | Regression test (`backend/tests/test_wind_shift.py`) |
|---|---|---|
| First dispatch planned around fires nobody had reported (`DEBUG_GUIDE.md` 4.1(2)) | `response.dispatch` plans only on the fire area nearest the alert | `test_first_dispatch_ignores_an_unreported_fire` |
| Replanner cost and threatened assets counted unreported fires | every replan forecast is masked to the known fronts' areas | `test_replan_ignores_an_unreported_fire` |
| Duplicate front ids when one reported fire splits (`DEBUG_GUIDE.md` 4.1(1)) | areas sharing their first alert are one front | `test_front_ids_stay_unique_when_a_fire_splits` |
| `reweather` slowed edges for lines finished after the fire left the cell | slowdown decided when the fire leaves the cell, as in normal spreading | `test_reweather_is_exact_when_a_line_was_finished_mid_edge` |
| `reweather` assumed all in-flight fire ran at the previous tick's weather | per-cell rate history; distance covered summed over the real rate segments | `test_reweather_keeps_each_edges_real_rate_history` |

All five tests fail on the original code and pass here.

`DEBUG_GUIDE.md` 4.3 (sealed fires): the Python engine does not seal fires. A line slows fire to 3 %
and does not block it, and containment is computed at the end of the run, so a regrowth after a wind
reversal moves the containment time later. The TS engine seals, so the two can differ after a reversal.

## 2. Running it locally

Run from a fresh copy of this folder on Windows 11 with Node 24.20 and Python 3.12:

| Part | Result |
|---|---|
| Website (`npm ci`, `npm run dev`) | every command-centre page loads with the database (top bar: REAL LANDSCAPE · SIMULATED EVENTS); a Wind Shift run and an Original vs Adaptive comparison are saved; no console errors |
| Website checks | `npm run build` (one chunk-size warning), `sim:test`, `db:test`, `wind:test`, `grid:test` pass |
| Backend | 69 tests pass; `uvicorn` starts; health, bootstrap, configs and the ML model answer |
| `ai_engine` | 20 tests pass |
| Data checks | 12 tests pass; both data packs report `VALID_DATA_PACK` |

Errors found and fixed:

| Error you would see | Cause | Fix |
|---|---|---|
| Opening http://127.0.0.1:8000, the address `uvicorn` prints, shows `{"error":{"code":"NOT_FOUND","message":"Not Found"}}` | nothing was served at `/` | `/` redirects to the API docs at `/docs` (`backend/app/main.py`; test `test_root_opens_the_api_docs`) |
| `validate_data.py data/prepared/nilgiris_public_2021` prints `INVALID` with `manifest: 'schema_version'` | the validator only knew the schema 1.0 manifest; the newer pack, which the database is built from, has the `prepare_public_data.py` format | `scripts/validate_data.py` reads both formats and also checks each file's declared row count; 3 new tests in `tests/test_data_contract.py` |
| `python ...` from the README prints "Python was not found; run without arguments to install from the Microsoft Store" | on Windows, `python` can be the Microsoft Store alias | `README.md` and `DEBUG_GUIDE.md` use `py -3.12` |

## 3. Website design

The story site and the command centre were reworked to drop the stock look (Geist with Instrument Serif,
near-black with an amber accent, tracked all-caps mono labels, numbered section markers, word-by-word
blur reveals, pill buttons with arrows). The direction is "a fire watch over the Blue Mountains":

- blue-slate surfaces from the Nilgiri ridges at dusk; colour kept for meaning (ember for fire, dry grass
  for unusual or simulated, sky for sensors, shola green for vegetation);
- one family, IBM Plex Sans (already a dependency), Light for headlines; Plex Mono only for coordinates;
- sentence-case labels; step numbers only where the content is a real sequence;
- one motion moment (the hero ridgelines rising); nothing else waits for scroll to appear;
- slogans rewritten as plain statements; the attention queue marks each item's kind with a left rule.

No data, engine or behaviour changed. All website checks still pass. Details: `frontend/README.md`,
"Design direction".

## 4. Wind model in the website's TypeScript engine (22 Dec 2026, browser engine 1.2)

The website runs its own TypeScript copy of the simulation (`frontend/src/sim/`). It had three of the
five bugs above; they are now fixed the same way as in Python.

| Bug | Fix | Check (`npm run wind:test`) |
|---|---|---|
| `replan.ts`: `planCost` and `threatenedMask` counted fires nobody had reported (fix 2 above) | every replan forecast is cut to the cells of known fronts; with no known front nobody is released | "the replanner ignores a fire nobody has reported" |
| `fire.ts` `reweather` slowed edges for lines finished after the fire left the cell (fix 4) | the slowdown is decided when the fire leaves the cell, as in `advance` | "reweather stays exact when a line is finished part-way across an edge" and "reweather with the same weather changes nothing ... with N line cells built" |
| `fire.ts` `reweather` used `before` for every in-flight edge (fix 5) | each cell's spreading weather and every earlier shift are recorded; the share covered is summed over those segments | "reweather uses each edge's real rate history" |

All four checks fail on the old code and pass on the fixed code. The other website checks still pass:
type check, `sim:test` (9), `db:test` (43), `grid:test` (73), and `wind:test` now has 21 checks. In
the Wind Shift runs the old re-timing counted about 1 ha as already burning when the wind changed; the
10-seed Original vs Adaptive medians are now 83 and 43 ha (were 82 and 42.5), adaptive still lower on
all 10 seeds. The first dispatch already planned only around the alert's own fire in this engine.

## 5. 3D views: WebGL contexts (22 Dec 2026)

The browser console showed "Too many active WebGL contexts. Oldest context will be lost." A page may hold
about 16 WebGL contexts, and the browser drops the oldest beyond that, which can blank a 3D view.

- Cause: three.js `renderer.dispose()` frees GPU memory but keeps the context until garbage collection, so
  each closed 3D view left one behind; every story map also ran a WebGL probe that never closed. In the dev
  server (React StrictMode mounts each view twice) the landing page alone opened 24 contexts.
- Fix (`frontend/src/utils/webgl.ts`): every 3D view releases its context when React unmounts it, and the
  probe runs once per page. Measured in the dev server: 6 live contexts on the landing page (one per 3D
  view) instead of the capped 16, 1 in the command centre after switching to 3D and back, no warnings.
- If the browser takes a context away anyway (a graphics driver reset), a story map switches to its flat
  version and the command centre's 3D view offers "Restart the 3D view". Both paths were tested by dropping
  a context on purpose. Its notes now sit in the part of the map no panel covers.

All website checks still pass: `npm run build` (same chunk-size warning), `sim:test`, `db:test`,
`grid:test`, `wind:test`.

## 6. The Nilgiris in 3D (22 Dec 2026)

The simple 3D model of the study area is replaced by the real landscape, and a new page shows the animals of the whole
district. How it works: `frontend/README.md`, "2D or 3D on every map page" and "The landscape".

- **Animals page** (`#/nilgiris`): 50 kinds of wild animals with the forest department's English and Tamil names, in 771
  simulated groups that follow daily routines.
- **Command centre:** the 3D view on every map page stands on the same landscape, with flames, smoke, burnt ground,
  vehicles, crews, cameras and herds. The plain model still opens for other regions and demo data.

Found and fixed on the way:

| Problem | Fix |
|---|---|
| At the end of a run the flames went out although the fire was still moving | cells just ahead of a moving front are dated by its pace (`render/burn.ts`); checked by `fire3d:test` |
| Search suggestions were cut off by the top bar; at about 1,024 px the bar was too full | suggestions may leave the bar; long texts appear only from 1,280 px |
| On phones, and in wider windows with side panels open, parts of the playback bar lay on top of each other, and "Show trends" lay on the legend | both follow the width of the dock, not of the window; where it is narrow, the time line moves to a second row |
| When a browser limits the frame rate, for example to save the battery, the picture was made less sharp for nothing | the sharpness comes back when lowering it did not help (`render/world.ts`) |
| "Skip to when it wakes" missed short flights and jumped almost a day | the next moment is searched minute by minute |

Checks: `npm run wildlife:test` (37) and `npm run fire3d:test` (25) are new; every other check still passes.

## 7. Maps (23 Dec 2026)

The 2D maps showed blocky, dark green ground, and the quick buttons existed only in the 3D view.

- **Ground:** every 2D map stands on a picture of our own 3D landscape from straight above, sharp enough to show single
  trees. It is not a satellite photograph: trees, tea and houses stand where the land cover and map data have them. The
  landing page uses the same picture, on its relief and on its flat maps.
- **3D first:** on computers the command centre opens in 3D, on touch devices with the lighter 2D map. The last choice is
  remembered.
- **Same controls on every map page, in 2D and in 3D:** Overview, Top, Fire, Animals and Labels, with clock, compass and
  wind. Each press of Fire or Animals goes to the next one and says what it is.
- **One camera:** both maps look at the same place, also after a switch, and a scenario's run moves them to its fire.

Found and fixed on the way:

| Problem | Fix |
|---|---|
| Labels could lie under the legend, the buttons or an open panel | they look for a free side; warnings, alerts and the selection are always shown |
| In a crowd an animal's badge covered the warning "no unit within 30 min", and in 3D a potential fire had no name | what needs the operator is named first and stays readable, in the same words in 2D and 3D; less important badges under it shrink to a dot |
| On laptop screens the open legend covered the west of the study area, with an alert in it | it starts folded where it would lie over the area |
| Fire flew to a small part of the front ("1 cell burning") | it goes to the middle of the whole fire (`components/maps/spots.ts`) |
| Changing page or running a scenario left the 3D camera deep in the forest | both maps follow one place (`command/goTo.ts`) |
| At about 768 px the folded legend lay under the zoom button | it gives way |
| On phones and upright tablets the 3D overview cut off the sides of the study area | the camera goes as far back as the area needs |
| In the landing page's chapters the right corner of the relief was cut off | the whole square fits |
| On phones and tablets the landing page's first words stood on bright hills, and its map cards lay on names and on each other | a soft shade as tall as the words; legend and source notes stand in one stack; names keep off the cards |

Checks: `npm run fire3d:test` has 14 new ones (39); every other check still passes.

## 8. Aircraft (26 Dec 2026, browser engine 1.3)

Two helicopters and a water plane can now help the crews: in the engine, in the setup and live panel, on both maps, in the
comparison and in the 11 languages. Rules, sources, results and limits: `docs/AIRCRAFT.md`. Without aircraft every run is the same
as in engine 1.2 (80 runs, 4,560 steps compared).

Found by the new tests while finishing it, and fixed:

| Problem | Fix |
|---|---|
| An aircraft whose piece of edge was out dropped its load on another fire 4.3 km away in the same minute | it flies there with its load and needs the time for it (`act` in `sim/air.ts`) |
| Water could erase a fire that starts later in the same ten minutes | `Fire.putOut` keeps the coming ignitions (`sparks` in `sim/fire.ts`) |
| The water plane circled longer than its fuel lasts | fuel is checked while it circles |
| Aircraft that were called again on their way home got ready in mid-air | they turn round, or land and refuel first |
| On the maps both helicopters flew in at the same spot, so that two looked like one, and the plane passed 14 m under a hovering helicopter | each one looks ahead along its round and waits its turn (`three/flights.ts`) |
| The name of an aircraft covered the aircraft in 3D | names of things in the air stand beside or above their badge (`render/pins.ts`) |

Checks: `npm run air:test` (36) is new, `db:test` has 11 more than this file last said (54), `fire3d:test` 4 more (43), `grid:test` 3 more (76).

Also changed: test builds no longer copy the 86 MB of `public/` each time (`vite.config.ts`), and the comparisons are now called
**Detection**, **Replanning** and **Aircraft**.

## 9. Aircraft that can be seen, and a camera that films the run (26 Dec 2026)

After section 8 a normal run still showed no aircraft: they had to be switched on in the setup, the camera stayed far away over the
whole area, and on the picture they passed in a flash. Now every run has two helicopters, and the camera flies to the fire by itself and
films it (**Film** in the bar over the map; `docs/AIRCRAFT.md` section 6). The engine is the same: results for the same settings did not
change. A run with the settings it opens with now has helicopters, so its numbers differ from before.

| Problem | Fix |
|---|---|
| No aircraft unless somebody switched them on | two helicopters are chosen at first (`sim/setup.ts`); the Detection and Replanning comparisons leave them out |
| While a run played, aircraft flew up to 12 times too fast to follow | at most about 2 to 3 times, and the run plays slower while they come (`three/flights.ts`, `three/film.ts`) |
| Burnt ground turned wet before any water had fallen on it, and looked like a lake | the picture waits for the first drop; wet ash is dark with a bluish sheen |
| With two fires far apart, about a fifth of the falling water was drawn between them | an aircraft first flies to the new fire (`three/flights.ts`); `air:test` has a check that failed before |
| A helicopter that was called back soon after a drop jumped 14 km to its reservoir | it flies there |
| Crews stood hidden under trees, and herds raced across the picture | the camera looks for a free view (`lookout` in `three/place.ts`), and animals near it walk at their real speed |
| In a narrow window nothing on the map said where to start a run | the bar below the map has a **Run simulation** button of its own |

Checks: `air:test` 39 (3 new), `fire3d:test` 53 (10 new). The film was also looked at picture by picture in the dev server, in 3D and
in 2D, in a narrow and in a wide window. Not tried: a real phone.

## 10. A run waits until its map is there (27 Dec 2026)

Found on the live site right after publishing sections 8 and 9: the **Run simulation** button is there after two seconds, but on a first
visit the 3D landscape took about 21 seconds to load. A run that was started at once played on without a picture, and when the
landscape appeared it was 17:20 of 18:00.

| Problem | Fix |
|---|---|
| A run played while its map was still loading: 21 seconds in 3D, a few seconds in 2D on a slow phone line | the clock of the run waits for the map (`sim/stage.ts`), and a card says so. The same when somebody changes to the 3D view during a run |
| On such a phone the film camera switched itself off, so there was no film at all: a new film took the last place that a page had named for a wish to look elsewhere | it only listens to places named from then on (`followPlace` in `command/goTo.ts`) |
| With a file of the landscape missing, the plain 3D model was open but stayed hidden behind the loading card | files that still arrive after that say nothing any more (`three/open.ts`) |

A connection that stalls does not hold a run for ever: when no further part of the map has arrived for 45 seconds, it plays all the same.
The engine and its results are the same.

Checks: `fire3d:test` 58 (5 new). In a browser with an empty cache and a slowed-down line: a first visit with Run pressed at once, in 3D
and at phone size; a missing file; changing to 2D, to 3D, pause and "To end" while it loads. Not tried: a real phone.

## 11. Water that lands on the flames, and animals that live (28 Dec 2026)

Measured on the version before: of 14 helicopter loads on the picture 13 landed beside the fire, about 1 % of the water hit flames, and
the plane's load came down some 400 m away. The aircraft poured over the middle of a 100 m cell; the flames are a thin line somewhere in it.

| Problem | Fix |
|---|---|
| Water fell beside the fire | aircraft aim at flames that stand on the picture at the minute the water lands (`three/aim.ts`, `nilgiris/flames.ts`), on both maps |
| The front ran away under the falling water, or went out a second before it landed, when the simulation took its next step | the clock of the picture nearly stands still while water falls (`three/glide.ts`), and the picture keeps its fire until the water is down |
| Nothing happened where the water landed | flames go down there, the ground is wet and it steams (`nilgiris/doused.ts`) |
| The camera flew on with the aircraft and left before the water was down | it goes down with the water and stays with the flames |
| Animals that stood or fed did not move for many seconds, and none of them ever turned its head | every animal has a small life of its own (`nilgiris/render/life.ts`): it looks about, lifts its head between two bites, steps to the next tuft, shifts its weight and does what its kind does |
| The peacock's train stood up in the air while it fed, a hare stretched like a tent at every slow hop, monkeys and reptiles were statues, feet snapped back when a small animal stopped | corrected in `rig.ts` and `actors.ts` |
| In the film of the default run no animal could be seen: 56 m away, between treetops | herds stand on open ground, the camera goes close and branches give way; a herd that flees comes running in |

The simulation and its results are the same: all of this is on the picture only. `docs/AIRCRAFT.md` section 6 lists what is done for the picture.

Checks: `move:test` (new, 17), `fire3d:test` 62 (4 new). Fifteen runs with helicopters and a plane (five scenarios, three seeds each), every
drop of water followed to the ground:

| | Loads | Beside the fire | Water on flames: helicopters | Water on flames: plane |
|---|---:|---:|---:|---:|
| Before | 58 | 48 | 11 % | 1 % |
| Now | 65 | 0 | 87 % | 65 % |
| Now, played at double speed | 52 | 2 | 76 % | 57 % |

The plane hits less, because its strip of water is straight and the edge of a fire is not. The sum that says where flames stand was compared
with what the graphics card draws: over 1,573 burning pixels it is off by half a percent on average. Watched in 3D and in 2D, in a narrow and
in a wide window, and eight kinds of animals on their own page. Not tried: a real phone.

## 12. Crews that work (28 Dec 2026)

Fire engines, the bulldozer and all people were fixed models: they stood where the simulation put them and did not move while it burned.

| Problem | Fix |
|---|---|
| People stood like statues | they have joints now (`nilgiris/render/puppet.ts`, `joints.ts`): they rake, saw, dig, beat out flames, hold the hose, point, wave, talk, use the radio, walk and run (15 movements), with their feet on the ground and their hands on the tool |
| The fire engine only stood there | wheels turn and steer, blue and red lights flash, a hose lies on the ground, two people hold it, and its water lands on flames within reach (`three/crew.ts`, `atwork.ts`) |
| The bulldozer only stood there | it pushes earth in front of its blade, lifts it, backs up and starts again, with running tracks, exhaust, dust and an amber light |
| Vehicles jumped to a new place | they drive there; whoever is watched from close by finishes where they are first |
| In the film crews were small figures far below | the camera goes as close as 14 to 30 m, to a bulldozer from the front, and branches give way; engine and bulldozer are both shown in a run that has them |
| Water was missed because a crew was on the picture just then | the film leaves for an aircraft in time, and does not begin with a crew when water is about to fall |
| The camera swung up to 4 km high on its way from a crew to an aircraft | it stays lower, and it does not set off for one that is too far away to be reached in time |

The simulation and its results are the same. Measured in a headless browser on this laptop, the crews cost about 1 ms a picture (8 without, 9 with them, seen from close by).

Checks: `crew:test` (new, 25), `fire3d:test` still 62. Three of those were set anew because crews now take their part of the film: a run may last
up to 100 seconds (95 before), at least 6 loads of water must be on the picture over all runs (8 before), and the camera may turn by 140 degrees a
second for a moment (120 before). They also found two mistakes of this work: an arm that jumped up while waving, and a hose that aimed further
than its water flies. Looked at picture by picture: the default run in a narrow and in a wide window, *Dry wind*, a village and a ranger's
post. Not tried: a real phone.

## 13. Animals that run in fear (28 Dec 2026)

| Problem | Fix |
|---|---|
| A fleeing herd ran for about four seconds on the picture, then stood, walked or fed with the fire still close | it runs as long as the fire is near (`three/fear.ts`): within 1 km of flames, or within 2.6 km when the fire has driven it away |
| Herds near a fire that the simulation still or again calls normal moved as if nothing had happened | on the picture they are afraid as well; their state in labels, alerts and results is unchanged |
| Running looked like a fast walk in formation, elephants only walked | each animal dashes, falls back and swerves, and its legs follow the way it really takes; ears back, tails up, more leaps, heads thrown round to the fire, elephants with spread ears and lifted trunk; elephants run at 5.4 m/s |
| A running herd would have left the view of the **Animals** button | the view goes along until somebody moves the map |

The simulation and its results are the same.

Checks: `fire3d:test` 65 (3 new), `move:test` 19 (2 new). One was set anew: of a herd on the run at least 40 % of the animals must be in the
picture (55 % before), because 24 deer at full speed are wider than the picture. Looked at picture by picture: the default run in a narrow window
(boar, gaur), *Two fires* (elephants), *Ridge fire* (deer), and deer on the animals page. Not tried: a real phone.

## Changed files

- `backend/app/services/sim/fire.py`, `replan.py`, `response.py`, `params.py` (`ENGINE_VERSION` 1.2)
- `backend/app/services/sim/fronts.py` (new)
- `backend/app/main.py` (`/` opens the API docs)
- `backend/tests/test_wind_shift.py` (5 new tests), `backend/tests/test_api.py` (1 new test)
- `scripts/validate_data.py`, `tests/test_data_contract.py` (3 new tests)
- `docs/WIND_SHIFT.md` (new §4a, results re-measured with engine 1.2)
- `README.md`, `DEBUG_GUIDE.md` (run commands, test counts, engine version, fixed items)
- `frontend/src/` (design rework: tokens, fonts, story sections, command-centre shell and panels),
  `frontend/README.md`
- 22 Dec: `frontend/src/sim/fire.ts`, `replan.ts`, `engine.ts` (`ENGINE_VERSION` 1.2), `windtest.ts`
  (4 new or stronger checks); `frontend/README.md`, `DEBUG_GUIDE.md`, `docs/WIND_SHIFT.md`,
  `docs/PYRASENSE_HANDOFF.md`
- 22 Dec: `frontend/src/utils/webgl.ts` (new), `story/topo.ts`, `story/kit.tsx`, `story/TopoBackdrop.tsx`,
  `three/scene3d.ts`, `three/hud.tsx`, `three/Sim3D.tsx`, `three/Map3D.tsx` (WebGL contexts)
- 22 Dec, 3D: `frontend/src/nilgiris/` and `frontend/public/nilgiris/` (new); in `frontend/src/three/` the new
  `landscape.ts`, `open.ts`, `place.ts`, `study.ts`, `placetest.ts` and changes to `scene3d.ts`, `mapView.ts`, `hud.tsx`,
  `Sim3D.tsx`, `Map3D.tsx`; `components/maps/useCellClick.ts` and `command/goTo.ts` (new); `App.tsx`, `index.css`,
  `state/store.tsx`, `command/CommandApp.tsx`, `components/layout/`, `components/maps/`, `components/dock/Dock.tsx`,
  `modes/Simulation.tsx`, `ScenarioLab.tsx`, `Wildlife.tsx`, `story/`; `package.json` (two test scripts)
- 23 Dec, maps: new `frontend/public/nilgiris/aerial/`, `frontend/src/nilgiris/front.ts`, `three/built.ts`,
  `story/photo.ts`, and in `components/maps/` `aerial.ts`, `fireLayer.ts`, `pinHtml.ts`, `MapTools.tsx`, `spots.ts` and
  `look.ts`; changes in `components/maps/`, `components/dock/Dock.tsx`, `components/layout/Shell.tsx`, `command/`, `three/`,
  `nilgiris/render/`, `modes/Simulation.tsx`, `ScenarioLab.tsx`, `story/`, `state/store.tsx`, `utils/risk.ts`,
  `utils/format.ts`, `sim/world.ts` (one capital letter), `index.css`; `DEBUG_GUIDE.md`, `DESIGN.md`,
  `THIRD_PARTY_NOTICES.md`, `frontend/README.md`
- 26 Dec, aircraft: new `docs/AIRCRAFT.md`, and in `frontend/src/` `sim/air.ts`, `sim/airtest.ts`, `three/flights.ts`,
  `components/maps/airLayer.ts`, `nilgiris/render/aircraft.ts`, `nilgiris/render/spray.ts`; changes in `sim/` (`engine.ts`
  `ENGINE_VERSION` 1.3, `fire.ts`, `fronts.ts`, `metrics.ts`, `params.ts`, `response.ts`, `types.ts`, `world.ts`, `SimProvider.tsx`,
  `dbtest.ts`), `modes/Simulation.tsx`, `components/maps/`, `nilgiris/render/` (`burn.ts`, `pins.ts`, `terrain.ts`, `things.ts`),
  `three/` (`Sim3D.tsx`, `landscape.ts`, `place.ts`, `placetest.ts`, `props.ts`, `scene3d.ts`), `command/base.css`,
  `i18n/lang/` (113 new texts in each file), `server/pyrasenseDb.mjs` (litres as a unit), `package.json`, `vite.config.ts`;
  `README.md`, `DEBUG_GUIDE.md`, `THIRD_PARTY_NOTICES.md`, `frontend/README.md` and three files in `docs/`
- 26 Dec, film camera: new in `frontend/src/` `three/film.ts`, `components/maps/film2d.ts`, `sim/setup.ts`; changes in
  `nilgiris/render/` (`orbit.ts`, `blaze.ts`, `terrain.ts`), `three/` (`flights.ts`, `hud.tsx`, `landscape.ts`, `place.ts`,
  `placetest.ts`, `scene3d.ts`, `Sim3D.tsx`), `components/maps/` (`MapCanvas.tsx`, `MapChrome.tsx`, `MapTools.tsx`, `airLayer.ts`),
  `command/CommandApp.tsx`, `command/base.css`, `modes/Simulation.tsx`, `sim/SimProvider.tsx`, `sim/airtest.ts`, `i18n/lang/`
- 27 Dec, a run waits for its map: new `frontend/src/sim/stage.ts`; changes in `sim/SimProvider.tsx`, `three/` (`Sim3D.tsx`, `hud.tsx`,
  `open.ts`, `placetest.ts`), `command/` (`CommandApp.tsx`, `goTo.ts`), `components/maps/` (`MapCanvas.tsx`, `MapTools.tsx`),
  `i18n/lang/` (two new texts in each file); `DEBUG_GUIDE.md`, `frontend/README.md`, `docs/AIRCRAFT.md`, `docs/DESIGN_COMMAND_CENTRE.md`
- 28 Dec, water on the flames and livelier animals: new in `frontend/src/` `three/aim.ts`, `three/glide.ts`, `nilgiris/flames.ts`, `nilgiris/doused.ts`,
  `nilgiris/noise.ts`, `nilgiris/movetest.ts` and `nilgiris/render/life.ts`; changes in `three/` (`flights.ts`, `film.ts`, `landscape.ts`, `place.ts`,
  `placetest.ts`), `nilgiris/` (`wildlife.ts`, `view.ts`), `nilgiris/render/` (`rig.ts`, `actors.ts`, `blaze.ts`, `burn.ts`, `flora.ts`, `maps.ts`,
  `orbit.ts`, `spray.ts`, `world.ts`), `components/maps/` (`airLayer.ts`, `film2d.ts`, `fireLayer.ts`, `MapCanvas.tsx`), `sim/airtest.ts`,
  `package.json`, `.gitignore`; `README.md`, `DEBUG_GUIDE.md`, `frontend/README.md`, `docs/AIRCRAFT.md`, `docs/DESIGN_COMMAND_CENTRE.md`
- 28 Dec, crews that work: new in `frontend/src/` `three/crew.ts`, `three/atwork.ts`, `three/crewtest.ts` and in `nilgiris/render/` `puppet.ts`,
  `joints.ts`, `gear.ts`; changes in `three/` (`film.ts`, `landscape.ts`, `place.ts`, `placetest.ts`), `nilgiris/doused.ts`, `nilgiris/render/`
  (`burn.ts`, `orbit.ts`, `spray.ts`, `things.ts`), `package.json`, `.gitignore`; the same guides
- 28 Dec, animals in fear: new `frontend/src/three/fear.ts`; changes in `three/` (`landscape.ts`, `film.ts`, `place.ts`, `placetest.ts`),
  `nilgiris/` (`wildlife.ts`, `movetest.ts`), `nilgiris/render/` (`actors.ts`, `life.ts`, `orbit.ts`, `rig.ts`); `DEBUG_GUIDE.md`,
  `frontend/README.md`, `docs/AIRCRAFT.md`
- 22 Dec, documents: `README.md`, `DEBUG_GUIDE.md`, `DESIGN.md`, `THIRD_PARTY_NOTICES.md`, `docs/DATA_PLAN.md`,
  `frontend/README.md`
- `FIXES.md` (this file)

Simulation results only: the parameters are uncalibrated, and nothing here says anything about real fires.

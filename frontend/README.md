# PYRASENSE — frontend

*See the signals before the flames.* Wildfire intelligence website for the Nilgiris study area: a scroll-driven launch page, an operational command centre with a 2D map, a realistic 3D view and a time-stepped simulation engine, and the whole Nilgiris in 3D with 50 kinds of wild animals.

It runs on the **PYRASENSE database** (`../database/pyrasense_demo.db`, SQLite). Terrain, land cover and weather in it are real public data (Copernicus DEM GLO-30, ESA WorldCover 2021, ERA5 via Open-Meteo). Cameras, units, herds, anomalies and every simulation are simulated and labelled SIMULATED. No backend, API key or internet connection is needed: the local Vite server reads the database file itself.

## Run it

Needs Node.js 22.13 or newer (it uses the built-in `node:sqlite`). Tested on Node 24.

```powershell
cd frontend
npm install
npm run dev
```

Open http://127.0.0.1:5173. The command centre's top bar should say **Real landscape, simulated events**. If it says **Demo data only**, the database was not found; the Data page says why.

| Script | What it does |
|---|---|
| `npm run dev` | Development server, reads the database |
| `npm run build` | Type check + production build into `dist/` |
| `npm run preview` | Serves the production build, still reads the database |
| `npm run build:online` | The version for a web host without a server, into `dist-online/`. `firebase deploy` runs it by itself |
| `npm run typecheck` | TypeScript check only |
| `npm run sim:test` | Simulation engine self-test on the demo data (9 checks) |
| `npm run grid:test` | Whole pipeline, including both 3D views, on 64×64, 40×90 and 100×72 maps with messy data |
| `npm run db:test` | Whole pipeline on a copy of the real database, including saving runs, runs with aircraft and a live disruption (54 checks) |
| `npm run wind:test` | Wind Shift on the real database: disruptions without a restart, replanning, determinism (21 checks). Add `-- --study` for the 10-seed original-vs-adaptive table |
| `npm run air:test` | Aircraft on the real database: water on the fire model, flying times, fuel, daylight and wind limits, every litre counted, the same results as engine 1.2 without aircraft, and how they fly on the maps (39 checks). Afterwards `node .airtest/airtest.js compare 40` prints the table of docs/AIRCRAFT.md |
| `npm run wildlife:test` | The animals page's simulation on the real map: right heights and habitats, daily routines, no jumps, flight from a fire, the same animals on every visit (37 checks) |
| `npm run move:test` | How all 64 animal models move: feet that hold the ground, no head that jumps, muzzles at the grass, lying down and getting up, that each does what its kind does, and what fear looks like (19 checks) |
| `npm run crew:test` | People and vehicles at a fire: every person has bones that move, nobody stands like a statue, feet do not slide, hands are on their tools, wheels do not skid, the bulldozer pushes and backs up, hoses hit what they aim at, everybody in a crew has something to do (25 checks) |
| `npm run fire3d:test` | What the realistic 3D view shows is what the simulation says: flames, cleared lines, vehicles, houses, camera traps, herds; the lakes and landing places of the aircraft; where the buttons over the maps go to, that names which must be read are readable, whole runs with the film camera, that water from the air lands on flames and animals can be seen, and that a run waits until its map is there (62 checks) |
| `npm run lang:check` | All 11 language files are complete; lists what is not translated yet |

## Where the data comes from

| Setting | Effect |
|---|---|
| default (`VITE_DATA_SOURCE=database`) | Reads the database through `/api/*` on the local server |
| `npm run build:online` | The build carries a copy of what is in `database/pyrasense_demo.db` (`server/online.mjs`). A summary of each finished run and comparison stays in the visitor's browser (`src/services/browserRuns.ts`), and the screen says so |
| `VITE_DATA_SOURCE=mock` in `frontend/.env` | Built-in demo data only (`src/data/mock.ts`) |
| `PYRASENSE_DB=<file>` in the shell | Use another SQLite file with the same schema |
| `PYRASENSE_SCENARIO=<id>` in the shell, or `?scenario=<id>` | Pick a scenario when a file holds several |

**Saving.** On first start the server copies `pyrasense_demo.db` to `pyrasense_local.db` and writes only to the copy, so the shipped file never changes. To start fresh, stop the server and delete `pyrasense_local.db`. If the copy is from an older database revision (its `alembic_version` differs), the server renames it to `pyrasense_local.before-<revision>.db` and makes a fresh copy, so saved runs are kept but never mixed into the new schema.

- **A run:** every run that finishes in **Simulate** is saved to `sim_runs`, `sim_frames`, `sim_events`, `sim_metrics` and `sim_operator_actions`.
- **A comparison:** every strategy comparison is saved to `sim_comparisons` and `sim_comparison_runs`.
- **Config ids:** a run of one of the database's own scenarios (`CFG-DEMO-NE`, `CFG-WIND-SHIFT`) is saved under that id. Built-in scenarios, or a moved fire start, are saved as `web-…` configs, with their scheduled disruptions in the `disruptions` column.
- **Live disruptions** you inject during a run are saved as `disrupt` rows in `sim_operator_actions`, with the full disruption in `payload`. An older database without that column or action is refused with a clear error instead of being written half-way.

Static hosting (only `dist/`, no Node server) has no database, so it shows the demo data and says so.

### Local API (server/pyrasenseDb.mjs)

| Route | Returns |
|---|---|
| `GET /api/health` | `{ ok, db_file, scenario, counts }` |
| `GET /api/bootstrap` | Everything the site needs: terrain, hillshade, weather for the replay window, detections, anomalies with evidence and history, cameras, units, zones, assets, datasets, services, herds, simulation configs, and `meta` (scenario, sources, row counts, saved runs) |
| `GET /api/sim-runs` | `{ runs, comparisons }`, newest first |
| `POST /api/sim-runs` | Saves one run. Body: `{ scenario_id, config, policy, seed, frames, events, metrics, operator_actions, fire_arrival_min, … }` → `{ run_id, config_id }` |
| `POST /api/sim-comparisons` | Saves a comparison. Body: `{ scenario_id, config, seeds, variants[{ name, policy, stats, runs }] }` → `{ comparison_id, runs }` |

Saves are one transaction each. The database's own constraints refuse bad rows (for example a run shorter than an hour), and a refused save leaves nothing behind. The save payload is built in one place, `src/sim/persist.ts`, which the website and `db:test` share.

**Every dataset is checked on load** (`src/utils/sanitize.ts`): unknown land, unit and camera names are mapped, gaps are filled, and anything outside the study area is dropped. Repairs are listed on the Data page. The real database needs none.

## Three parts, two designs

| Route | What it is | Lives in |
|---|---|---|
| `#/` (default) | **Launch page**: a flight from space over the study area to the real fire of 7 March 2021, then the whole system in sections that each have their own colour, maps and graphs. It draws from the same data and models as the command centre. | `src/story/` |
| `#/command/<mode>` | **Command centre**: the operational workspace. Lazy-loaded. | `src/command/`, `modes/`, `components/`, `three/` |
| `#/nilgiris`, `#/nilgiris/<animal>` | **Animals of the Nilgiris**: the whole district in 3D with its larger wild animals, all simulated. Lazy-loaded. | `src/nilgiris/` |

**Two style sheets, never both.** The launch page has a design of its own ([DESIGN.md](../DESIGN.md)); the command centre and the
animals page share another ([docs/DESIGN_COMMAND_CENTRE.md](../docs/DESIGN_COMMAND_CENTRE.md)). They use the same class names for
different looks, so `src/dress.ts` puts exactly one sheet into the page: `story/sheet.css` or `command/sheet.css`. Don't import a
`.css` file from a component. Colours for canvases and charts are in `story/theme.ts` and `theme.ts`. Shared by all: the logo
(`components/Brand.tsx`), the settings window (`components/Settings.tsx`) and the languages (`i18n/`).

### The launch page's ground is real

- **The flight** (`src/story/earth/`): one three.js scene from orbit to the hillside. `geo.ts` holds the geography (kilometres, origin under the study area), `flight.ts` the camera path, `fire.ts` the trees, smoke and flames of the last view, `survey.ts` what is laid over the study area (border, wind, simulated cameras and herd, the square being read), `shaders.ts` the ground, air, scan and infrared sweep, `EarthStage.ts` the renderer. Pictures load coarse to fine; it draws only when something changes, and lowers its resolution while moving on slow computers. `index.ts` shares the one Earth between the opening and the closing section.
- **The satellite photo** (`src/viz/photo.ts`): Sentinel-2, 7 March 2021, on the app's 100 m grid. The launch page's maps use it. It is only used when the loaded study area is the one in the picture; otherwise the ground is painted from the data (`src/viz/ground.ts`).
- **The fire of 7 March** (`src/story/evidence.ts`): every number the page gives about it, with its source. `scripts/earth/check_fire.py` repeats the measurements.
- **3D block** (`src/story/topo.ts`): the study area as a cut block from heights every 25 m, drawn ×2.2, with every layer painted once by `StageRenderer` in texture mode and mixed in the shader. Without WebGL the chapters fall back to the flat maps.
- **The points of light** (`src/story/squares.ts`): 65,536 points, sixteen to a hectare, that go from the Earth into the hills, sort themselves by land cover and by risk, and burn with the spread model.
- **Sharp pictures** (`scripts/earth/hd.py`): the study area and the fire, painted from the 10 m photo. `Found.tsx` has the switch to the satellite's own pixels.
- **Logo** (`src/components/Brand.tsx`): one component for every place it appears; files for slides are in `../brand/`.
- **Graphs** (`src/story/charts.tsx`): every graph of the first page, computed from the same data as the maps.
- **Section colours** (`src/story/day.css`, `data-hue` on each section): one hue per section, listed in DESIGN.md. What follows the page's colour has `data-tint`, which `StoryApp.tsx` sets.
- **Late building** (`src/story/lazy.ts`): maps below the fold are built in steps of a few milliseconds while the page stands still, or, if they are about to be seen, one step to a frame. `src/story/gpu.ts` hands big pictures and shaders to the graphics card the same way. How it was measured: [DEBUG_GUIDE.md](../DEBUG_GUIDE.md), section 1b.
- **Without WebGL 2** (`src/components/maps/MapGuard.tsx`) the command centre says that it can't draw the map; panels, charts and the simulation keep working.
- The pictures are in `public/earth/` (15.5 MB, with smaller ones for phones in `m/`). [scripts/earth](../scripts/earth/README.md) rebuilds them and lists the credits.

## Command centre modes (one persistent map)

| Key | Hash | Mode |
|---|---|---|
| 1 | `#/command/control` | Mission control: attention queue, highest-risk zones, camera network |
| 2 | `#/command/wildlife` | Wildlife early warning: anomaly list, evidence, 7-step investigation log, verify / dismiss |
| 3 | `#/command/fire` | Fire intelligence: click a cell to see why it got its risk class |
| 4 | `#/command/resources` | Resource command: plan A vs B, ETAs, assignment reasons, coverage gaps |
| 5 | `#/command/scenario` | Scenario lab: pick ignition, set weather, compare baseline vs optimised spread |
| 6 | `#/command/simulation` | Live simulation: the time-stepped engine (fire, herds, cameras, satellites, operator, units), 2D or 3D, Wind Shift disruptions and replanning, aircraft with water, comparisons over many seeds. Runs are saved to the database. |
| 7 | `#/command/data` | Data and system health: database, data check, provenance of every dataset, services, cameras, and the trained wildlife movement model's test results |

**2D or 3D on every map page.** The **2D map / 3D view** switch in the top bar works on every page except Data. A first visit opens in 3D on computers and in 2D on touch devices; after that the last choice counts.
- **Same controls on both:** Overview, Top, Fire, Animals and Labels, with clock, compass and wind (`src/components/maps/MapTools.tsx`). Fire goes to each burning fire in turn; on pages without a running fire it goes to events an operator should look at and to satellite detections (`spots.ts`). A simulation with aircraft has one button more, **Aircraft**.
- **Film:** when a run starts, the camera flies to the fire by itself and films the run, with a caption, until somebody touches the map (`src/three/film.ts` decides what to show; `film2d.ts` does the same on the 2D map). The run plays slower while there is something to see, and it does not start before its map has loaded, in 3D or in 2D (`src/sim/stage.ts`). The button switches it on and off, and the browser remembers the choice.
- **One camera:** panels, buttons and opening pages name a place in `src/command/goTo.ts`, and both maps follow it.
- **The 2D map's ground** loads about 3 MB of pictures, and 4 MB more when someone comes close enough to see single trees.

The 3D view stands on the real landscape of the Nilgiris, true to scale (`src/three/landscape.ts`):
- **Fire:** flames, smoke, burnt ground and scorched trees follow the simulated arrival times. The view adds no fire of its own. Flames are higher where the front moves fast and where trees burn. **Fire** flies to the fiercest fire, and to the next one when pressed again.
- **Crews, cameras and herds:** vehicles park on free ground beside their line, camera traps hang on trees, and the animals are those of the animals page. Their small movements are there to look at; nothing in the simulation reads them.
- **How animals move** (`src/nilgiris/render/`): there are no recorded animations. `rig.ts` sets the feet on the ground first and bends the legs to them, for 16 ways of walking, flying and creeping. `life.ts` says what an animal does besides: where it looks (now and then at you, or back at a fire), that it lifts its head between two bites and moves on to the next tuft, and moments of its own kind: a deer stamps and leaps, a tiger stretches, an elephant throws dust over its back, a bear, an otter or a mongoose stands up, a cobra raises its front. With reduced motion they stand still.
- **Animals that are afraid** (`src/three/fear.ts`): a herd within 1 km of flames, or driven away by a fire within 2.6 km, runs and goes on running as long as the fire is near. It gallops away from the flames, swerves, turns before water and cliffs and stays near the cell the simulation gives it. Ears are laid back, tails go up, deer leap, heads turn to the fire for a moment, elephants spread their ears and lift their trunk. The film camera moves along in front of them, and the view of the **Animals** button goes along too. The herd's state in labels and results is still the simulation's.
- **How crews work** (`src/three/crew.ts`, `atwork.ts`): what a unit does comes from the simulation (it drives, builds, holds or waits), and the picture shows it at work. Two people of an engine crew hold the hose, and its water comes down on flames within 26 m or on the ground that must not catch fire; its lights flash. The bulldozer pushes earth, lifts its blade, backs up and starts again, on running tracks and with dust and exhaust. The others rake, saw, dig, beat out flames, show the way and use the radio. Whoever arrives gets off and runs to their place. People in villages walk and talk, and point and wave when something burns nearby. There are no recorded animations here either: `src/nilgiris/render/puppet.ts` bends people, `joints.ts` hangs the models on their bones and turns wheels, `gear.ts` builds hose, tracks and earth. With reduced motion everybody keeps still.
- **Aircraft** fly their real way to the reservoir, pour over the flames next to the cell the simulation says (`aim.ts`), wait and refuel by the lake. The models are built in code (`src/nilgiris/render/aircraft.ts`), and falling water, mist, steam and dust are in `spray.ts`. The view shows fewer rounds than the run counts. On the picture they wait their turn, so that nobody flies through anybody.
- **Live simulation** has real day and night. **The other pages** keep daylight so that the data stays readable; the clock still says night.
- **Layers and timeline** work as on the 2D map: base layers are tinted into the ground, zones, routes, tracks, satellite footprints and plan coverage are drawn on it, and Scenario lab shows the predicted spread at the playback minute.
- **Clicks** choose a cell as on the 2D map: why this risk class, where a fire starts, *Start a fire* during a run.
- **Animal figures** on the map pages mark where cameras detected a group. Their number is not a head count.
- **Elsewhere:** for demo data, test grids or another region, or if the landscape's files are missing, the plain 3D model opens instead (`src/three/scene3d.ts`; `open.ts` chooses).

### The landscape

`public/nilgiris/` (413 files, 71 MB) holds heights, satellite colours, vegetation, water, plants, animals, vehicles, skies and flames, and the landscape from above for the 2D maps (`aerial/`). The 3D view downloads about 24 MB of it for the first picture, the rest as it is needed. It was made once, outside this repository; there is no build step for it. Sources and licences: [THIRD_PARTY_NOTICES.md](../THIRD_PARTY_NOTICES.md).

- **Real:** heights (Copernicus DEM, 30 m), ground colours (Sentinel-2), land cover (WorldCover), rivers, lakes, borders and names (OpenStreetMap).
- **Worked out, not mapped:** forest types and the place of each tree.
- **Simulated:** all animals. No animal is a sighting and the numbers are not a census. Names follow the Tamil Nadu Forest Department; the source of each is in `src/nilgiris/species.ts`.
- **Quality:** low, medium or high, first guessed from the graphics card and changed on the animals page (Display settings). The sharpness adapts by itself when frames take too long.
- **Measured** on the development laptop (GeForce RTX 4070, 1440 × 900 at 1.5 pixels per point, high quality): 8–10 ms of graphics time and 2–8 ms of processor time per frame. Not measured: integrated graphics and phones.
- **In the console** of the dev server, `__pyra3d` is the command centre's view and `nilgiris` the animals page's.

The built-in scenarios were written for the demo map. On the real terrain and weather, fires usually stay smaller, because humid nights and light wind slow them down. The night fire, for example, dies out at about 2 ha, so a run can differ from its description. The scenario panel says this. **Compare strategies** shows the range over many seeds.

**Pictures of these pages on the launch page:** `public/command/`, taken by `node ../scripts/preview/shoot.mjs`. Take them again when a page changes.

## Wind Shift: disruptions mid-run and adaptive replanning

A port of the backend team's Python design ([docs/WIND_SHIFT.md](../docs/WIND_SHIFT.md)) into the browser engine (since `ENGINE_VERSION` 1.2, which includes the Python engine's wind-model fixes from §4a of that document).

- **Scenario.** *Wind Shift: reversal, unit failure, second fire* comes from the database (`CFG-WIND-SHIFT`). At T+4:00 the wind reverses and rises to 8 m/s, Engine 1 fails, and a second fire starts south-west of the settlement. A built-in copy is used when the database has none.
- **Disrupt now.** During a run you can reverse or turn the wind, raise gusts, fail any working unit, or start a fire by clicking the 2D map. A disruption applies at the start of the next step. Nothing restarts: burned ground and built line stay, and a failed unit keeps the line it already built and is never sent again.
- **Replanning** (Setup › *When things change*). *Original plan*: units already working stay put; only idle units go to a new fire. *Adaptive*: after a wind change, a lost unit, a newly reported fire, or wind drift of 45° or 30 % since the last plan, the planner groups the reported fires into fronts, forecasts 3 hours ahead and moves units between fronts when that saves at least 1 ha (50 ha counted per newly threatened place). It only plans around fires the system has detected.
- **What you see.** *Fronts, disruptions and replans* lists each front with its units, each disruption (wind before and after, failed units, new fires) and each replan (who moved where, and the forecast before and after). Failed units stay on the 2D and 3D maps, marked failed. The fire chart marks the disruption.
- **Compare › Replanning** (original plan against adaptive) runs the same scenario over many seeds with only the replanning changed, and counts seed by seed how often adaptive burned less after the disruption. On the Wind Shift scenario with seeds 1–10, this engine (1.2 and later) gives a median of 83 ha burned after the disruption with the original plan and 43 ha with adaptive, lower on all 10 seeds. (Engine 1.1 gave 82 and 42.5 ha: its re-timing at the shift counted a little fire as already burning when the shift hit.) These are results of this browser engine under its assumptions. The backend team's Python engine reports its own numbers in WIND_SHIFT.md; the two engines are not identical, so the numbers differ.

## Aircraft: water from the air

New in `ENGINE_VERSION` 1.3. Two helicopters with a water bucket, and a plane that scoops from a reservoir, can help the crews.
[docs/AIRCRAFT.md](../docs/AIRCRAFT.md) has the rules, the sources of every value, the results and the limits. In short:

- **Setup › Help from the air:** none, 2 helicopters, or a water plane as well. Two helicopters are chosen at first, in every scenario. Without aircraft every result is the same as in engine 1.2.
- **Scenario** *Dry wind: a fast fire far from the crews* shows best what they can do.
- **Real:** loads, speeds, reservoirs and distances. **A guess:** how much water a fire needs. Not calibrated, like everything else here.
- **They come** once a fire is verified, fly by day only, stay down in strong wind and stop for fuel.
- **What you see:** a panel with what each one is doing, its loads and the hectares put out; the aircraft, their way and the wet ground on
  both maps; an area of its own in the fire chart.
- **Compare › Aircraft** (the other two comparisons leave them on the ground) runs the same fires with crews only, with helicopters, and with the plane as well. In Dry wind (40 seeds) the middle
  value is 84, 58 and 48 ha. What decides is how early the fire is found: verified after more than two hours, helicopters save 2 ha at most.
- **Only in the Nilgiris,** because the reservoirs are real places there. The Python engine has no aircraft.

## Languages

**Settings** (gear at the top right of the command centre, language button in the first page's bar) offers English and the
11 Indian languages with more than 30 million first-language speakers in the 2011 census: Hindi, Bengali, Marathi, Telugu,
Tamil, Gujarati, Urdu, Kannada, Odia, Malayalam and Punjabi. The page changes at once, keeps what the operator is doing, and
the choice is remembered in the browser. `?lang=ta` in the address opens the site in that language.

- **How it works.** Components are written in plain English and need no special code. `src/i18n/index.ts` swaps each text for its
  translation as it reaches the page. Numbers with units, dates, directions, crews, places and animals are lifted out first, so
  `W-01, seen 16 min ago` is looked up as `{0}, seen {1} ago`. In English the translator is switched off.
- **Correct a translation:** open `src/i18n/lang/<code>.json`, find the English text in lower case, change the text on the right and
  keep every `{0}`, `{1}`. Each language is its own small file (about 45 KB zipped), loaded only when somebody picks it.
- **After changing or adding an English text,** run `npm run lang:check`. It checks that all 11 files are complete and lists the
  texts that still have English in them. A text without a translation simply shows in English. The list also holds pieces of
  sentences that the page joins into a whole one, so check the page itself before translating a fragment.
- **English on purpose:** names of data sources, files and licences, the model's test statistics on the Data page, the technical
  details of the workflow and the architecture list, and the record cards.
- **The translations were written by AI and have not been checked by native speakers.** The Settings window says so. Have a
  speaker read a language before relying on it.
- The letters come from the fonts of the device (Nirmala UI on Windows, Kohinoor/Sangam on Apple, Noto on Android).
  `src/i18n/lang.css` evens out their size, gives long words room, and sets Urdu from right to left.

## Where things live

```
server/pyrasenseDb.mjs  local API: reads the SQLite database, saves runs (Vite plugin, plain JS)
src/
  dress.ts             one style sheet at a time: the launch page's or the command centre's
  config.ts            app name, study-area grid and time window (set from the database on load)
  types/index.ts       shared data types
  data/mock.ts         seeded demo data (fallback and tests)
  services/source.ts   loads the database once at start-up, or falls back to demo data
  services/api.ts      data check, peak risk, saving runs
  state/store.tsx      the command centre's state (mode, time, selections)
  sim/                 simulation engine 1.3, comparison, persist.ts (save payloads), tests
    replan.ts, fronts.ts  Wind Shift: fronts, forecasts and the adaptive replanner
    air.ts             aircraft: calling, flying, choosing the cell, dropping
    setup.ts           what the setup starts with, and the run it stands for
    stage.ts           a run waits until the map that shows it is there
  data/ml/             the wildlife model's results, extracted from ai_engine/ reports (Data page)
  story/               launch page: sections, the flight (earth/), 3D maps, graphs, its style sheet and colours
  viz/                 the launch page's satellite photo and painted ground (the 2D map's fallback ground too)
  command/             the workspace; goTo.ts is the one camera for 2D and 3D, freeArea.ts what the panels leave free
  modes/               one panel per command-centre mode
  three/               3D views of the command centre: landscape.ts (realistic), scene3d.ts (plain model), open.ts chooses;
                       flights.ts (how aircraft fly on the picture, for 2D and 3D), aim.ts (their water lands on the flames),
                       glide.ts (the clock of the picture), film.ts (the film camera of a run)
  nilgiris/            the animals page: species, wildlife simulation, view; flames.ts (where flames stand on the picture)
    render/            the landscape itself: terrain, plants, grass, animals, sky, fire, aircraft and water (used by both 3D views)
  components/          ui kit, shell, map, map chrome, bottom dock; Brand and Settings are shared with the launch page
    maps/              2D map: aerial.ts (ground), MapTools.tsx (buttons), spots.ts (where they go), look.ts (camera),
                       fireLayer.ts (flames), airLayer.ts (aircraft), film2d.ts (the film camera on this map)
  i18n/                languages: the translator, lang/<code>.json, lang.css
  utils/               risk scoring, allocation, spread model, data check, geo helpers
```

## Honesty rules built into the UI

- Every dataset carries a provenance tag (`observed` / `modelled` / `historical` / `simulated`), and the UI shows it. With the database, terrain and land cover are `observed`, weather is `modelled` (ERA5) and everything else is `simulated`.
- Soil moisture is one area-wide ERA5 value, not a per-cell measurement, and the map legend says so.
- Risk class (fill colour) is shown separately from confidence (hatching / chip).
- A wildlife anomaly is never shown as a fire. It becomes "potential fire" only with corroborating evidence, and only an operator can verify an incident.
- Camera monitoring requests are simulated. No hardware is contacted.
- Resource shortages and uncovered zones are always shown.
- Wildlife anomaly scores in the simulation and the demo database are seeded values. The trained movement model is shown with its own test results on the Data page, including its main negative result (no reliable link to real fires), and is labelled as not connected to the simulation.

## Design credits

Interaction ideas were studied on [Bencho](https://bencho.dev) and [BoardUI](https://www.boardui.com) (dashboard density). Everything here was written from scratch; no component code from those libraries is included.

Several controls take their visual pattern from community components on [Uiverse](https://uiverse.io): the bevelled segmented control, the physical toggle switch, the flat option group, the radio rail and the radar loader. They were rewritten for this design system. No Uiverse code was copied.

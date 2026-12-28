# Aircraft: water from the air (browser engine 1.3)

**What this is.** Help from the air for a simulated fire: two helicopters with a water bucket, and a plane that
scoops water from a reservoir. They come when a fire is verified, fly between a real reservoir and the fire, and
put out pieces of its edge while the crews build their line. A run can be compared with and without them.

**Read every number here as "in this simulation".** The places, distances, loads and speeds follow the real map and
real aircraft. How much water a fire needs is a guess, like the rest of the fire model. Nothing is calibrated.

---

## 1. See it in two minutes

1. Start the website (`npm run dev` in `frontend/`), open the command centre and choose **Simulate**.
2. Press **Run simulation**. Nothing has to be switched on: two helicopters stand by in every scenario.
3. Watch. The camera flies to the fire by itself and films the run: the fire, its edge, the crews, animals that flee, and each
   helicopter as it brings water. In the scenario that opens first the first water falls after about half a minute.
4. Touch the map, and the camera is yours. **Film** in the bar over the map gives it back; **Aircraft** flies to the next
   helicopter. This works in 2D and in 3D.
5. For more action open the setup, pick **Dry wind: a fast fire far from the crews** and choose **+ Water plane** under *Help from
   the air*. That fire is verified 70 minutes after it starts, and the first water falls about 30 minutes later.
6. Further down in the same panel, under **Compare strategies**, choose **Aircraft** and press **Compare**: the same fire
   with crews only, with two helicopters, and with a water plane as well.

*Setup › Help from the air* also switches them off. Your choice stays when you change the scenario, except that Dry wind brings its
own two helicopters. In the **Detection** and **Replanning** comparisons the aircraft stay on the ground: there they would hide part
of the difference that is asked for.

---

## 2. What is real and what is a guess

**Read** means that we opened the source and found the number there. **Search only** means that we saw it in a search
result but could not open the page. Sources are listed in section 11.

| Value | In the simulation | Where it comes from |
|---|---|---|
| Helicopter, load | 3,500 L | Like the bucket the Indian Air Force used at Coonoor in March 2024: at most 3,500 L [1, read] |
| Helicopter, type | an Mi-17 V5 with a Bambi bucket | Two of them worked in the Nilgiris in April 2026 [2, read] |
| Helicopter, speed | 220 km/h to the area, 130 with a full bucket, 160 with an empty one | Cruise of 230 km/h [8, search only]. The two bucket speeds are our guess; drop tests were flown at 19 to 89 knots [9, search only] |
| Helicopter, base | Ooty, 27 km from the study area | **Assumption.** The real ones came from Sulur, 94 km away. A helipad exists at Ooty [10, search only]; nobody keeps firefighting helicopters there as far as we know |
| Helicopter, water | Glenmorgan reservoir, 14.3 km away | Real place; distance and size measured on the project's own map. In 2024 and 2026 the real ones used Ralliah, Emerald, Moyar and Parsons Valley [1, 2, read] |
| Plane, load | 6,100 L | Canadair CL-415: 6,137 L [3, read] |
| Plane, speed | 290 km/h, 270 with water | Cruise 290 [4, read] to 333 km/h [3, read] |
| Plane, base and water | Pykara reservoir, 16.1 km away, 2,067 m above the sea | Real place. It has a straight 2,340 m of open water; the plane needs 1,340 m to come down, fill and climb away [3, read]. Such planes scoop up to about 2,400 m [5, search only] |
| A plane in India | one | **What-if.** As far as we know India has none. We found no official statement about it |
| Daylight only | 06:00 to 18:30 IST | Rule for firefighting aircraft in the USA: from 30 minutes before sunrise to 30 minutes after sunset [6, read]. The hours are those the engine already used for cameras |
| Wind limit | 13 m/s for helicopters, 15 m/s for the plane | US rule for medium and heavy helicopters near the ground: 40 knots, or gusts 15 knots apart [6, read]. Our limits are lower because the engine has no gusts. In April 2026 strong wind disrupted the flights in the Nilgiris [2, read] |
| Water to put out one cell of the edge | grass and fields 2,500 L, shrubs 4,500 L, trees 6,500 L, buildings 8,000 L, bare ground 800 L; 4 % more per m/s of wind | **Guess**, checked against one source: 0.41 L/m² in grass to more than 2.46 L/m² in heavy brush [7, read]. On a strip 20 m deep along 100 m of edge that is 800 to 4,900 L, so our values are on the careful side |
| Water lost on the way down | 4.5 % per m/s of wind, at most half | **Guess** |
| Filling, dropping, getting ready | 2.5 min; 2 min (plane 1.5); 15 min | **Guess.** The plane's scoop itself takes 12 seconds [3, read]; the rest is the approach and the turn |
| Fuel | helicopter 150 minutes, plane 200, then an hour on the ground | **Guess** |

All of them are in one place: `PARAMS.air` in `frontend/src/sim/params.ts`.

**What this adds up to.** A helicopter needs 16 to 17 minutes for a round to the middle of the study area, the plane 11.
Two helicopters therefore bring about 25,000 L an hour. The operation reported from the Nilgiris speaks of 16,000 L in a
whole day [11, search only]. **The simulated aircraft are much busier than the real ones were**, because they stand by
27 km away, never wait for clearance, smoke or a queue at the lake, and never break down.

---

## 3. The rules

| When | What the aircraft do |
|---|---|
| A fire is verified (or an alert is raised, if the policy sends units on alerts) | All free aircraft are called. They need 15 minutes to get ready, then fly over their reservoir to the fire |
| Over the fire | They attack the piece of the edge that will cross into new ground first. A protected place close by, dry ground ahead and a spot that is already wet count too |
| The load falls | It covers up to three cells of the edge next to each other. The water adds up per cell. When a cell has had enough, its front is out: the fire no longer spreads from there |
| The edge has moved on | They fly on to the next one with their load, and it takes them the time it takes |
| Nothing is left to attack | They circle for 30 minutes, then fly home. A new fire turns them round if their fuel lasts |
| Fuel runs low | They land at the reservoir for an hour |
| It gets dark, or the wind is above the limit | They wait at the reservoir, or do not take off. They start again at first light or when the wind drops |
| A fire that nobody has reported | They do not know about it and leave it alone |
| No response is chosen | No aircraft either |

Burned ground stays burned. Water only stops what has not happened yet.

---

## 4. How it works

One step of the simulation is ten minutes. Aircraft do not wait for the step: each of them has a next moment (take-off,
over the fire, back in the air), and the fire is calculated up to exactly that minute before the water falls.

- **Water on the fire** (`Fire.putOut` in `fire.ts`). A cell that is out stops counting as a source. Every crossing that has
  started from it and is not finished never arrives. Every other crossing keeps the time it had, to the minute, also when
  the weather changed on its way or a line was built in front of it.
- **The crews** (`containmentStep` in `response.ts`). Ground that is out has no open edge, so the crews have less to close.
- **The planners** (first dispatch and adaptive replanning) see what is out already. They do not count on drops that are
  still to come.
- **Same seed, same run.** Aircraft use no random numbers. The same scenario, seed and settings always give the same flights.
- **Without aircraft nothing changed.** 80 runs were compared step by step with engine 1.2: all 4,560 steps are identical.
  `air:test` checks the end of every scenario against engine 1.2 each time.

---

## 5. Measured results

40 runs of every scenario (seeds 1 to 40) in three setups. Every seed gives all three setups the same fire, weather, cameras and
units. Middle value of the burned area; "less / same / more" counts the runs against crews only.

| Scenario | Crews only | + 2 helicopters | less / same / more | on average | + water plane | less / same / more | on average |
|---|---|---|---|---|---|---|---|
| **Dry wind** | **84 ha** | **58 ha** | 30 / 10 / 0 | −12.4 ha | **48 ha** | 40 / 0 / 0 | −17.9 ha |
| Wind Shift | 49 ha | 49 ha | 31 / 6 / 3 | −1.7 ha | 43 ha | 35 / 5 / 0 | −6.0 ha |
| Two fires | 73 ha | 73 ha | 14 / 26 / 0 | −0.9 ha | 73 ha | 18 / 22 / 0 | −2.9 ha |
| Camera gap | 60 ha | 60 ha | 16 / 24 / 0 | −0.4 ha | 60 ha | 16 / 24 / 0 | −0.4 ha |
| Ridge | 19 ha | 19 ha | 0 / 40 / 0 | 0 | 19 ha | 2 / 38 / 0 | −0.1 ha |
| Night | 2 ha | 2 ha | 0 / 40 / 0 | 0 | 2 ha | 0 / 40 / 0 | 0 |
| No fire | 0 ha | 0 ha | 0 / 40 / 0 | 0 | 0 ha | 0 / 40 / 0 | 0 |

Repeat it from `frontend/` (about 10 seconds):

```powershell
npm run air:test
node .airtest/airtest.js compare 40
```

**What this shows, in this simulation:**

- **How early the fire is found decides.** In Dry wind the fire is verified within 70 minutes in 23 of the 40 runs. In the middle
  one of these the helicopters save 26 ha, and 36 ha with the plane. In the other 17 runs it is verified after 140 to 260 minutes:
  the helicopters then save 2 ha at most, and 7 ha with the plane.
- **That is also why they change little in the other scenarios.** No fire there is verified within 70 minutes.
- **Dry wind was built to show a case in which aircraft matter:** a fast grass fire far from the crews, in weather set by hand. It is
  not a typical day.
- **Most of the helicopters' saving comes after the crews have closed the fire.** In the run the scenario starts with (seed 1) it has
  50 ha at that moment with crews only, 48 ha with helicopters and 40 ha with the plane as well. Afterwards it creeps over the finished
  line in a few places: with crews only 34 ha more burn behind it, with helicopters 10 ha, because they keep putting those places out.
- **The seed mostly changes when the fire is found.** Runs in which that happens at the same minute nearly always end the same, so
  40 runs are not 40 different fires.
- **Aircraft alone can stop a small fire.** Called early to a fire in weak wind and with no crew at all, two helicopters and
  the plane put it out 170 minutes after it started: 16 ha instead of 136 (one test case, not an average).
- **They can also cost a hectare.** In 3 of 40 Wind Shift runs, 1 ha more burned with helicopters. Water changes the moment
  at which the crews close a fire, and with it the cells that get closed.
- **"Contained" can come later although less burned.** In Wind Shift the middle value goes from 485 to 490 and 500 minutes. The clock
  stops when the last piece of edge is closed. Sometimes the fire creeps over a finished line into one last hectare, and water
  makes that happen later: in one run at minute 690 instead of 450.

---

## 6. On the screen

| Place | What it shows |
|---|---|
| Setup › Help from the air | None, 2 helicopters (chosen at first), + Water plane, with the reservoir and the distance |
| Live › Aircraft | What each one is doing and until when, its loads, the water dropped, the hectares put out, and why it waits |
| Results | First water, water drops, litres, hectares put out |
| Chart | "Put out from the air" as an area of its own; the first water is marked |
| Compare › Aircraft | Three setups over many seeds, and a sentence that counts them seed by seed |
| 2D map | Aircraft, their way to the reservoir, where the last loads fell, wet ground in dark blue |
| 3D view | The same with 3D models, falling water, steam and wet ground. When they refuel, the helicopters stand on open ground by the lake |
| Film (bar over the map) | The camera that follows the run by itself, with a caption that says what is on the picture |

**The picture shows fewer rounds than the run counts.** While a run plays, a round of 16 minutes would be over in less than a
second. So on the maps the aircraft fly their real way at a speed the eye can follow. The numbers beside the map are the ones that
count. The legend says this too.

**The water lands on the flames** (`three/aim.ts`). The simulation names a cell of 100 m; in it the flames are a thin line. So on its
last stretch an aircraft looks for the flames that the picture shows near that cell, up to 190 m away and only if there is little to
hit there up to 900 m. It comes in along the burning edge and lets go early enough: the water flies on with it, drifts with the wind
and needs a few seconds to the ground, and the front moves on meanwhile. When nothing burns there any more, it keeps its water.

- Where the water lands, the flames go down, the ground is dark and wet, and it steams. After about 16 seconds flames come back where
  the simulation still has a fire. For good a cell is out only when the simulation says so (dark blue).
- Shortly before the drop the flames at that place are drawn higher, so that one sees what is attacked.
- While water falls the clock of the picture nearly stands still, and the picture keeps the fire it has until the water is down.

On the picture each one also waits its turn. Where two would come too close to each other all the same, one flies higher. Each fills up
on a stretch of open water of its own. The one you ask for with the **Aircraft** button cuts its way short when it is far out. None of
this changes the run.

**The film camera** (`three/film.ts`) works in every run, with or without aircraft. It goes to the place where the fire will start,
circles it, moves low along its edge, shows crews at their fire line, animals from close by, and aircraft from behind and from the
side. With the water it goes down to the flames and stays until one sees what it has done. It also sets the pace: the run plays quickly while nothing happens and slowly when there is something to
see, so that a run takes half a minute to a minute and a half. Whoever takes the camera keeps a calm pace for the rest of that run. What it shows is the run; these things are done for the picture:

- When aircraft are called, the picture waits for the first of them, so that no ground is wet before water has fallen on it. The clock
  over the map can therefore be up to 45 minutes behind the number in the status strip for a few seconds.
- Smoke between the camera and an aircraft is drawn thinner.
- A herd stands on the most open ground of its cell. While the camera is with it, the animals keep closer together and walk or run at the
  speed of real ones; herds near the fire run in
  fear the whole time, also when the simulation has them at rest again. Afterwards they catch up with the simulation.
- Vehicles drive to a new place at the speed of the picture, and one that is watched from close by finishes where it is first.
- It looks for a side from which a crew or a herd can be seen between the trees, and leaves out those that cannot be seen. Branches in
  front of animals, crews and the place where water lands give way, and at night the camera gets more light for animals.

It stops when somebody touches the map, uses the keyboard on it or presses a button that goes somewhere, and the picture stays exactly
where it is. With reduced motion there is no film: the map goes to the fire once. Whoever switches **Film** off keeps it off for later
runs in that browser.

Aircraft exist only in the Nilgiris study area, because their reservoirs are real places there. With another area the
control says so.

---

## 7. What is saved

A saved run (`sim_runs`) keeps its aircraft in `policy.air`, for example `{"helicopters": 2, "water_planes": 1}`. No table was
changed.

- `sim_metrics`: `air_first_drop_min` (min), `air_drops` (count), `air_water_l` (L), `air_put_out_ha` (ha). They are empty in runs
  without aircraft.
- `sim_events`: `air_called`, `air_first`, `air_drop`, `air_held`, `air_home`.
- `sim_comparisons`: the three setups as one comparison.

The position of each aircraft at every step is **not** saved. The seed and the settings are, and they give the same flights again.

---

## 8. Tests

| Command | What it checks |
|---|---|
| `npm run air:test` (39 checks) | Water on the fire against a slow calculation of its own; no jumps, no speeding, a whole trip between two loads, enough fuel, no drops in the dark or in strong wind; only reported fires; every litre counted once; without aircraft the same results as engine 1.2; every run has aircraft unless they are switched off; without aiming the picture pours only where the simulation does, also with two fires far apart, and nobody flies through anybody |
| `npm run db:test` (3 of its 54 checks) | Results, settings, events and the comparison are saved with the right units |
| `npm run fire3d:test` (17 of its 65 checks) | The two lakes are where the engine says, everybody fills up over open water, the plane has room to scoop, and the helicopters land on dry, open, gentle ground. The others play whole runs with the film camera at 30 pictures a second over the real land: it is at the fire before it starts, stays above the trees, never jerks, shows crews that can really be seen and aircraft while their water falls, and stays where it is when somebody takes it. Every load is followed to the ground: at most one in ten may land beside the flames, and the camera has to see it land |

To see whether the tests notice mistakes, the code was broken on purpose in ten ways, one at a time: eight in the engine, two in the
picture. `air:test` failed all ten times.

---

## 9. Limits: say these if asked

- **Not calibrated.** No measured drop, and no fire that was fought from the air, was used to set any value.
- **A closed fire usually stays "closed" in this engine**, as it did in engine 1.2. When it creeps over the crews' line afterwards, the
  crews hold their place and only the aircraft go there. Real crews would go back, so the benefit of aircraft is probably shown too
  large here.
- **Too busy.** See the end of section 2. Real crews also need time to rest and to agree with the people on the ground.
- **Out means out.** A cell that has been put out never flares up again here. Real ground does, until crews have gone over it.
  Officials in the Nilgiris said that ground crews are still needed [2, read].
- **Thin air is left out.** At 2,000 m and 33 °C a real helicopter lifts less than at sea level.
- **So are** smoke that hides the fire, gusts and downdrafts in valleys, power lines, waves on the lake, traffic, cost and breakdowns.
- **The planners do not count on water that is still to come**, so crews and aircraft sometimes work on the same piece.
- **Only the browser engine has aircraft.** The Python engine of the backend is still at 1.2 and ignores `policy.air`.
- **One landscape and one set of values.** 40 runs show how the simulation behaves, not how a real fire would.

---

## 10. Files

| File (`frontend/src/`) | What is in it |
|---|---|
| `sim/air.ts` | Calling, flying, waiting, choosing the cell, dropping |
| `sim/fire.ts` | `putOut`, and how long a wet cell burns on the maps (`stay`) |
| `sim/params.ts` | `PARAMS.air`, the choices of the setup, the Dry wind scenario |
| `sim/airtest.ts` | The tests, `trace` and `compare` |
| `sim/setup.ts` | What the setup starts with, and the run it stands for |
| `three/flights.ts` | How aircraft fly on the picture, for both maps |
| `three/aim.ts`, `nilgiris/flames.ts`, `nilgiris/doused.ts` | Where they let go so that the water lands on flames, where flames stand on the picture, and where water has just beaten them down |
| `three/glide.ts` | The clock of the picture |
| `three/film.ts` | The film camera: what comes next, from where, for how long, and how fast the run plays |
| `components/maps/film2d.ts` | The same film on the 2D map |
| `components/maps/airLayer.ts` | Aircraft, ways and drops on the 2D map |
| `nilgiris/render/aircraft.ts`, `spray.ts` | The 3D models (built in code, no downloaded files), falling water, steam |
| `three/landscape.ts` | Puts them into the 3D view; the wet ground is in `nilgiris/render/burn.ts` and `terrain.ts`, the camera itself in `orbit.ts` |
| `modes/Simulation.tsx` | Setup, live panel, chart, comparison |

---

## 11. Sources

1. DT Next, 17 March 2024, forest fire at Coonoor: https://www.dtnext.in/amp/story/news/tamilnadu/forest-fire-continues-to-rage-in-coonoor-774554
2. DT Next, 26 April 2026, Nilgiris forest fire: https://www.dtnext.in/news/tamilnadu/nilgiris-forest-fire-strong-wind-hampers-firefighting-operations
3. Wikipedia, Canadair CL-415: https://en.wikipedia.org/wiki/Canadair_CL-415
4. Feux de forêt, Canadair CL-415: https://feuxdeforet.fr/en/moyens-de-lutte/avions/canadair-cl-415/
5. YubaNet, scooping up to 8,000 ft: https://yubanet.com/?p=44499 (search only)
6. NWCG, Interagency Helicopter Operations Guide, PMS 510: https://www.nifc.gov/sites/default/files/blm/aviation/BLMhelicopters/pms510.pdf
7. Hansen 2012, International Journal of Wildland Fire, table 2 (after George and Johnson 1990), https://doi.org/10.1071/WF11022. See
   also Penney et al. 2019, Fire 2(1), 3, on the water a crew needs
8. Russian Helicopters, Mi-8/17: https://rhc.ru/en/catalog/mi-8-17/ (search only)
9. USDA Forest Service, bucket drop tests: https://fs.usda.gov/rm/fire/pubs/pdfpubs/pdf00572802/pdf00572802.pdf (search only)
10. Parliament of India, helipad at Theettukal, Ooty: https://eparlib.nic.in/bitstream/123456789/747160/1/2520.pdf (search only)
11. Republic, Air Force bucket operations in the Nilgiris: https://www.republicworld.com/india/indian-air-force-helicopters-conduct-bambi-bucket-operations-to-control-forest-fire-in-nilgiris-video (search only)

Distances, areas and open stretches of the reservoirs were measured on the project's own map (OpenStreetMap shorelines,
Copernicus heights).

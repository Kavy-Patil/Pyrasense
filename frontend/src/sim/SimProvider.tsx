// React state for the Live simulation screen: one engine run, playback over
// its frames, operator actions, and the strategy comparison.
import { useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { useStore } from '../state/store';
import { canSave, savedWhere, saveSimComparison, saveSimRun } from '../services/api';
import { sourceInfo } from '../services/source';
import { Engine } from './engine';
import { comparisonPayload, configIdFor, runPayload, withDbScenarios } from './persist';
import { AIR_CHOICES, AIR_VARIANTS, COMPARISON_VARIANTS, REPLAN_VARIANTS, SCENARIOS } from './params';
import { changed, configOf, firstSettings, type SimSettings } from './setup';
import { Stage } from './stage';
import { runComparison, type ComparisonResult } from './compare';
import type { DisruptionSpec, Frame, SimConfig, SimEvent } from './types';
import { lookAt } from '../command/goTo';
import type { OperatorAction, SimInputs } from './world';
import { SimContext } from './simContext';

export type { SimSettings } from './setup';

/** What Compare runs: the four detection and response setups, Original vs Adaptive replanning, or crews with and without aircraft. */
export type CompareMode = 'strategies' | 'replan' | 'air';
const compareModeOf = (sc: SimConfig): CompareMode => (sc.disruptions?.length ? 'replan' : sc.policy.air ? 'air' : 'strategies');

/** Whether the current run has been saved to the database. */
export interface SaveStatus {
  state: 'off' | 'waiting' | 'saving' | 'saved' | 'failed';
  id: string | null;
  error: string | null;
}

export type Speed = 1 | 2 | 4;
const TICK_MS: Record<Speed, number> = { 1: 420, 2: 210, 4: 90 };
/** Milliseconds per step at normal speed for the rest of a run in which somebody has taken the camera from the film: they are looking at something. */
const HELD = 900;

/** Whether a run starts with the film camera: yes, until somebody switches it off with its button. */
const FILM = 'pyrasense.film';
const filmWanted = () => { try { return localStorage.getItem(FILM) !== 'off'; } catch { return true; } };

interface SimCtx {
  inputs: SimInputs;
  scenarios: SimConfig[];
  scenario: SimConfig;
  config: SimConfig;
  settings: SimSettings;
  setSettings: (p: Partial<SimSettings>) => void;
  engine: Engine | null;
  /** Bumps whenever the engine changes, so memoised views refresh. */
  version: number;
  stale: boolean;
  start: () => void;
  reset: () => void;
  runToEnd: () => void;
  tick: number;
  setTick: (t: number) => void;
  maxTick: number;
  frame: Frame | null;
  /** True when the view shows the newest simulated step (actions only apply there). */
  atHead: boolean;
  events: SimEvent[];
  playing: boolean;
  setPlaying: (p: boolean) => void;
  speed: Speed;
  setSpeed: (s: Speed) => void;
  /** The film camera follows the run by itself. keep: remember the choice for later runs (its button), or not (somebody took hold of the map). */
  film: boolean;
  setFilm: (on: boolean, keep?: boolean) => void;
  /** What the film shows at the moment, in words. */
  caption: string;
  setCaption: (text: string) => void;
  /** Milliseconds one step should take at normal speed, as the film asks for it; null: the usual pace. */
  tempo: { current: number | null };
  /** Whether the map that shows the run is still loading, in 3D or in 2D. The run waits for it (stage.ts). */
  stage: Stage;
  act: (a: OperatorAction) => void;
  /** Injects a disruption into the running simulation; it applies at the start of the next step. */
  disrupt: (spec: DisruptionSpec) => void;
  /** Disruptions sent but not yet applied (they wait for the next step). */
  pendingDisruptions: number;
  /** Picking a cell on the map for a new fire during a run. */
  pickingFire: boolean;
  setPickingFire: (p: boolean) => void;
  pickingIgnition: boolean;
  setPickingIgnition: (p: boolean) => void;
  showTruth: boolean;
  setShowTruth: (v: boolean) => void;
  /** Saving of the current run, and of the last comparison, to the database. */
  saved: SaveStatus;
  compareSaved: SaveStatus;
  compare: {
    running: boolean;
    done: number;
    total: number;
    seeds: number;
    setSeeds: (n: number) => void;
    mode: CompareMode;
    setMode: (m: CompareMode) => void;
    result: ComparisonResult | null;
    run: () => void;
    cancel: () => void;
  };
}

export function useSim(): SimCtx {
  const s = useContext(SimContext) as SimCtx | null;
  if (!s) throw new Error('useSim outside SimProvider');
  return s;
}

const allScenarios = () => withDbScenarios(sourceInfo().simConfigs);

const OFF: SaveStatus = { state: 'off', id: null, error: null };

export function SimProvider({ children }: { children: ReactNode }) {
  const { data, toast } = useStore();
  const herds = sourceInfo().herds;
  const inputs = useMemo<SimInputs>(() => ({
    terrain: data.terrain, weather: data.weather, units: data.units,
    devices: data.devices.filter((d) => d.kind === 'camera_trap' || d.kind === 'thermal_camera'),
    assets: data.assets,
    herds: herds ?? undefined,
  }), [data, herds]);
  const scenarios = useMemo(allScenarios, []);

  const [settings, setSettingsState] = useState<SimSettings>(() => firstSettings(SCENARIOS[0]));
  const scenario = scenarios.find((s) => s.id === settings.scenarioId) ?? scenarios[0];

  const config = useMemo<SimConfig>(() => configOf(scenario, settings), [scenario, settings]);

  const engineRef = useRef<Engine | null>(null);
  const [version, setVersion] = useState(0);
  const bump = useCallback(() => setVersion((v) => v + 1), []);
  const [stale, setStale] = useState(false);
  const [tick, setTickRaw] = useState(0);
  const tickRef = useRef(0);
  const setTickState = useCallback((t: number) => { tickRef.current = t; setTickRaw(t); }, []);
  const seenAlerts = useRef(new Set<string>());
  const [playing, setPlaying] = useState(false);
  const [speed, setSpeed] = useState<Speed>(1);
  const [film, setFilmState] = useState(false);
  const [caption, setCaption] = useState('');
  const tempo = useRef<number | null>(null), filmed = useRef(false), held = useRef(false);
  const [stage] = useState(() => new Stage());
  const setFilm = useCallback((on: boolean, keep = false) => {
    setFilmState(on);
    filmed.current = on; held.current = !on;
    if (keep) try { localStorage.setItem(FILM, on ? 'on' : 'off'); } catch { /* private window */ }
  }, []);
  const [pickingIgnition, setPickingIgnition] = useState(false);
  const [pickingFire, setPickingFire] = useState(false);
  const [showTruth, setShowTruth] = useState(true);
  const maxTick = Math.round(config.duration_min / 10);

  const setSettings = useCallback((p: Partial<SimSettings>) => {
    setSettingsState((prev) => changed(prev, p, scenarios));
    if (engineRef.current) { setStale(true); setPlaying(false); }
  }, [scenarios]);

  /** Advances the engine until it has simulated step t (or finished). */
  const ensure = useCallback((t: number) => {
    const e = engineRef.current;
    if (!e) return 0;
    while (e.w.tick < t && !e.done) e.step();
    return Math.min(t, e.w.tick);
  }, []);

  const setTick = useCallback((t: number) => {
    const e = engineRef.current;
    if (!e) return;
    const target = Math.max(0, Math.min(maxTick, Math.round(t)));
    setTickState(ensure(target));
    bump();
  }, [ensure, maxTick, bump, setTickState]);

  // Operator actions taken in this run (disruptions included), saved with it.
  const actions = useRef<{ tick: number; action: OperatorAction }[]>([]);
  const disruptSeq = useRef(0);
  const startedAt = useRef(0);
  const [saved, setSaved] = useState<SaveStatus>(OFF);
  const savedEngine = useRef<Engine | null>(null);

  const start = useCallback(() => {
    engineRef.current = new Engine(inputs, config);
    actions.current = [];
    startedAt.current = Date.now();
    setSaved(canSave() ? { state: 'waiting', id: null, error: null } : OFF);
    seenAlerts.current = new Set();
    setStale(false);
    setTickState(0);
    setPickingIgnition(false);
    setPickingFire(false);
    disruptSeq.current = 0;
    bump();
    setFilmState(filmWanted());
    filmed.current = filmWanted(); held.current = false;
    setPlaying(true);
  }, [inputs, config, bump, setTickState]);

  const reset = useCallback(() => {
    engineRef.current = null;
    setPickingFire(false);
    setSaved(OFF);
    setStale(false);
    setPlaying(false);
    setFilmState(false);
    if (filmed.current) lookAt(null); // back from the last picture of the film to the whole area; a view somebody has chosen stays
    filmed.current = false;
    setTickState(0);
    bump();
  }, [bump, setTickState]);

  const runToEnd = useCallback(() => {
    setPlaying(false);
    setTick(maxTick);
  }, [setTick, maxTick]);

  // Playback. In manual-operator mode, pause when a new alert needs a decision.
  useEffect(() => {
    if (!playing) return;
    // the film may ask for a slower or a quicker pace from one step to the next
    const wait = () => ((tempo.current ?? (held.current ? HELD : TICK_MS[1])) * TICK_MS[speed]) / TICK_MS[1];
    let id = 0;
    const beat = () => {
      // nobody should miss the start of a run because its map is still loading
      const { step, after } = stage.beat(wait());
      id = window.setTimeout(beat, after);
      if (!step) return;
      const e = engineRef.current;
      const t = tickRef.current;
      if (!e || t >= maxTick) { setPlaying(false); return; }
      const next = ensure(t + 1);
      if (!e.w.policy.operator.auto) {
        const waiting = e.frames[next]?.alerts.filter((a) => a.state === 'potential_fire' && !seenAlerts.current.has(a.id)) ?? [];
        if (waiting.length) {
          waiting.forEach((a) => seenAlerts.current.add(a.id));
          setPlaying(false);
          toast(`${waiting.map((a) => a.id).join(', ')} needs your decision: verify or dismiss`, 'warn');
        }
      }
      if (next >= maxTick || e.done) setPlaying(false);
      setTickState(next);
      bump();
    };
    id = window.setTimeout(beat, wait());
    return () => clearTimeout(id);
  }, [playing, speed, maxTick, ensure, bump, toast, setTickState, stage]);

  const engine = engineRef.current;
  const frame = engine ? engine.frames[Math.min(tick, engine.frames.length - 1)] ?? null : null;
  const atHead = !!engine && tick === engine.w.tick;

  const act = useCallback((a: OperatorAction) => {
    const e = engineRef.current;
    if (!e) return;
    if (tick !== e.w.tick) { toast('Go to the latest step to act: earlier steps are a replay', 'warn'); return; }
    e.act(a);
    actions.current.push({ tick: e.w.tick, action: a });
    bump();
  }, [tick, bump, toast]);

  const disrupt = useCallback((spec: DisruptionSpec) => {
    const e = engineRef.current;
    if (!e || e.done) return;
    disruptSeq.current += 1;
    act({ kind: 'disrupt', id: `OP-${disruptSeq.current}`, by: 'You', spec });
    toast(`Disruption sent: it applies at the start of the next step${e.w.policy.replan === 'adaptive' ? ', then units are re-planned' : ''}`, 'ok');
  }, [act, toast]);
  const pendingDisruptions = engine ? engine.w.queue.filter((q) => q.kind === 'disrupt').length : 0;

  // Save each finished run once: to the database (frames, events, metrics, operator actions), or online in this browser.
  useEffect(() => {
    const e = engineRef.current;
    if (!e || !e.done || savedEngine.current === e || !canSave()) return;
    savedEngine.current = e;
    setSaved({ state: 'saving', id: null, error: null });
    const cfg = { ...config, id: configIdFor(scenario, settings.ignition) };
    saveSimRun(runPayload(e, cfg, actions.current, startedAt.current))
      .then((r) => {
        if (engineRef.current !== e) return;
        setSaved({ state: 'saved', id: r.run_id, error: null });
        toast(`Run saved ${savedWhere()}${sourceInfo().savesIn === 'database' ? ` (sim_runs, ${r.run_id.slice(0, 8)})` : ''}`, 'ok');
      })
      .catch((err: unknown) => {
        if (engineRef.current !== e) return;
        const msg = err instanceof Error ? err.message : String(err);
        setSaved({ state: 'failed', id: null, error: msg });
        toast(`Run not saved ${savedWhere()}: ${msg}`, 'warn');
      });
  }, [version, config, scenario, settings.ignition, toast]);

  const events = useMemo(
    () => (engine ? engine.w.events.filter((ev) => ev.tick <= tick) : []),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [engine, tick, version],
  );

  // ---- strategy comparison ----
  const [cmpRunning, setCmpRunning] = useState(false);
  const [cmpDone, setCmpDone] = useState(0);
  const [cmpTotal, setCmpTotal] = useState(0);
  const [cmpSeeds, setCmpSeeds] = useState(10);
  const [cmpMode, setCmpMode] = useState<CompareMode>(() => compareModeOf(scenario));
  const [cmpResult, setCmpResult] = useState<ComparisonResult | null>(null);
  const [compareSaved, setCompareSaved] = useState<SaveStatus>(OFF);
  const cancelled = useRef(false);
  const runCompare = useCallback(() => {
    cancelled.current = false;
    setCmpRunning(true);
    setCmpResult(null);
    setCmpDone(0);
    // Replanning and aircraft variants keep this run's signals and strategy and change only that one thing. Aircraft fly only in
    // their own comparison: in the others they would hide part of the difference that is asked for.
    const variants = cmpMode === 'replan'
      ? REPLAN_VARIANTS.map((v) => ({ name: v.name, short: v.short, policy: { ...config.policy, replan: v.replan, air: undefined } }))
      : cmpMode === 'air'
        ? AIR_VARIANTS.map((v) => ({ name: v.name, short: v.short, policy: { ...config.policy, air: v.air === 'none' ? undefined : AIR_CHOICES[v.air] } }))
        : COMPARISON_VARIANTS.map((v) => ({ ...v, policy: { ...v.policy, replan: config.policy.replan } }));
    setCmpTotal(variants.length * cmpSeeds);
    const seeds = Array.from({ length: cmpSeeds }, (_, i) => i + 1);
    runComparison(inputs, config, variants, seeds, (d, t) => { setCmpDone(d); setCmpTotal(t); }, () => cancelled.current)
      .then((r) => {
        if (!r) return;
        setCmpResult(r);
        if (!canSave()) return;
        setCompareSaved({ state: 'saving', id: null, error: null });
        saveSimComparison(comparisonPayload({ ...config, id: configIdFor(scenario, settings.ignition) }, r))
          .then((s) => { setCompareSaved({ state: 'saved', id: s.comparison_id, error: null }); toast(`Comparison saved ${savedWhere()} (${s.runs} runs)`, 'ok'); })
          .catch((err: unknown) => {
            const msg = err instanceof Error ? err.message : String(err);
            setCompareSaved({ state: 'failed', id: null, error: msg });
            toast(`Comparison not saved ${savedWhere()}: ${msg}`, 'warn');
          });
      })
      .catch((e: unknown) => toast(e instanceof Error ? e.message : 'Comparison failed', 'warn'))
      .finally(() => setCmpRunning(false));
  }, [inputs, config, cmpSeeds, cmpMode, toast, scenario, settings.ignition]);
  // A comparison only describes the scenario and setup it ran on.
  useEffect(() => { setCmpResult(null); setCompareSaved(OFF); }, [scenario.id, settings.ignition, settings.air, cmpMode]);
  useEffect(() => { setCmpMode(compareModeOf(scenario)); }, [scenario]);

  const value: SimCtx = {
    inputs, scenarios, scenario, config, settings, setSettings, saved, compareSaved,
    engine, version, stale, start, reset, runToEnd,
    tick, setTick, maxTick, frame, atHead, events,
    playing, setPlaying, speed, setSpeed, film, setFilm, caption, setCaption, tempo, stage, act, disrupt, pendingDisruptions, pickingFire, setPickingFire,
    pickingIgnition, setPickingIgnition, showTruth, setShowTruth,
    compare: {
      running: cmpRunning, done: cmpDone, total: cmpTotal, seeds: cmpSeeds, setSeeds: setCmpSeeds, mode: cmpMode, setMode: setCmpMode,
      result: cmpResult, run: runCompare, cancel: () => { cancelled.current = true; },
    },
  };
  return <SimContext.Provider value={value}>{children}</SimContext.Provider>;
}

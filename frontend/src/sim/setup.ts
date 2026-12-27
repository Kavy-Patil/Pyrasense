// The setup of the Live simulation: what it starts with, what changes with the scenario, and the run it stands for. No React here,
// so that airtest.ts can check it.
import { airHere } from './air';
import { AIR_CHOICES, airChoiceOf, type AirChoice } from './params';
import type { ReplanMode, Signal, SimConfig } from './types';

export interface SimSettings {
  scenarioId: string;
  signals: Signal[];
  strategy: 'baseline' | 'optimised';
  /** true = the written operator policy decides; false = you verify and dismiss. */
  operatorAuto: boolean;
  seed: number;
  /** Replaces the scenario's first ignition when set. */
  ignition: [number, number] | null;
  /** Wind Shift: keep the first plan ('none') or re-plan units across fronts when things change ('adaptive'). */
  replan: ReplanMode;
  /** Aircraft on call: none, two helicopters, or a water plane as well. */
  air: AirChoice;
}

/** What the setup starts with. Two helicopters stand by in every run; they can be switched off there. */
export function firstSettings(sc: SimConfig): SimSettings {
  return {
    scenarioId: sc.id,
    signals: [...sc.policy.signals],
    strategy: sc.policy.strategy === 'baseline' ? 'baseline' : 'optimised',
    operatorAuto: true,
    seed: sc.seed,
    ignition: null,
    replan: sc.policy.replan ?? 'none',
    air: sc.policy.air ? airChoiceOf(sc.policy.air) : airHere() ? 'helicopters' : 'none',
  };
}

/** The settings after a change. A new scenario brings its own seed, replanning and, if it names any, aircraft; the rest of the choices stays. */
export function changed(prev: SimSettings, p: Partial<SimSettings>, scenarios: readonly SimConfig[]): SimSettings {
  const next = { ...prev, ...p };
  if (p.scenarioId && p.scenarioId !== prev.scenarioId) {
    const sc = scenarios.find((s) => s.id === p.scenarioId) ?? scenarios[0];
    next.ignition = null;
    next.seed = p.seed ?? sc.seed;
    next.replan = p.replan ?? sc.policy.replan ?? 'none';
    if (sc.policy.air && !p.air) next.air = airChoiceOf(sc.policy.air);
  }
  return next;
}

/** The run that a scenario and the settings stand for. */
export function configOf(sc: SimConfig, s: SimSettings): SimConfig {
  return {
    ...sc,
    seed: s.seed,
    ignitions: s.ignition ? [{ row: s.ignition[0], col: s.ignition[1], at_min: sc.ignitions[0]?.at_min ?? 60 }, ...sc.ignitions.slice(1)] : sc.ignitions,
    policy: {
      ...sc.policy,
      signals: s.signals,
      strategy: s.strategy,
      replan: s.replan,
      air: s.air === 'none' || !airHere() ? undefined : AIR_CHOICES[s.air],
      operator: { ...sc.policy.operator, auto: s.operatorAuto },
    },
  };
}

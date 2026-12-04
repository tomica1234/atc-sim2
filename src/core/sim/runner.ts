/**
 * sim/runner — headless simulation runner (SIMULATION_SPEC S1, ROADMAP P1 deliverable).
 * Drives clock + stepWorld without any UI. Used by tests and later by the game host.
 */

import { createClock } from "../clock/index.js";
import type { NormalizedAirport } from "../data/airport.js";
import { stepWorld, type SimEvent } from "./step.js";
import { createWorld, type WorldState } from "./world.js";

export interface RunOptions {
  airport: NormalizedAirport;
  initial: WorldState;
  durationS: number;
  speedFactor?: number;
  onTick?: (w: WorldState, tick: number) => void;
}

export interface RunResult {
  world: WorldState;
  events: SimEvent[];
  ticks: number;
}

export function runHeadless(opts: RunOptions): RunResult {
  const clock = createClock(opts.speedFactor ?? 1);
  let w = opts.initial;
  const events: SimEvent[] = [];
  const dtS = 0.05; // wall step fed to the accumulator (engine tick stays 100ms fixed)
  for (let t = 0; t < opts.durationS / dtS; t++) {
    clock.advance(dtS);
    const r = stepWorld(w);
    w = r.world;
    events.push(...r.events);
    opts.onTick?.(w, clock.ticks);
  }
  return { world: w, events, ticks: clock.ticks };
}

/** Convenience: build a world for an airport. */
export function newWorld(airport: NormalizedAirport): WorldState {
  return createWorld(airport);
}

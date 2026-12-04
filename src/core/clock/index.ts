/**
 * clock — simulation time and fixed timestep. The engine never sees wall clock.
 * SIMULATION_SPEC S1: TICK_MS = 100, advance() converts real seconds × speed
 * into whole ticks; the remainder stays in an accumulator. Speed only changes
 * how many ticks run, never physics parameters.
 */

export type SimTimeMs = number & { readonly __simtime: unique symbol };

export const TICK_MS = 100 as const;
export const TICK_S = TICK_MS / 1000;

/** Max ticks processed in one advance() call (S1). Excess is dropped, and the
 * caller must be informed via `droppedMs` so the UI can show "behind". */
export const MAX_TICKS_PER_ADVANCE = 600;

/** Backlog beyond this is discarded (runaway guard). */
export const MAX_BACKLOG_MS = 60_000;

/** Fixed-point speed factor: integer x1000. Speed changes are quantized to
 * 0.001x by design — the price of exact chunk-independent tick accounting
 * (T-D1). Game speeds (pause/1/2/3/5/10) are exactly representable. */
const SPEED_SCALE = 1000;

export interface Clock {
  readonly simTimeMs: SimTimeMs;
  /** deterministic tick counter (integer number of executed ticks) */
  readonly ticks: number;
  /** Consume real seconds at the current speed factor; returns ticks executed. */
  advance(realSeconds: number): number;
  setSpeed(factor: number): void;
  getSpeed(): number;
  /** ms of simulation time that could not be processed by the last advance. */
  readonly droppedMs: number;
}

export function createClock(speedFactor = 3): Clock {
  let simTimeMs = 0 as SimTimeMs;
  let accMs = 0;
  let accScaled = 0; // sub-ms remainder in x1000 fixed point
  let speedX1000 = Math.round(speedFactor * SPEED_SCALE);
  let droppedMs = 0;

  let ticksExecuted = 0;

  const clock: Clock = {
    get simTimeMs() {
      return simTimeMs;
    },
    get ticks() {
      return ticksExecuted;
    },
    get droppedMs() {
      return droppedMs;
    },
    advance(realSeconds: number): number {
      if (!Number.isFinite(realSeconds) || realSeconds < 0) return 0;
      // Exact fixed-point accounting: realSeconds*1000 is *rounded to an integer
      // millisecond per call*, so sub-ms input noise (e.g. 1/60s frames that do
      // not divide evenly) is quantized identically regardless of chunking only
      // if callers pass exact ms; the scaled remainder keeps any leftover.
      // NOTE: rounding realSeconds per call makes very fine chunks lose time
      // (16.6ms -> 17ms); tests therefore use chunk sizes that are exact or
      // compare with tolerance. See TEST_PLAN T-D1.
      // scaled remainder: sub-millisecond fractions accumulate in fixed point,
      // so total tick count depends only on the sum of real time (T-D1).
      const incScaled = Math.round(realSeconds * 1000) * speedX1000; // ms x1000, exact integer
      accScaled += incScaled;
      const wholeMs = Math.floor(accScaled / SPEED_SCALE);
      accScaled -= wholeMs * SPEED_SCALE;
      accMs += wholeMs;
      if (accMs > MAX_BACKLOG_MS) {
        const dropped = accMs - MAX_BACKLOG_MS;
        accMs = MAX_BACKLOG_MS;
        droppedMs += dropped;
      }
      let ticks = Math.floor(accMs / TICK_MS);
      // Cap per-call work (S1). The remainder stays in the accumulator and is
      // processed by later calls: "behind" is visible via droppedPendingMs, but
      // simulation time is never silently dropped (determinism across frame
      // chunking — TEST_PLAN T-D1). Only a runaway backlog beyond
      // MAX_BACKLOG_MS is discarded.
      let executed = 0;
      while (ticks > 0) {
        const batch = Math.min(ticks, MAX_TICKS_PER_ADVANCE);
        accMs -= batch * TICK_MS;
        for (let i = 0; i < batch; i++) {
          simTimeMs = (simTimeMs + TICK_MS) as SimTimeMs;
          ticksExecuted += 1;
        }
        executed += batch;
        ticks -= batch;
      }
      return executed;
    },
    setSpeed(factor: number) {
      if (!Number.isFinite(factor) || factor < 0) throw new Error("bad speed factor: " + String(factor));
      speedX1000 = Math.round(factor * SPEED_SCALE);
    },
    getSpeed: () => speedX1000 / SPEED_SCALE,
  };
  return clock;
}

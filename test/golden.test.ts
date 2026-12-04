import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";

import { createClock } from "../src/core/clock/index.js";
import { createRng } from "../src/core/math/index.js";
import { maxRateForTurn, stepHeading, stepSpeed, stepVertical } from "../src/core/physics/index.js";
import type { BankDeg, RateDegPerSec } from "../src/core/units/index.js";

/**
 * TEST_PLAN T-D3 (cross-env golden): this digest must match the same script run
 * in a browser context. If it ever diverges between Node and Chromium, the
 * cause is engine-level transcendental divergence → switch core math to the own
 * implementation (SIMULATION_SPEC S5 item 3). Until Phase 5 runs the browser
 * half of this test, we pin the Node digest as the baseline.
 */
function runScript(seed: number): string {
  const rng = createRng(seed);
  const clock = createClock(1);
  const limits = { maxBankDeg: 25 as BankDeg, maxRateDps: 3 as RateDegPerSec, minTurnRadiusM: 400 };

  let hdg = 0;
  let speed = 60;
  let alt = 1000;
  const samples: string[] = [];
  for (let i = 0; i < 500; i++) {
    clock.advance(0.1);
    const targetHdg = Math.floor(rng.next("scenario.spawn") * 360);
    hdg = stepHeading(hdg, targetHdg, speed, 0.1, limits).hdg;
    speed = stepSpeed(speed, 40 + rng.next("controller.ai") * 80, 2, 3, 0.1).speedMs;
    alt = stepVertical(alt, 500 + i * 5, 10, 0.1).altM;
    if (i % 50 === 0) samples.push(`${hdg.toFixed(9)}|${speed.toFixed(9)}|${alt.toFixed(9)}`);
  }
  // also exercise the turn-rate selector and clock state
  samples.push(`rate=${maxRateForTurn(speed, 90, limits).toFixed(9)}`);
  samples.push(`simTime=${String(clock.simTimeMs)}`);
  return samples.join(";");
}

describe("golden digest baseline (T-D3)", () => {
  it("script digest is stable across repeated runs in this environment", () => {
    const d1 = createHash("sha256").update(runScript(42)).digest("hex");
    const d2 = createHash("sha256").update(runScript(42)).digest("hex");
    expect(d1).toBe(d2);
  });

  it("pinned baseline digest (regenerate deliberately only after design review)", () => {
    const digest = createHash("sha256").update(runScript(42)).digest("hex");
    // Baseline pinned 2026-12-04 with V8/Node24. Browser half of T-D3 lands in Phase 5.
    expect(digest).toMatchInlineSnapshot(
      `"b50b02ec842561e242f7e64470f601b22c29e90f7256b70abbb1d946427979c7"`,
    );
  });

  it("different seeds diverge", () => {
    const a = runScript(1);
    const b = runScript(2);
    expect(a).not.toBe(b);
  });
});

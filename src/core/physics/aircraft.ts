/**
 * physics/aircraft — air-mode kinematics for a single aircraft.
 * FLIGHT_MODEL F1–F5 (guidance targets are supplied by callers; this module
 * only integrates within performance limits). Pure per-tick step functions.
 */

import { clamp, headingDiff, normHdg } from "../math/index.js";
import { maxRateForTurn, speedChangeDistance, stepHeading, stepSpeed, stepVertical, type TurnLimits } from "./index.js";
import { degToRad, radToDeg } from "../units/index.js";

export interface AircraftKinematics {
  eastingM: number;
  northingM: number;
  altitudeM: number; // MSL
  headingDeg: number; // true
  speedMs: number; // ground speed (no wind in MVP: equals TAS)
  vsMs: number;
  bankDeg: number;
  pitchDeg: number;
}

export interface AirTargets {
  headingDeg?: number;
  speedMs?: number;
  altitudeM?: number;
  /** follow a glideslope defined by threshold point + angle (overrides altitude) */
  glideslope?: { thresholdEastingM: number; thresholdNorthingM: number; thresholdAltitudeM: number; angleDeg: number };
}

export interface AirPerformance {
  limits: TurnLimits;
  accelMs2: number;
  decelMs2: number;
  rocMaxMs: number;
  rodMaxMs: number;
}

const G = 9.80665;

/** One tick of air motion toward targets. dtS is always TICK_S in the engine. */
export function stepAir(
  k: AircraftKinematics,
  targets: AirTargets,
  perf: AirPerformance,
  dtS: number,
): { kin: AircraftKinematics; turning: boolean; speedReached: boolean; altReached: boolean } {
  const kin = { ...k };

  // --- heading (F3)
  let turning = false;
  if (targets.headingDeg !== undefined) {
    const r = stepHeading(kin.headingDeg, targets.headingDeg, kin.speedMs, dtS, perf.limits);
    turning = r.turning;
    kin.bankDeg = bankForCurrentTurn(kin, targets.headingDeg, perf.limits);
    kin.headingDeg = r.hdg;
  } else {
    // no target: unwind bank toward wings-level (bounded)
    const maxBank = Number(perf.limits.maxBankDeg);
    kin.bankDeg = clamp(kin.bankDeg, -maxBank, maxBank);
    const unwind = Math.min(Math.abs(kin.bankDeg), 3 * dtS * 60); // unwind rate deg/tick-ish
    kin.bankDeg -= Math.sign(kin.bankDeg) * Math.min(unwind, Math.abs(kin.bankDeg));
  }

  // --- speed (F4)
  let speedReached = true;
  if (targets.speedMs !== undefined) {
    const r = stepSpeed(kin.speedMs, targets.speedMs, perf.accelMs2, perf.decelMs2, dtS);
    kin.speedMs = r.speedMs;
    speedReached = r.reached;
  }

  // --- vertical (F5): glideslope capture overrides altitude target
  let altReached = true;
  if (targets.glideslope) {
    const gs = targets.glideslope;
    // along-course distance to the threshold (see landing.ts): use projected
    // distance so lateral offsets don't inflate the slope target. The caller
    // supplies glideslope only when aligned, so assume axis-aligned by sign of offset.
    const dE = kin.eastingM - gs.thresholdEastingM;
    const dN = kin.northingM - gs.thresholdNorthingM;
    const alongSigned = -(dE * Math.sin(degToRad(kin.headingDeg)) + dN * Math.cos(degToRad(kin.headingDeg)));
    const distM = Math.max(0, alongSigned);
    const targetAlt = gs.thresholdAltitudeM + distM * Math.tan(degToRad(gs.angleDeg));
    const err = targetAlt - kin.altitudeM;
    // GS tracking: follow the slope rather than free-roc steps (small deviations ok)
    const corr = clamp(err, -perf.rodMaxMs * dtS * 2, perf.rocMaxMs * dtS * 2);
    kin.vsMs = corr / dtS;
    kin.altitudeM += kin.vsMs * dtS;
    altReached = Math.abs(err) < 5;
    // pitch attitude proxy for render/attitude contract (F10): flight-path angle + alpha proxy
    kin.pitchDeg = radToDeg(Math.atan2(kin.vsMs, Math.max(1, kin.speedMs))) + 3;
  } else if (targets.altitudeM !== undefined) {
    const rising = targets.altitudeM > kin.altitudeM;
    const r = stepVertical(kin.altitudeM, targets.altitudeM, rising ? perf.rocMaxMs : perf.rodMaxMs, dtS);
    kin.vsMs = r.vsMs;
    kin.altitudeM = r.altM;
    altReached = r.vsMs === 0 && Math.abs(targets.altitudeM - kin.altitudeM) < 0.1;
    kin.pitchDeg = clamp(radToDeg(Math.atan2(kin.vsMs, Math.max(1, kin.speedMs))) + (rising ? 2 : -2), -5, 15);
  } else {
    kin.vsMs = 0;
    kin.pitchDeg = clamp(kin.pitchDeg, -3, 3) * (1 - dtS); // decay to level
  }

  // --- position integration (F1: velocity vector consistent with heading)
  const hdgRad = degToRad(kin.headingDeg);
  kin.eastingM += Math.sin(hdgRad) * kin.speedMs * dtS;
  kin.northingM += Math.cos(hdgRad) * kin.speedMs * dtS;

  return { kin, turning, speedReached, altReached };
}

/** Bank actually used for the current turn (for attitude/render). */
function bankForCurrentTurn(k: AircraftKinematics, targetHdg: number, limits: TurnLimits): number {
  const err = headingDiff(targetHdg, k.headingDeg);
  if (Math.abs(err) < 0.1) return 0;
  const rate = maxRateForTurn(k.speedMs, Math.abs(err), limits);
  // invert omega = g tan(phi)/v
  const bank = radToDeg(Math.atan((rate * degToRad(1) * k.speedMs) / G));
  const maxBank = Number(limits.maxBankDeg);
  return clamp(bank * Math.sign(err), -maxBank, maxBank);
}

/** Distance needed to decelerate to target before a point (used by guidance). */
export function requiredDecelDistance(vMs: number, targetMs: number, decelMs2: number): number {
  return speedChangeDistance(vMs, targetMs, 0, decelMs2);
}

/** Heading sanity helper re-exported for tests. */
export const headingWrap = normHdg;

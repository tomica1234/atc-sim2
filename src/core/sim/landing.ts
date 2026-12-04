/**
 * sim/landing — arrival guidance + landing state machine (FLIGHT_MODEL F5/F6,
 * AIRCRAFT_STATE_MACHINE A-ARRIVAL). Final approach capture, flare/touchdown,
 * landing roll, runway exit. Go-around at decision point (Phase 4 refines).
 */

import type { NormalizedAirport } from "../data/airport.js";
import { degToRad } from "../units/index.js";
import type { ArrivalEntity } from "./world.js";

export interface LandingGuidance {
  /** target for stepAir: glideslope object while established, else altitude/heading */
  targets: ArrivalEntity["targets"];
  phaseHint: "VECTORING" | "ESTABLISHED" | "FLARE_TOUCHDOWN" | "LANDING_ROLL";
}

const GS_CAPTURE_ANGLE_DEG = 0.6; // within this of the slope => established (game-simplified)

export function landingGuidance(
  e: ArrivalEntity,
  airport: NormalizedAirport,
): LandingGuidance {
  const rwyId = e.assignedRunwayId;
  const rwy = airport.data.runways.find((r) => r.id === rwyId);
  if (!rwy || !e.air) return { targets: e.targets, phaseHint: "VECTORING" };

  // landing threshold = the pattern's landing end. MVP: designatorEndB "36" means
  // aircraft approach from the south flying toward endB... our loader convention:
  // designator at an end describes landings *toward that end*. Threshold for
  // landing "toward endX" is the opposite end (endA if landing toward B). We keep
  // one helper here and reuse it everywhere (RUNWAY_SPEC R1).
  const landTowardEndB = airport.data.runwayPatterns
    .find((p) => p.id === airport.data.defaultPattern)
    ?.landingEndByRunway[rwy.id] === rwy.designatorEndB;
  landTowardEndB;

  // Determine threshold + inbound bearing from the current clearance/pattern:
  const pattern = airport.data.runwayPatterns.find((p) => p.id === airport.data.defaultPattern);
  const designator = pattern?.landingEndByRunway[rwy.id];
  const bearings = airport.runwayTrueBearings.get(rwy.id);
  if (!designator || !bearings) return { targets: e.targets, phaseHint: "VECTORING" };

  // Landing on designator D means flying heading ~D*10 (true-adjusted). Threshold
  // is the end you fly *toward*: for "36" (endB designator) that's endB.
  const towardEndIsB = designator === rwy.designatorEndB;
  const threshold = towardEndIsB ? rwy.endB : rwy.endA;
  const inboundHdg = towardEndIsB ? bearings.endAtoB : bearings.endBtoA;

  const air = e.air;
  const dE = air.eastingM - threshold.eastingM;
  const dN = air.northingM - threshold.northingM;
  // along-track distance remaining: project the offset onto the inbound course.
  // (Euclidean distance to the threshold would rise again after passing the FAF
  // side offsets and break capture/flare timing.)
  const hdgRad = degToRad(inboundHdg);
  const alongM = -(dE * Math.sin(hdgRad) + dN * Math.cos(hdgRad)); // positive = short of threshold
  const gsAngle = rwy.glideslopeAngleDeg ?? 3.0;
  const tch = rwy.thresholdCrossingHeightM;

  // on-slope check
  const targetAlt = tch + alongM * Math.tan(degToRad(gsAngle));
  const slopeErr = air.altitudeM - targetAlt;
  const angleErrDeg = radToDegSafe(Math.atan2(slopeErr, Math.max(1, alongM)));

  // final approach alignment: within 15° of inbound and inside 10NM
  const hdgErr = Math.abs(((inboundHdg - air.headingDeg + 540) % 360) - 180);
  const lateralOffM = Math.abs(dE * Math.cos(hdgRad) - dN * Math.sin(hdgRad));
  const aligned = hdgErr < 15 && alongM < 18_520 && alongM > -200 && lateralOffM < 600;

  if (alongM <= 0 && air.altitudeM <= tch + 2) {
    return { targets: {}, phaseHint: "LANDING_ROLL" };
  }

  if (aligned && Math.abs(angleErrDeg) < GS_CAPTURE_ANGLE_DEG * 4 && alongM < 12_000) {
    // established on glideslope, align to runway heading
    const t = { ...e.targets };
    delete t.altitudeM;
    delete t.speedMs;
    return { targets: { ...t, glideslope: { thresholdEastingM: threshold.eastingM, thresholdNorthingM: threshold.northingM, thresholdAltitudeM: tch, angleDeg: gsAngle }, headingDeg: inboundHdg }, phaseHint: "ESTABLISHED" };
  }

  if (aligned && alongM <= 12_000 && alongM > -500) {
    // inside FAF but not captured: descend to intercept the slope (altitude target at current distance)
    const t = { ...e.targets };
    delete t.glideslope;
    return { targets: { ...t, headingDeg: inboundHdg, altitudeM: Math.max(tch + 30, targetAlt) }, phaseHint: "ESTABLISHED" };
  }

  // vectoring: keep controller/initial targets but steer toward the final approach course fix line
  const t = { ...e.targets };
  delete t.glideslope;
  if (t.headingDeg === undefined) t.headingDeg = inboundHdg;
  return { targets: t, phaseHint: "VECTORING" };
}

function radToDegSafe(r: number): number {
  return (r * 180) / Math.PI;
}

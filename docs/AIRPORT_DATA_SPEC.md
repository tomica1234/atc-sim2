# AIRPORT_DATA_SPEC — 空港データ仕様（Phase 0）

版: v0.2（レビュー承認反映）。zod スキーマで実装、`version` と `source` を必須フィールドとする（RESEARCH R5）。MVP は架空空港 `FAKE-DEMO`、Phase 6 で `RJOO`。

---

## D1. トップレベル

```jsonc
{
  "schemaVersion": 1,
  "icao": "XXXX", "iata": null,
  "name": { "ja": "...", "en": "..." },
  "referencePoint": { "latDeg": .., "lonDeg": .. },   // ARP
  "elevationM": ..,
  "magneticDeclinationDeg": ..(負=西経偏),
  "callsigns": { "tower": "...", "ground": "...", "approach": "..." },
  "runways": [...], "taxiways": [...], "nodes": [...], "edges": [...],
  "stands": [...], "aprons": [...], "terminals": [...], "obstacles": [],
  "towerPosition": { "eastingM": .., "northingM": .., "heightM": .. },
  "waypoints": [...],
  "procedures": { "sids": [...], "stars": [...], "approaches": [...], "missed": {...} },
  "runwayPatterns": [ { "id": "...", "runwaysInUse": [...], "directionDeg": ... } ],
  "airspace": { "boundaryPolyM": [...], "floorFtMsl": ..., "ceilingFtMsl": ... },
  "frequencies": [ { "position": "TWR", "freqKhz": .. } ],   // Phase 7 で使用、MVP では callsign のみ
  "defaultPattern": "...",
  "source": { "runways": "observed|inferred", ... per-section },
  "attribution": [ { "section": "...", "license": "ODbL", "note": "..." } ]
}
```

- 座標系: **airport ENU メートル**（ARP 原点）。lat/lon は ARP と waypoint の定義のみ。loader が一度だけ変換し、正規化後のデータには px も deg も残さない（waypoint は meters に変換して保持 + 元 lat を reference として保存可）。
- heading: runway `endBearingDegTrue` は loader が magnetic 表記から変換して保持。`designator`（"32L"）は表示用。

## D2. Runway

```jsonc
{ "id": "RWY-B", "designatorEndA": "14R", "designatorEndB": "32L",
  "endA": {"eastingM":..,"northingM":..}, "endB": {...},
  "lengthM": .., "widthM": .., "surface": "asphalt",
  "glideslopeAngleDeg": 3.0, "thresholdCrossingHeightM": 15,
  "decisionHeightFtAgl": 242,          // CAT I 相当（RJOO 32L: ~242ft AGL, RESEARCH R2.5）
  "goAroundDecisionDistM": ...,        // decision point（DA 地点距離）
  "missedClimbAltitudeFtMsl": ...,
  "firstTurnDistanceM": 1852, "initialTurnAltitudeFtAgl": 400,   // FLIGHT_MODEL F6
  "ils": { "locFreqKhz": .., "gsFreqMhz": .. } | null }
```

- runway の物理占有判定は RUNWAY_SPEC（寸法 + aircraft OBB）。`endA/endB` から approach 方向と runway heading は常に整合（loader が assert: endB→endA ベクトル = designatorEndB の true bearing ±0.5°）。§28「滑走路方角と進入路不一致」を load-time で構造的に排除。

## D3. Taxiway graph（nodes/edges）

- nodes: `id, type(junction|hold-short|runway-entry|runway-exit|stand-pushback|stand), eastingM, northingM, holdShortOfRunway?: rwyId`
- edges: `id, from, to, name(taxiway 例 "A1"), distanceM(自動計算可), widthM, direction(bidir|fwd|rev), speedLimitKt, maxWakeClass?, requiresCrossingOf?: rwyId, pushbackOnly?: bool`
- stands: `id, name, position, headingDegPushbackStart, maxSizeCode(C/D/E)`, edges stand→pushback node。
- 検証（loader）: 全 runway-exit/entry が graph 接続、hold-short ノードは対応滑走路の待機位置が geometry 的に滑走路端側であること、孤立ノード禁止、stand の maxSize と edge maxWakeClass の整合。

## D4. Procedures / waypoints

- waypoints: `id, type(IAF|IF|FAF|fix), positionM`（airport ENU）。
- sids/stars: `{ id, runwayId, path: [waypointId|heading/direct leg], altitudeConstraints[], speedConstraints[] }` — leg 型は MVP では fix-to-fix + heading leg のみ。
- approaches: `{ id, type(ils|rnav|visual), runwayId, iafId, fafId, glideslope 引用 }`。
- 数値（高度・速度制限）は `source: observed|game-simplified` を leg 単位で持てる（SAFETY_SPEC のタグ方針と統一）。

## D5. 3D 拡張スロット（optional、Phase 9）

- `buildings[] (footprint, heightM)`, `terrainRef`, `runwayElevationM`(デフォルト airport elevation), `towerCamera`（初期カメラ位置）, `modelRefs: { aircraftModels?: glb url }` — loader は unknown optional を保持のみ。

## D6. 架空空港 FAKE-DEMO の設計要件（MVP）

- 単一滑走路 2,400m×45、両方向 designator（18/36）、ILS は 36 方向のみ。18 方向は visual approach procedure を定義し、**runwayPattern 切替シナリオで両方向運用を検証する**（REQUIREMENTS §16-2 ユーザー決定）。
- タキシー: parallel taxiway A + 2 connects + rapid exit ×1、apron、stand 7（C code 6 + D code 1）、crossing を 1 箇所含むレイアウト（§11 の検証項目を全て踏める）。
- 座標は game design 値（`source: inferred` 全面）。

## D7. RJOO データ取得計画（Phase 6）

- runway 寸法・ILS・DA(H): RESEARCH R4.4 の observed 値。taxiway 形状: OSM から抽出 → simplified（inferred タグ）。spot 位置は推定（inferred）。
- ATTRIBUTION.md に OurAirports/OSM クレジット。

## D8. テスト

- T-AD-1: loader 検証全項目の negative fixture。
- T-AD-2: designator ↔ bearing 整合 assert。
- T-AD-3: graph 接続性（全 stand から全 runway end へ routing 可能）。

# RUNWAY_SPEC — 滑走路管理仕様（Phase 0）

版: v0.2（レビュー承認反映）。原則（§13）: **物理占有・使用計画・管制許可の 3 層を分離**する。

---

## R1. 物理占有（occupancy）

- runway strip = endA–endB セグメント + width + safety margin（game-simplified: `stripMarginM = 60`）。
- 機体の OBB（全長×翼幅、地上姿勢）が strip と交差したら occupied。entering/line-up/takeoff roll/landing roll/runway-exiting のいずれの機体も占有者。
- 占有イベント: `runway.occupied(aircraftId)` / `runway.cleared(all)`。複数同時占有は原則 FATAL 候補（SAFETY_SPEC の runway conflict と統合）。

## R2. 使用計画（planning layer）

- `RunwayPlan`: 将来の予定リスト `{ aircraftId, kind: takeoff|landing|crossing, estimatedEntryTime, estimatedClearTime }`。
- 生成: lifecycle が状態遷移時に自動登録（line-up → takeoff plan、cleared-to-landing → landing plan）。player は編集しない（MVP）。
- 目的: (a) UI の予測表示（占有時間・予定到着時刻）、(b) validate の未来予約チェック（例: landing plan がある runway への lineup 拒否 `RUNWAY_IN_USE_FUTURE` — MVP では CAUTION に格下げ可能、レビュー事項）。
- 予測 ROT（runway occupancy time）: 機種性能から takeoff roll/landing roll 時間 + exit 距離で計算。表示専用、判定根拠にはしない（判定は物理占有と safety rules）。

## R3. 管制許可（clearance layer）

- runway を跨ぐ許可: `lineup / takeoff / landing / crossing`。発行時点で plan と physical state を validate。
- **順序の強制はしない**（現実と同じく、許可順 ≠ 実行順になりうる）。安全判定は safety layer が独立に担う。無許可実行は lifecycle が起こさない（ATC_COMMAND_SPEC Q8）。

## R4. runway states（表示用）

`available | occupied-by-departure | occupied-by-arrival | crossing-in-progress | closed`
- 状態は occupancy/plan から導出する read-only view。engine が separate mutable state として持たない（不整合防止）。

## R5. 離陸間隔 / 着陸間隔の滑走路側規則

- same runway departure separation: FAA §3-9-6 の距離基準を game baseline とし、`runwaySeparationTable` にデータ化（source: observed / game-simplified タグ）。MVP は wake 無効なので最小離陸間隔のみ（例: jet→jet 2.5km, turboprop→jet 3km — 簡略値、SAFETY_SPEC §S4 で確定）。
- landing: preceding aircraft clear of runway before following touchdown → glideslope decision point logic + plan conflict で担保。

## R6. 複数滑走路（Phase 6 RJOO）

- parallel runways（1,200m 間隔）→ wake 適用条件「760m 未満の平行滑走路」に該当する対があることを data から導出可能にする（ICAO 条件文を engine が読む形）。
- intersecting runway の占有は strip 交差領域のみ共有。

## R7. テスト

- T-RW-1: 3 層の不変条件 — plan にある機が physical occupied でない窓が存在してよい（計画と物理の分離の実証）、しかし landing clearance が physical conflict と矛盾したら validate が拒否。
- T-RW-2: entering/line-up/takeoff roll の全相で occupied=true。
- T-RW-3: 無許可離陸・着陸の invariant（scenario レベル）。
- T-RW-4: 対向使用 — MVP の FAKE-DEMO は runwayPattern に 18/36 の両方向 pattern を持ち、**同一時刻に opposite direction 運用はしない**（pattern 切替は stage 内で単一 pattern、scenario data で担保）。同時対向運用（LAHSO 級）は対象外。

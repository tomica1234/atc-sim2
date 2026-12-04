# SIMULATION_SPEC — シミュレーションエンジン仕様（Phase 0）

版: v0.1。ARCHITECTURE §A3 と COORDINATE_SYSTEM の契約を受ける。FLIGHT_MODEL.md は本書の物理サブシステムを参照する。

---

## S1. 時間と tick

- `TICK_MS = 100`（0.1s）。全サブシステムは同一 tick で評価される。
- `Sim.advance(realSeconds)`: `simTime += floor(realSeconds*speedFactor*10)/10 s`、端数は accumulator に保持。**速度倍率は tick 供給数のみを変える**。物理パラメータ・tick 内順序は不変。
- pause = advance を呼ばない。UI はその場合も render を続ける（view state のみ更新）。
- 1 フレームで処理する最大 tick 数は上限 600（=60s 相当）とし、超過分は捨てるのではなく「追いつけない」ことを UI に表示する（決定性テストでは必ず上限内）。

## S2. tick 内順序（固定・文書化）

```
1 commandIntake      … キュー消化。validate → apply or reject event
2 lifecycleStep      … 状態機械 transition（AIRCRAFT_STATE_MACHINE）
3 guidance           … 目標生成（経路追従、高度/速度/方角 target、glideslope capture）
4 physics            … 位置・方角・高度の積分（FLIGHT_MODEL）
5 groundRules        … 地上追随・停止・閉塞検出（GROUND_MOVEMENT_SPEC）
6 runwayUpdate       … 占有/計画/許可の 3 層更新（RUNWAY_SPEC）
7 safetyEvaluate     … CAUTION/VIOLATION/FATAL（SAFETY_SPEC）
8 scenarioStep       … spawn、goal、stage end
9 emitAndVersion     … イベント配信、snapshot version bump
```

- 順序変更 = 設計変更として docs 更新 + golden 再生成を必須とする。

## S3. WorldState（公開 readonly 型の概要）

```ts
interface ReadonlyWorld {
  simTime: SimTime;
  airport: AirportData;            // 不変（load 済み・正規化済み）
  fleet: FleetTable;               // 不変
  aircraft: readonly AircraftView[];      // id ソート順
  runways: readonly RunwayView[];         // 占有・状態
  scenario: ScenarioView;                // stage state, goals, spawn schedule cursor
  alerts: readonly AlertView[];          // active CAUTION/VIOLATION
  tally: SafetyTally;                    // 単調カウント（fatal/violation/caution）
  gameOver: null | { reason: GameOverReason };
}
```

- `AircraftView` は snapshot view（mutable state をそのまま公開せず、readonly フィールドで構成）。JSON-safe を保つ（クラス・Map を公開しない → A9 リプレイ前提）。

## S4. Command intake と検証

- 全指令は `CommandId` で追跡。`validate(world, cmd) → Accept | Reject(reasonCode)`。
- UI は palette で validate を先行表示、engine は再検証（拒否は `command.rejected` イベント + radio log に理由）。
- **冪等性**: 同一目標の再発行は状態をリセットしない（現在 target と差分があれば更新、なければ noop + ack）。§28「同じ指令の再発行で飛行経路がリセットされる」対策。

## S5. 決定性プロトコル

1. seed は `ScenarioConfig.seed`。PRNG stream を用途別に分離: `scenario.spawn`, `controller.ai`, `comms`（readback error）。
2. 走査順序は常に id ソート配列。Map/Set の挿入順に依存する反復を禁止（lint: for..of over Map in core/sim/* 禁止ルール、math/ground の局所 Map は許可）。
3. 浮動小数: 同一演算順序を保証。超越関数の環境差は TEST_PLAN §D3 の cross-env golden で検出し、必要なら own math に切替える。
4. golden ファイル: `test/golden/<scenario>.json`（sha256 of final state + event digest）。変更は設計レビュー必須。

## S6. イベント（抜粋 union）

```
aircraft.spawned / aircraft.despawned(reason: completed|left-area|failed)
lifecycle.entered(state, prev)
command.accepted/rejected
clearance.granted/revoked   handoff.requested/completed
comms.tx/clearance.readback/readback-error
runway.occupied/cleared/incursion
safety.caution/violation/fatal
scenario.goal-met / stage.ending / stage.ended(summary)
```

- radio log・ストリップの「待機要求」「指令待ち」状態はイベントから UI が投影する（engine に UI 概念を作らない）。

## S7. ヘッドレス実行契約

```ts
const sim = createSimulation({ airport, fleet, scenario, seed });
sim.onEvent(...);                 // optional
while (!sim.world.gameOver && sim.world.simTime < limit) sim.advance(0.1);
```
- perf: headless は実時間以上（目標: 30 分シナリオ × 30 機を CI で <2s、bench: tools/bench）。

## S8. エラーと不変条件

- tick 内で throw を許さない（panic = bug）。dev アサート（tick 境界の位置差分上限、高度 NaN 検査）は dev フラグで有効化し本番では無効。
- 「例外処理が巨大な管制関数に溜まる」→ サブシステムはイベントを返すだけで throw で制御しない。

## S9. メモリと長時間動作

- aircraft は完全処理後に `completed` レコード（軽量）として保持し、物理オブジェクトは解放。active 機は scenario 上限で頭打ち。
- イベント履歴は ring buffer + digest（radio log UI は windowed view）。TEST_PLAN §P2 でリーク測定。

## S10. 将来拡張の契約だけ確保する項目

- Web Worker 実行: engine は message boundary を超える型を JSON-safe に保つ（実装は Phase 8 で必要時のみ）。
- 風・天候: `EnvironmentState` を world に予約（MVP は no-wind の定数実装のみ）。
- 3D: snapshot に attitude（pitch/bank）を将来 nullable で追加する余地（FLIGHT_MODEL が計算する pitch/bank は MVP から保持する — 決定性テストにも使うため、render 専用ではなく engine が持つ。ただし gear/flap/lights は Phase 9）。

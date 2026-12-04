# ARCHITECTURE — アーキテクチャ設計（Phase 0）

版: v0.1。TECH_STACK.md の決定（TS strict / Vite / React / Zustand UI のみ / Canvas 2D 自社レンダラ / pure TS engine）を前提とする。

---

## A1. 原則

1. **engine が真の状態の唯一の管理者**。UI・レンダラ・音声は state を所有しない。
2. engine は DOM / Canvas / React / Three.js / frame rate / 音声完了 / システム時刻 / Math.random / ブラウザ API に依存しない（Node と browser で同一結果）。
3. データフローは単方向: `Player input → Command → engine → State + Events + Snapshot → UI / Renderer / Audio`。
4. レンダラ・UI は snapshot を read-only で購読する。航空機状態の直接書き換えを禁止（型でも防止: snapshot 型は readonly、mutate API は engine のみに公開）。

## A2. パッケージ構成（単一 Vite プロジェクト + workspace なし）

```
src/
├── core/                  # engine（依存ゼロ・pure TS・Node でも動く）
│   ├── clock/             # Clock, FixedTimestep, SimTime
│   ├── math/              # 角度・幾何・turn model・seeded PRNG (sfc32)
│   ├── units/             # branded unit types + 変換（唯一の単位境界）
│   ├── sim/               # Simulation: world state, tick loop, command intake, event bus
│   │   ├── state.ts       # WorldState, AircraftState（readonly 公開型）
│   │   ├── commands.ts    # Command union, validator, apply
│   │   ├── events.ts      # SimEvent union（snapshot diff でも生イベントを配信）
│   │   └── scenario/      # spawn schedule, stage lifecycle, goals
│   ├── physics/           # 運動積分・turn model・glideslope・roll models
│   ├── flight/            # 機体状態機械（lifecycle / clearance / comms）
│   ├── ground/            # taxiway graph, routing (A*), traffic rules, occupancy
│   ├── runway/            # 占有・計画・許可の 3 層管理
│   ├── safety/            # separation, wake, incursion, conflict prediction
│   ├── atc/               # positions, handoff, controller AI（自動管制）
│   └── data/              # スキーマ zod + loader（airport/fleet/scenario）
├── render/                # 描画層（core の snapshot/read-only 型のみ import）
│   ├── common/            # Renderer interface, Camera, world<->screen, picking
│   └── canvas2d/          # Canvas 実装（背景キャッシュ、スプライトプリレンダー、label layout）
├── ui/                    # React アプリ（Zustand store は UI 状態のみ）
│   ├── app/               # shell, panels, wiring to engine snapshot
│   ├── strip/             # flight strips
│   ├── command/           # 指令パレット（validity は core の validator を呼ぶ）
│   └── radio/             # radio log, TTS queue driver（音声は表現層）
├── app/                   # bootstrap: engine + renderer + ui の結線、time multiplier control
└── main.tsx
data/                      # airports/, fleet/, scenarios/, ATTRIBUTION.md
test/                      # vitest（core 単体・統合・headless property・golden）
e2e/                       # playwright
tools/                     # データ変換スクリプト、perf bench
```

**依存規則**（ESLint `import/no-restricted-paths` で強制）:
- `core → (nothing outside core)`。`render → core` の read-only 型のみ。`ui → core` は command 発行と snapshot 購読の API のみ。`app` が全てを結線する。

## A3. Simulation コア

### A3.1 tick ループ

```
Sim.advance(dt: Seconds) {
  // dt は UI から来るが、内部で accumulator を使わず「tick 数」に正規化しない:
  // advance(realSeconds * speedFactor) → floor ticks + 端数は accumulator に保持。
  for each tick (0.1s):
    1. command intake（キュー消化、有効性検証）
    2. flight lifecycle step（状態機械 transition）
    3. guidance/autopilot（目標追従の目標値生成）
    4. physics integrate（位置・方角・高度）
    5. ground traffic rules（追従・停止・閉塞検出）
    6. runway occupancy update
    7. safety evaluate（CAUTION/VIOLATION/FATAL）
    8. scenario events（spawn, goal check）
    9. emit events + bump snapshot version
}
```

- **順序は固定・文書化**（上）。tick 内サブステップの順序を変えたら回帰テスト必須。
- 倍速 = 1 実時間フレームあたりの tick 数。物理パラメータ不変。frame rate 変化は tick 供給量にのみ影響 → §28「frame rate で物理が変わる」を property test で担保。

### A3.2 決定性

- 反復順序: aircraft は id ソート済み配列で走査（Map の挿入順に依存しない）。
- PRNG: sfc32 を `SimRng { seed, stream }` として注入。scenario・controller AI・comms は別 stream。
- 超越関数（Math.sin/cos/exp/pow）は環境差リスクがあるため、**engine コアでは own implementation（多項式近似 + LUT）を math/ に持つ**ことを選択肢として Phase 1 で A/B 計測し、差がなければ Math のまま許容する（TEST_PLAN §D3 の cross-env golden test で判定）。
- golden: 同一 seed・同一 command スクリプトの最終状態ハッシュをスナップショットファイル化して CI で比較。

### A3.3 Command / Event

- `Command` = discriminated union（ATC_COMMAND_SPEC.md に全定義）。UI は `validateCommand(state, cmd) → {ok | reason}` を呼び、受理されたものだけ送信するが、engine も再検証する（UI バグで不正指令が来ても state を壊さない: 拒否イベントを発行）。
- `SimEvent` = 同一 union。radio log・ストリップ状態・警告はすべてイベントから投影（snapshot diff で補完可能にするが、意味イベントは明示的に出す）。

## A4. Snapshot と購読

- engine は不変スナップショットを生成しない（コスト）。代わりに **version + read-only view** を公開: `sim.snapshot(): ReadonlyWorld` は getter ベースで live state を readonly 型で返す。UI/Renderer は tick 境界（version 変化）でのみ読み取る。
- React 側は version 変更時に useSyncExternalStore で再 render（高頻度 map 描画は React 経由しない）。
- Renderer は毎フレーム snapshot を読んでも良いが、書き込み API を持たない。

## A5. UI 層（React + Zustand）

- Zustand store: `selectedAircraftId, camera (viewport transform), panels, settings, timeScale` のみ。camera は render 側と共有する view state であり engine と無関係。
- ViewModel selector: snapshot → strip row / palette state を導出（純粋関数、テスト可能）。
- 指令発行: `sim.submit(cmd)` のみ。楽観的更新しない（応答はイベントで確定）。

## A6. Renderer インターフェース（2D/3D 共通契約）

```ts
interface Renderer {
  init(airport: AirportData, settings: RenderSettings): void;
  render(view: ReadonlyWorld, simTime: SimTime, camera: CameraState): void;
  resize(size: ViewportSize): void;
  pick(point: ScreenPoint): AircraftId | null;
  worldToScreen(p: WorldPos): ScreenPoint; screenToWorld(p: ScreenPoint): WorldPoint;
  setSettings(s: Partial<RenderSettings>): void;
  dispose(): void;
}
```

- Camera は `center(NM), zoom(px/NM), rotation` の view state。2D/3D で同じ意味論（world 座標系は ENU メートル、COORDINATE_SYSTEM.md）。
- 2D↔3D 切替時にゲーム時間・状態が失われない契約: Renderer は stateless（内部に game logic を持たない）。切替 = 新しい renderer に同一 snapshot を流す。E2E で検証（TEST_PLAN §B6）。

## A7. 音声層

- `RadioPresenter`: engine の comms イベント → TTS キュー（speechSynthesis）+ radio log ViewModel。
- 送信キューは「周波数単位で同時に 1 発話」を UI 側で強制（engine は通信の *意味* を決定的に処理し、音声のタイミングは表現）。

## A8. データ層

- zod スキーマ + loader: `loadAirport(json) → AirportData`（検証済み・正規化済み・index 付き）。失敗は throw（デフォルト補完禁止）。
- version フィールドで migration フックを置く。`source: observed|inferred` は必須（RESEARCH R5）。

## A9. セーブ/リプレイ（将来）

- リプレイ = `seed + scenarioId + command log (tickIndex, cmd)` のDeterministic replay。保存は Phase 8。
- セーブ = 同形式のログ + 中間チェックポイント（将来、engine state の JSON 化が可能であることを前提に snapshot を JSON-safe な構造に保つ: Map/クラスインスタンスを公開型に使わない）。

## A10. テスト可能性のための設計要件

- engine は `createSimulation({airport, fleet, scenario, seed})` で完結起動（headless）。
- 全状態機械 transition は純粋関数として単体テスト可能。
- property tests: 時間倍率不変性、frame rate 不変性、指令の冪等（同一指令再発行で経路リセットしない）、連続性（tick 間の位置差上限）。

## A11. リスクと対策

| リスク | 対策 |
|---|---|
| engine と UI の循環 import | ESLint boundaries + CI gate |
| snapshot getter の撕裂れ（tick 途中で読まれる） | render/UI は version gate。dev モードで assert |
| Canvas label 衝突が重い | 初期から label layout を separate module、perf bench |
| 決定性の環境差 | §A3.2 + cross-env golden |
| scope 膨張（5 席等） | profile フラグで段階有効化。MVP 完了条件を CI で固定 |

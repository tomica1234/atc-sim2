# ROADMAP — 開発ロードマップ（Phase 0 確定ドラフト）

版: v0.2（レビュー承認反映）。§31 の下書きを、依存関係・リスク分析で改訂したもの。各 Phase に「目的/実装範囲/成果物/依存/リスク/テスト項目/完了条件/次へ進む条件」を定義する（§31 要求）。

共通の完了条件: 該当テストが緑・docs 更新済み・main にデプロイ可能（Phase 5 以降は Pages 公開）。**各 Phase の中間でも動く状態を保つ**（feature flag で未完成機能を非表示可）。

---

## Phase 0 — 要求定義・技術設計（本フェーズ）

- 目的: 実装前に要件・設計・テスト計画を確定し、設計レビューで承認を得る。
- 成果物: docs/*（RESEARCH, REQUIREMENTS, GAME_DESIGN, TECH_STACK, ARCHITECTURE, SIMULATION_SPEC, COORDINATE_SYSTEM, FLIGHT_MODEL, AIRCRAFT_STATE_MACHINE, ATC_COMMAND_SPEC, AIRPORT_DATA_SPEC, GROUND_MOVEMENT_SPEC, RUNWAY_SPEC, SAFETY_SPEC, RADIO_SPEC, SCENARIO_SPEC, SCORING_SPEC, TEST_PLAN, UI_WIREFRAMES, ROADMAP）。
- 完了条件: ユーザーレビュー承認 + 未決事項（REQUIREMENTS §16, GAME_DESIGN G13）の解消。

## Phase 1 — シミュレーション基盤

- 目的: engine の骨格と決定性を確立。
- 範囲: project init（Vite/TS strict/vitest/playwright/ESLint boundaries）、units/math/clock/PRNG、AircraftState + physics（直進・旋回・加減速・上昇降下の最小）、headless runner、FAKE-DEMO airport のデータスキーマ + loader。
- 成果物: `npm run dev/test/build` 完備の repo、T-D1..D6, T-AD-1..3 相当の初期テスト。
- 依存: Phase 0 承認。**リスク**: TS7 と lint ツールの非対応（TECH_STACK T1 フォールバックで回避）。
- 完了条件: headless で「指令なしで航空機が fly profile に沿って動く」+ 決定性テスト緑。

## Phase 2 — 自律航空管制の基礎（飛行）

- 目的: 空中運用（SID/STAR/vector/gls/go-around）と lifecycle 機械。
- 範囲: flight state machines、guidance targets、heading/speed/altitude cmd、glideslope・flare・touchdown・landing roll・takeoff roll、ATC_COMMAND 空中系。
- 成果物: headless で「区域進入→着陸→滑走路離脱」「spot→離陸→SID→区域退出」の両通し。T-FM-*, T-CMD-*（空中系）。
- 依存: P1。**リスク**: 旋回・capture の境界条件（arc-following、decision point）→ fixture を先に書く。
- 完了条件: 無許可離着陸 invariant が scenario fuzz で破れない。

## Phase 3 — 空港と地上管制

- 目的: graph routing・地上運動・pushback/taxi/hold short/crossing。
- 範囲: GROUND_MOVEMENT 全項目、stands/pushback、ground cmds、FAKE-DEMO 完成版。
- 成果物: T-GM-* 緑。headless で full departure flow（spot→runway entry）。
- 依存: P2。**リスク**: 閉塞・デッドロック設計の過自動/不足自動 → G3 の表を先にテスト化する。
- 完了条件: full arrival flow（runway exit→stand）も緑。

## Phase 4 — 滑走路運用と安全系

- 目的: runway 3 層管理、safety 3 階層、go-around 統合、decision point。
- 範囲: RUNWAY_SPEC, SAFETY_SPEC（wake はデータのみ・無効）、T-RW-*, T-SF-*。
- 完了条件: mix traffic の headless シナリオが安全判定付きで完走。

## Phase 5 — MVP 完成（プレイアブル）

- 目的: ブラウザで 1 ステージが完結するゲーム。
- 範囲: Canvas 2D renderer（map + radar zoom）、React UI（strip/palette/radio log/上バー最小）、scenario 実行、scoring 最小、tutorial-gnd + mix-basic + **pattern-switch**（滑走路使用方向切替、REQUIREMENTS §16-2 ユーザー決定）の 3 シナリオ、E2E B1–B8。
- 完了条件: §30 の MVP 完了条件すべて + pattern-switch シナリオ完走 + E2E 緑 + Pages デプロイ（dev 版）。

## Phase 6 — 実在空港（RJOO）

- 目的: 伊丹のデータと 2 滑走路運用の検証。
- 範囲: RJOO data（observed/inferred）、parallel runway rules、runwayPattern。
- 完了条件: RJOO で mix シナリオが完走、data attribution 整備。

## Phase 7 — 管制席フル展開

- 目的: DEL/GND/TWR/DEP/APP + handoff + wake + 10 機種 + 無線 readback-error + controller AI。
- 完了条件: full profile でステージクリア設計が成立、T-RD-3, T-SF-5 緑。

## Phase 8 — 2D 版の仕上げ

- 天候最小（風・pattern 変更）、save/replay、scenario ツール、性能最適化、UI 改善。

## Phase 9 — 3D 基盤

- Three.js Renderer 実装、同一契約テスト（T-D* の renderer 独立を 3D で再実行）、2D/3D 切替 E2E。

## Phase 10 — 3D 仕上げ

- タワービュー・追跡カメラ・機体モデル・attitude/gear/flap・夜景灯光・day/night。

---

## 依存グラフと並列化

```
P1 → P2 → P3 ─┐
              ├→ P4 → P5 → P6 → P7 → P8
renderer (Canvas) は P2 から並列で骨格を作る（snapshot view 契約に依存）
UI shell は P3 から並列、E2E wiring は P5 で統合
docs 更新は各 Phase のDefinition of Done に含む
```

## リスク上位 3 と緩和

1. **scope 膨張**（5 席・天候が MVP に漏れる）→ profile flag と CI gate（MVP 完了条件テストを先に書く）。
2. **決定性の環境差** → T-D3 を P1 で即実行し、必要なら own math を早期導入。
3. **UI 負荷（label/strip 更新）** → renderer/ui の分離計測を P5 から常設。

## デプロイ方針

- main = dev（Pages: https://tomica1234.github.io/atc-sim2/ に dev バッジ表示）。release tag で本番化は Phase 5 以降任意。force push・既存履歴の破壊禁止（§32）。

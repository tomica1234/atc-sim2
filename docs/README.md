# docs — 設計文書インデックス（Phase 0）

作成順: RESEARCH → TECH_STACK → REQUIREMENTS → GAME_DESIGN → ARCHITECTURE → 各詳細仕様 → TEST_PLAN → ROADMAP。
**読む順序の推奨**: README(本) → REQUIREMENTS → ARCHITECTURE → COORDINATE_SYSTEM → SIMULATION_SPEC → FLIGHT_MODEL → AIRCRAFT_STATE_MACHINE → ATC_COMMAND_SPEC → (空港/地上/滑走路/安全/無線/シナリオ/スコア) → TEST_PLAN → ROADMAP。

| 文書 | 内容 | 状態 |
|---|---|---|
| RESEARCH.md | 事前調査（管制・運動性能・ゲームデザイン・技術・データソース）出典付き | v0.1、⚠要確認項目あり |
| TECH_STACK.md | 技術スタック比較と採用/不採用/再評価条件 | 確定（ユーザー承認済み決定反映） |
| REQUIREMENTS.md | 要求定義。ユーザー初期仕様への受け/改善/延期/却下を明示 | v0.1、§16 未決あり |
| GAME_DESIGN.md | コアループ・操作・ステージ・難度・チュートリアル | v0.1、G13 未決あり |
| ARCHITECTURE.md | engine/UI/render/data の分離、依存規則、決定性 | v0.1 |
| COORDINATE_SYSTEM.md | 単位系・座標系・高度/方角の契約（branded types） | v0.1 |
| SIMULATION_SPEC.md | tick ループ、world state、command/event、決定性プロトコル | v0.1 |
| FLIGHT_MODEL.md | 運動モデル（旋回・加減速・上昇降下・離着陸・地上） | v0.1 |
| AIRCRAFT_STATE_MACHINE.md | lifecycle/clearance/comms/guidance の独立機械 | v0.1 |
| ATC_COMMAND_SPEC.md | 指令 union、受理条件、拒否コード、phraseology | v0.1 |
| AIRPORT_DATA_SPEC.md | 空港 JSON スキーマ（source/observed タグ付き） | v0.1 |
| GROUND_MOVEMENT_SPEC.md | taxi graph・routing・地上交通規則 | v0.1 |
| RUNWAY_SPEC.md | 滑走路 3 層管理（占有/計画/許可） | v0.1 |
| SAFETY_SPEC.md | CAUTION/VIOLATION/FATAL、間隔表、正直さタグ | v0.1 |
| RADIO_SPEC.md | comms 決定的層と音声表現層 | v0.1 |
| SCENARIO_SPEC.md | 時刻表ステージ・spawn 規則・stage lifecycle・tutorialSteps | v0.1 |
| SCORING_SPEC.md | Safety40/Punctuality30/Efficiency20/Completion10 | v0.1 |
| UI_WIREFRAMES.md | レイアウト 2 案比較と採用（案 B） | v0.1、Phase5 前未決 2 件 |
| TEST_PLAN.md | 層別テスト・決定性 property・E2E・perf。T-* ID 索引 | v0.1 |
| ROADMAP.md | Phase 0–10 の目的/範囲/完了条件/リスク | v0.1（レビュー後確定） |
| DEVELOPMENT_PROCESS.md | Git 運用・DoD・バグ対応プロトコル・CI | v0.1 |

## 設計レビューで決めるべき未決事項の所在

- REQUIREMENTS §16（機体数の段階導入 / pattern 変更の MVP 除外 / save-load の位相）
- GAME_DESIGN G13（heading UI、line up and wait 使用、wake 有効化時期）
- UI_WIREFRAMES 末尾（strip ソート既定、高度表示 FL 境界）
- RESEARCH R6（一次資料の追加調査項目）

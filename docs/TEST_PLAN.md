# TEST_PLAN — テスト計画（Phase 0）

版: v0.1。テスト ID は各仕様書の T-* と相互参照する。方針: **バグ隠しのための成功演出をしない**（§26）。異常状態は明示的 fixture で再現する。

---

## P0. レイヤーと実行環境

| レイヤー | ツール | 実行 |
|---|---|---|
| unit / transition tables | vitest | Node |
| headless sim（統合・決定性・property） | vitest + fast-check | Node |
| golden regression | vitest fixture (sha256) | Node + CI |
| browser E2E | playwright | Chromium (+ Firefox 週次) |
| perf bench | tools/bench（vitest bench） | Node / CI nightly |

実行環境記録: Node v24.19.0, pnpm 10.12.1, Linux（dev）。CI: node 24 LTS。環境はテスト出力にヘッダとして自動記録する。

## D. 決定性・物理の契約テスト（§28 対応）

- T-D1 **frame rate 不変**: advance(1/60)×N と advance(0.25)×M で同一 tick 数 → 同一 state hash。
- T-D2 **時間倍率不変**: x1/x3/x10 の最終 hash 一致（同じ入力コマンド列）。
- T-D3 **cross-env golden**: Node と browser context（playwright 内 vitest-like harness）で同一 scenario の digest 一致。超越関数差が出たら own math へ切替の判定根拠（SIM A3.2）。
- T-D4 property: 全 tick |Δpos| ≤ vmax·dt、|Δhdg| ≤ rateMax·dt、|Δtas| ≤ aMax·dt（連続性）。
- T-D5 property: 指令冪等（同一 cmd 二重発行で target・route 不変）。
- T-D6 aircraft count conservation（spawn = completed + left + active）。

## S. シミュレーション契約

- T-S1 tick 内順序の固定スナップショット（サブシステム呼び出し順の instrumentation digest）。
- T-S2 command intake: 不正指令は state を変えない + reject event。
- T-S3 pause = advance なしで状態不変、render は動く（E2E で確認）。
- T-S4 despawn は論理のみ。camera culling と無関係（render test: zoom out/in で機が消えない）。

## 仕様書別テスト（本書では索引のみ）

- FLIGHT_MODEL: T-FM-1..6
- STATE MACHINE: 全機械の遷移表スナップショット + 網羅 reject
- ATC_COMMAND: T-CMD-1..4（無許可離着陸 invariant を scenario fuzz に常時監視として組み込み）
- AIRPORT_DATA: T-AD-1..3
- GROUND: T-GM-1..5
- RUNWAY: T-RW-1..4
- SAFETY: T-SF-1..5
- RADIO: T-RD-1..4
- SCENARIO: T-SC-1..4
- SCORING: T-SCOR-1..3

## B. browser E2E（§27.6）

- B1 起動・ステージ選択・チュートリアル step1 完了まで。
- B2 pushback→taxi→lineup→takeoff のフル操作（音声 off）。
- B3 arrival: approach→landing→roll→exit→stand。decision point go-around fixture。
- B4 ズーム/パン/picking、選択同期（map↔strip）。
- B5 pause/x1..x10 切替が動作し、x10 で UI が固まらない（frame time 測定つき）。
- B6 Renderer 契約: view profile 切替（将来 2D map/radar 切替）で sim state 不変。
- B7 console error / pageerror = 0、リソース 404 なし。
- B8 GitHub Pages ビルドの smoke（Actions の preview artifact に対して実行）。

## P. パフォーマンス（§29）

- bench: 30 機・30 分シナリオの headless 実時間比（目標 ≥20x）、sim step p99 < 2ms。
- render bench: 60fps 維持（100 機、label layout 含む）を tools/bench の canvas headless（node-canvas 不可なら playwright trace + frame timing）で測定。負荷は sim/render/ui に分離計測。
- メモリ: 2h 相当の long-run で active object 数・イベント buffer が上限内で安定（heap snapshot diff）。

## R. レグレーション方針

- golden ファイル変更は PR で差分提示 + 設計レビュー必須（意図しない変更なら merge 禁止）。
- §28 の各禁止事項 → 対応テスト ID のマトリクスを docs/TRACEABILITY.md に維持（Phase 1 で作成、以後コード変更時に更新）。

## F. フラキー対策

- seed 固定・時刻注入・非決定 API を core で使わないことで flaky を設計で排除。E2E は animation より state event を待つ（sleep 禁止）。

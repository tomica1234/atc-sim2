# TECH_STACK — 技術スタック比較と選定（Phase 0）

確定日: 2026-12-04。ユーザー確認済みの決定を反映:
- **TypeScript strict + Vite + React（最初から採用）+ Zustand（UI 状態のみ）+ Canvas 2D 自社レンダラ**
- シミュレーションエンジンは依存ゼロの純粋 TS（DOM/Canvas/React/音声非依存）
- 3D は将来 Three.js（Phase 9 まで導入しない）

各項目について「採用 / 不採用 / 再評価条件」を記録する。バージョンは 2026-12-04 の npm registry 実測（RESEARCH §R4.5）。

---

## T1. 言語: TypeScript（strict）— 採用

| 候補 | 判定 | 理由 |
|---|---|---|
| **TypeScript** | **採用** | 物理量の取り違え防止に branded type / ユニット型が最も効く。AI コーディングエージェントとの相性も良く、テストと型の両輪で設計誤りを機械的に検出できる |
| JavaScript | 不採用 | 単位系の区別（kt vs px/s など）が実行時まで発見できない。§28 の制約を型で強制できない |
| Rust + WASM | 不採用（将来再評価） | 30〜100 機のシミュレーションにネイティブ速度は過剰。ビルド・テスト・チーム習熟のコストが高い。headless Node テストの容易さが TS の方が有利 |

**strict 設定**: `strict: true` に加え `noUncheckedIndexedAccess`, `exactOptionalPropertyTypes`, `noImplicitOverride`, `isolatedModules`。
**ユニット型**: `type Knots = number & {readonly __unit: "kt"}` 等の branded primitive を `src/core/units/` に定義し、境界（データ JSON → engine）でのみ変換関数を通す。詳細は COORDINATE_SYSTEM.md / SIMULATION_SPEC.md。

**バージョン方針**: コンパイラは typescript@7.x（Go ネイティブ、10x 高速）。ただし typescript-eslint など programmatic API 依存ツールが未対応の可能性がある（RESEARCH R4.5 ⚠）。**実務フォールバック**: lint が TS7 非対応なら `typescript@6` を devDependencies に固定し、tsc は 7 を使う二重構成を許容する。採用時に CI で検証して記録する。

> **適用済み（Phase 1, 2026-12）**: 実測で typescript-eslint が TS 7.0 非対応（issue #10940）。上記フォールバックをそのまま実施した。
> - ルート devDependencies: `typescript@^6.0.3`（tsc と typescript-eslint の共有解決版）
> - 高速型チェック: `@typescript/native-preview@7.0.0-dev.*`（バイナリ名 `tsgo`）を `pnpm run typecheck` として全 gate に使用
> - 効果: ESLint strictTypeChecked は TS6 パーサで動作、`tsgo` は TS7 コードパスで検査。両方 CI/ローカルで緑。
> - typescript-eslint の TS7 サポートが出たら `typescript@7` へ単一化して `tsgo` を外す（T12 再評価トリガー）。

## T2. UI フレームワーク: React — 採用（ユーザー決定）

| 候補 | 判定 | 理由 |
|---|---|---|
| **React 19** | **採用** | ユーザーが最初からの採用を選択。フライトストリップ・指令パレット・複数面板のような「高頻度で部分更新されるリスト UI」に组件モデルが合う。エコシステム（a11y, windowing）が最も厚い |
| Svelte 5 | 不採用 | 単体では同等の適性があるが、ユーザー決定に反する。将来再評価可 |
| Vue | 不採用 | 同上 |
| Vanilla TS | 不採用 | 当初案（MVP で UI 固定）だったが、左ペネル・指令パレット・ログ等の状態駆動 UI が多い本ゲームでは手書き DOM 管理の負債が大きい |

**重要な境界**: React は **シミュレーション状態を所有しない**。engine の snapshot を購読して view model を作る薄い購読層のみ（ARCHITECTURE §5）。60fps の map 描画は React を経由せず Canvas レンダラ直接。

## T3. ビルド: Vite — 採用

- vite@8（Rolldown 統合、安定）。静的ホスティング（GitHub Pages）に `base` 設定で対応。
- Node 24 LTS（実機 v24.19.0 確認済み）+ **pnpm**（10.12.1 導入済み。workspace・lockfile の堅牢性で npm より優先）。
- engine は pure TS なので `vite build` とは独立に `tsc` + Node で直接テスト可能（headless run）。

## T4. 2D レンダリング: Canvas 2D（自社）— 採用

比較（RESEARCH R4.1 の要約）:

| 候補 | 30〜100 機 | ラベル/地図 | 将来 3D との共有 | コスト | 判定 |
|---|---|---|---|---|---|
| **Canvas 2D** | 60fps 可（背景オフスクリーンキャッシュ + スプライトプリレンダー前提） | 最も素直 | 不可（Three.js は別実装） | 最低 | **採用** |
| PixiJS/WebGL | 過剰性能 | 中 | 不可 | 依存追加・学習 | 1000 機規模になったら再評価 |
| Phaser | ゲームロジック込みのフレームワークで engine と重複 | — | 不可 | 高 | 不採用 |
| SVG | ノード数増で不利、ラベル衝突制御も自前 | 低 | 不可 | 中 | 不採用 |
| Three.js ortho で 2D 兼用 | 可能だが label/camera 管理が 3D 前提 | — | 共有可 | 初期コスト高 | **不採用（将来 3D 側のみ）** |

**決定理由**: 「2D を先に完成させる」ことが MVP の完了条件であり、共通 3D 基盤の先行導入は初期負担を過大にする。代わりに **Renderer インターフェース（初期化/snapshot 描画/camara/選択/座標変換）を先に定義**し、Canvas 実装と将来の Three.js 実装が同じインターフェースを満たす設計とする（ARCHITECTURE §6、§27.7 の同一 seed 同一結果テストで担保）。

## T5. 3D（将来）: Three.js — 延期採用（Phase 9）

- three@0.187。React Three Fiber は「UI としての 3D」には便利だが、カメラ・選択・座標変換を Renderer インターフェース側で制御したいのでバニラ Three.js を想定。
- glTF/GLB を機体モデル形式として前提（データスキーマに `modelId` の余地のみ確保、実装は Phase 9）。
- Babylon/Unity/WebGPU: 不採用・再評価保留。WebGPU は PixiJS/WebGL 再評価と同時期。

## T6. シミュレーションエンジン: 自社 — 採用

- 汎用物理エンジン（Rapier, matter.js 等）は **不採用**。理由: 必要なモデルは「経路追従 + 性能表 + 状態機械」であり、剛体ダイナミクスではない。衝突応答・接触ソルバーは不要で、むしろ誤動作源になる。
- engine は npm 依存ゼロ（標準ライブラリのみ）の pure TS パッケージ `src/core/`。Node でも browser でも同一コードで走る。決定性要件は SIMULATION_SPEC §D（fixed timestep, seeded PRNG, 注入 clock, 超越関数の扱い）。

## T7. 状態管理: Zustand — 採用（UI のみ）

- zustand@5。UI 選択状態・パネル設定・カメラ等の **UI 状態のみ**所有。
- Redux Toolkit 不採用: boilerplate が過剰。engine snapshot の購読には向かない。
- 自社 event-driven のみ: engine 側はそれで実装するが、React バインディングを自前で持つコストより Zustand + selector が妥当。
- **原則**: `store = { uiState, viewModels }`。`aircraft`, `clearance`, `runway occupancy` は engine の read-only snapshot から投影し、store に複製しない（一重管理）。

## T8. 状態機械: discriminated unions + 軽量 transition table — 採用

- XState 不採用（初期）: 機体ライフサイクル・管制許可・通信は **複数の独立した小さな機械**であり、XState の視覚化・可視化ツールが不要。バンドルサイズと学習コストに見合わない。
- 実装方針: 各機械は `type` フィールド付き union + 純粋な `transition(state, event) -> state'` 関数 + エントリ/出口アクション表。遷移表はデータ（JSON）ではなく TS コードだが、**全遷移を列挙したテスト**で網羅する（AIRCRAFT_STATE_MACHINE.md）。
- 再評価条件: 機械が 8 を超え、cross-machine の複合状態バグが再現テストで 3 件以上出た時点で XState 導入を検討。

## T9. 無線音声: Web Speech API — 採用（フォールバック必須）

- speechSynthesis + SpeechSynthesisUtterance。voice は `en-US`/`en-GB` を選別し、機体・管制で pitch/rate を変える。
- **ゲームロジックは発話完了に依存しない**（command 確定 = engine イベント、音声は表現層）。発話キューは radio log と同一のイベントストリームから駆動。
- 不可環境（voice なし、非対応ブラウザ）では radio log テキストのみで完全動作。E2E テストは音声を無効化して実行する。
- プリ生成音声・ローカル TTS・外部 API: 不採用（RESEARCH R4.2）。

## T10. データ管理: JSON + zod — 採用

- `data/airports/*.json`, `data/fleet/*.json`, `data/scenarios/*.json` を version フィールド付きスキーマで管理。ロード時に zod@4 で検証し、失敗時は明示的エラー（黙って補完しない）。
- IndexedDB 不採用（初期）: セーブは localStorage にスナップショット+入力イベントログ（replay 形式）を想定。データ量は小さい。再評価: リプレイ保存が本格化したら IndexedDB。
- JSON Schema でなく zod を選ぶ理由: TS 型とスキーマを一箇所で定義できる（`z.infer`）。

## T11. テスト・開発環境 — 採用

| ツール | 用途 |
|---|---|
| vitest@5 | 単体・統合・headless シミュレーションテスト（Node 実行、golden 決定性ハッシュ） |
| playwright@1.65 | ブラウザ E2E（起動→選択→指令→ステージ終了、console error ゼロ、GitHub Pages ビルド検証） |
| typescript-eslint + prettier | lint/format。TS7 非対応時のフォールバックは T1 参照 |
| GitHub Actions | CI: typecheck → lint → vitest → build → Pages デploy（dev 版と本番を分離 branch/pages で区別） |

- fast-check（property-based）: **採用**。決定性・単調性（時間倍率不変性、連続性）のプロパティテストに有効。
- 実行環境の記録: Node v24.19.0 / pnpm 10.12.1 / Linux。CI は node 24 LTS。

---

## T12. 採用しなかったものの一覧と再評価トリガー

| 候補 | 不採用理由 | 再評価トリガー |
|---|---|---|
| Rust/WASM | 規模過剰 | headless 実行が CI で 60s を超えた |
| PixiJS/WebGL | 100 機で Canvas2D 十分 | 総スプライト 500+、label 動的レイアウト負荷計測で 16ms 超過 |
| Phaser | engine と役割重複 | — |
| Three.js を 2D 兼用 | 初期負担 | Phase 9 で Renderer 実装時に共通化コストを再評価 |
| XState | 機械が小さく独立 | 機械数 8+ / 複合バグ 3 件+ |
| Redux Toolkit | 過剰 | — |
| Svelte/Vue | ユーザー決定（React） | 保守負債が顕在化した場合のみ |
| 外部 TTS API | paid API 禁止 | — |
| IndexedDB | データ小 | リプレイ保存の本格化 |

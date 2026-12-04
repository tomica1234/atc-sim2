# SCORING_SPEC — スコアリング仕様（Phase 0）

版: v0.1。§21 の方針（安全最優先・妥当な待機/復行を不必要に減点しない）を数式で定義する。全項目は engine イベントから再現可能に計算する（UI で水増ししない）。

---

## K1. 総合 100 点 = Safety 40 + Punctuality 30 + Efficiency 20 + Completion 10

### Safety（40）
- `start 40`、`−5 × violation`（caution は減点なし）、`−10 × runway incursion`、fatal は即 stage failed（総合表示は安全評価 0）。
- 妥当な go-around / holding は減点しない（§21）。go-around を「発生回数」で減点しない。無意味な復行（decision point 通過後に許可があったのに复行など）は violation として拾う。

### Punctuality（30）
- movement ごとの遅延: departure = `actualTakeoff − schedTime`、arrival = `actualStandArrival − schedTime`。
- スコア = Σ per-movement score（delay ≤ 2min: 満点 / 線形減衰 / ≥15min: 0）。平均ではなく **per-flight 加重**（大型機・長距離は重み 1.2 — 将来、MVP は等重み）。
- stage timeout の未処理機は punctuality に含めず completion で扱う。

### Efficiency（20）
- ペナルティのみ: `ground taxi time` が plan 経路の理想時間 + margin を超過 → 超過分に比例減点。`airborne holding/vectoring detour`（direct path との実距離差）に比例減点。
- runway utilization（離着間隔の詰まり具合）は表示指標のみ、MVP では点数に入れない（測定だけ行う）。
- **設計注意**: 安全確保のための vector/round は detour に計上されるが、detour ペナルティは小さい係数に抑える（Safety > Efficiency の順序を実数で担保: 1 violation = 5pt vs detour 上限 20pt の合計より小さい単位にする）。

### Completion（10）
- `10 × processed / planned`。left-area は processed に含む（境界外へ正しく送出された場合）。unknown 消滅は bug（T-SC-2）だが、起きたら failed。

## K2. 終了画面レポート（§21 対応）

総合評価・Safety/Punctuality 内訳・処理数・平均/最大遅延・violation/go-around 数・インシデント時系列チャート・改善ポイント（自動生成: top-3 ペナルティ要因をイベントから抽出）。

## K3. データ契約

- scoring は `ScoringView` を engine が保持し、tick で更新（tally とは別に per-movement metrics: taxiTime, detourM, delaySec）。
- 全数値は scenario replay から再現可能（replay = seed + cmd log）。

## K4. difficulty との関係

- スコア基準（閾値・重み）は difficulty で変えない。交通量・集中が異なるだけで同じ尺度で比較できる（§22 の物理不変と同じ思想）。

## K5. テスト

- T-SCOR-1: 妥当な holding/go-around が safety 減点にならない fixture。
- T-SCOR-2: violation が必ず net で不利（危険操作が高スコアにならない単調性テスト）。
- T-SCOR-3: delay 計算の境界値（2min/15min）の unit。

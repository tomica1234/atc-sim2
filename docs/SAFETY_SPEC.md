# SAFETY_SPEC — 安全仕様（Phase 0）

版: v0.1。原則: **lifecycle / GuidanceMode / flight mode を一切参照せず、位置・速度・寸法のみで判定する**（§28「特定 flight mode を無条件に安全チェックから除外しない」）。判定は全航空機が常に受ける。

---

## S1. 3 階層

| 階層 | 定義 | engine 効果 | UI/音声 |
|---|---|---|---|
| CAUTION（予測） | 現在の目標・経路の **線形+計画投影** で将来 interval が閾値を下回る予測 | `safety.caution` イベント、alert view に載せる。ペナルティなし | amber 表示 + 注意音 |
| VIOLATION（実測超過） | 実際の間隔が minimum を下回った瞬間 | `safety.violation`、tally 加算、減点（SCORING_SPEC） | red 表示 + ログ |
| FATAL（接触） | OBB/球の物理重なり（地上・空中） | `gameOver = collision` | GAME OVER 画面 |

- 予測と実測は区別し、**予測を violation にしない**。CAUTION は解消すると消える（active alerts list）。
- 「危険な操作を高スコアにしない」: VIOLATION は必ず減点。CAUTION は中立。安全のための待機・復行は減点対象外（SCORING_SPEC で定義する「妥当な遅延」と区別不能なペナルティを作らない）。

## S2. 空中間隔（air separation）

- 水平: `dHoriz < minSepH(pair)` かつ高度差 `< minSepV` → violation。
- 初期 baseline（game-simplified、データで調整可能）: terminal 内 radar separation **3 NM / 1000ft**（RESEARCH R1.8）、enroute は MVP の区域が小さいため同値。
- wake turbulence（Phase 7 で有効化）: ICAO Doc 4444 §8.7.3 の距離表を `wakeSeparationTable` データとして実装（source: observed、RESEARCH R1.7）。適用条件（同一滑走路 / 760m 未満平行 / 直後飛行）は airport data から導出。

## S3. 地上安全

- 地上機同士の OBB 近接: `dObb < dWarn(type)` → CAUTION、`dObb ≤ 0（重なり）` → FATAL。
- gapControl（GROUND G2）は衝突を避ける自動停止だが、**player の指令が矛盾した場合（例: 対向許可）に自動で解決しない**。警告と停止のみ。

## S4. 滑走路安全

- incursion: 未許可の機体が strip に進入 → `runway.incursion`（VIOLATION）。
- runway conflict: 同一 strip の同時占有（takeoff roll 中の離陸機 vs 進入機など）→ FATAL 判定は物理重なり。近接予測（landing plan と occupied の矛盾）→ CAUTION/VIOLATION。
- 「無許可の離陸・着陸」は lifecycle が起こさないが、**起きたら bug**なので invariant test で守る（T-RW-3）。

## S5. 予測器（conflict prediction）

- MVP: 各機の「指令済み目標に沿った線形投影 + 経路計画（route/SID/STAR/gls）」の複合で 0–120s を sampled projection。
- 出力: pair × time-to-conflict × severity。UI は予測パス表示に使用。判定は CAUTION のみ。
- 将来: plan-aware 化（A3.1 の順序では safety step で projection cache を再利用）。

## S6. 閾値データと正直さ

- `safety-config.json` に全閾値を集約し、各項に `basis: "icao" | "faa" | "game-simplified"` を付ける。UI の設定画面・docs に同じ basis を表示（現実基準とゲーム簡略化の区別、§1/§4）。
- 間隔は difficulty で変えない（物理・安全 baseline は一定）。wake の on/off だけ difficulty スイッチ（MVP: wake off、CAUTION 警告のみ表示可）。

## S7. tally と scoring 接続

- `tally = { caution, violation, fatal }`（単調カウント）+ active alerts。
- SCORING は safety score を「violation 数・fatal・重大パターン（滑走路侵入、無復行）」から算出。詳細は SCORING_SPEC.md §2。

## S8. テスト

- T-SF-1: mode 非依存 — taxi 中の機と landing roll 中の機も同じ判定コード経路（unit で「lifecycle を読むな」を grep/lint + mutation test）。
- T-SF-2: CAUTION は消える（解消後 active list から除去、tally 不変）。
- T-SF-3: VIOLATION は tally+・スコア−。CAUTION のみなら減点なし。
- T-SF-4: FATAL で gameOver、以後 tick で物理が進行しない（stop contract）。
- T-SF-5: wake table の ICAO 値 fixture（有効化時）。

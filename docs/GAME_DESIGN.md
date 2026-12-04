# GAME_DESIGN — ゲームデザイン（Phase 0）

版: v0.2（レビュー承認反映）。前提: REQUIREMENTS.md の MVP 確定（GND+TWR+APP 統合卓、DEL/DEP 自動、架空単滑走路空港、5–10 機ステージ）。

---

## G1. コアループ

```
観察（map / ストリップ / radio）
→ 判断（予測・順序付け）
→ 指令（許可・経路・高度・速度）
→ 航空機の自律実行（readback → 実行）
→ 結果観察 → 次の判断
```

- プレイヤーの意思決定単位は「1 機への 1 指令」ではなく「時間軸上の順序付け」。UI はこれを支援する（待機要求の可視化、予測パス）。
- 失敗は即ゲームオーバーにしない。FATAL（接触）のみ終了、VIOLATION/CAUTION はペナルティ・警告。

## G2. プレイヤー操作（MVP）

| 操作 | 入力 | engine イベント |
|---|---|---|
| 航空機選択 | map クリック / ストリップクリック | `ui.select` |
| IFR 許可への応答 | （DEL 自動、要操作なし） | — |
| プッシュバック承認 | パレットボタン | `cmd.pushback.approve/deny` |
| タキシング許可 + 経路 | ボタン + 経路候補選択（最短/回避/経由） | `cmd.taxi.grant {routeId}` |
| 滑走路横断許可 | ボタン | `cmd.crossing.grant` |
| hold short 解除 / line up | ボタン | `cmd.holdshort.release`, `cmd.lineup` |
| 離陸許可 | ボタン | `cmd.takeoff.clearance` |
| 進入許可 | パレット（ILS/visual） | `cmd.approach.clearance {runway, procedure}` |
| 着陸許可 | ボタン | `cmd.landing.clearance` |
| 復行指示 | ボタン | `cmd.goaround` |
| ベクトル指令（heading） | パレット数値/ダイヤル | `cmd.heading.assign {deg}` |
| 速度指令 | パレット数値 | `cmd.speed.assign {kt}` |
| 高度指令 | パレット数値 | `cmd.altitude.assign {ft}` |
| ホールディング指示 | MVP は round ベクトルで代替（holding 自体は Phase 7） | — |

- **指令の正当性**: 現在状態で受理できない指令はボタンが無効化され、理由がホバー表示される（例: 「line up 済みでない」）。無効な指令を無理に押すと拒否理由が radio log に残る。
- キーボードショートカット: 選択 = Tab / 数値系 = 直接入力 + Enter / 許可系 = F1–F6（リマップ可）。マウス中心だが左手操作で負荷を下げる。

## G3. 航空機の自律挙動（プレイヤーが触らない部分）

- centerline 追従・先行機追従・安全停止（自動、ただし閉塞・対向衝突は警告のみで解決しない）。
- SID/STAR の経路飛行、glideslope 追従、性能制限内での加速・上昇。
- 復行: missed approach プロシージャを自律飛行 → APP 領域で re-entry を待ち、新的な進入許可を要求する。
- 未許可の離陸・着陸はしない。着陸許可なしで決定点（glideslope intercept から threshold までの固定判定点）を通過すると復行。

## G4. 管制卓 profile と進行（MVP → Phase 7）

- MVP: `profile = "consolidated"` — GND/TWR/APP の全指令が 1 卓で可能。周波数切替なし。radio log にのみ「GND/TWR/APP」の発話種別を表示し、学習を支援する。
- Phase 7: `profile = "full"` — 5 席 + handoff。UI は control switch（DEL/GND/TWR/DEP/APP）を追加。engine の許可体系・イベントは同一。
- 自動化レベル設定（difficulty と連動）: `auto.approachSequencing`（進入順序の自動提案）、`auto.depGuidance`（MVP で ON）。

## G5. ステージとシナリオ

- ステージ = シナリオ JSON（開始/終了時刻、運航計画、天候固定、クリア条件）。
- クリア条件: 全機の完全処理（係留完了 or 区域退出）が理想。時間切れ時は「完了率・安全・定時性」で評価し、未処理機は go-around 継続→場外離脱などの明示的処理を行う（消滅事故にしない）。
- MVP シナリオ: `tutorial-gnd`（地上のみ）、`mix-basic`（5–10 機 mix）の 2 本。

## G6. 警告とペナルティ体系

| 階層 | 例 | 効果 |
|---|---|---|
| CAUTION | 予測間隔接近、滑走路侵入予兆、閉塞形成 | 表示・音声注意。減点なし |
| VIOLATION | 管制間隔超過、wake 間隔不足、無許可進入の未復行 | 減点 + ログ。繰り返すと安全評価低下 |
| FATAL | 航空機間接触（地上/空中）、滑走路衝突 | ゲームオーバー（ステージ失敗） |

- **安全優先原則**: 間隔を守るための待機・復行は減点しない。過剰な遠回りは効率ペナルティのみ。
- ペナルティ数式は SCORING_SPEC.md で定義（本稿では階層のみ）。

## G7. 難度設計（§22 準拠）

| レベル | 交通量 | 席 | 自動化 | 備考 |
|---|---|---|---|---|
| Tutorial | 3–5 機、交互 | 統合 | 全自動補助 ON | 段階解禁（G9） |
| Easy | 8–12 機 | 統合 | sequencing 提案 ON | |
| Normal | 15–20 機 / 30 分 | 統合 | OFF | 目標レンジ |
| Hard | 25+ 機、集中時間帯 | Phase 7 で席分離 | OFF | wake 有効 |

物理パラメータは難度で変えない。

## G8. スコア（概要、詳細 SCORING_SPEC）

- Safety（0–40）/ Punctuality（0–30）/ Efficiency（0–20）/ Completion（0–10）。
- 終了画面: 総合・内訳・時系列インシデント・改善ポイント（§21 の一覧に対応する UI を Phase 5 で実装）。

## G9. チュートリアル（データ駆動）

- シナリオ `tutorialSteps`: 段階で指令種別を解禁（1: pushback/taxi → 2: hold short/line up/takeoff → 3: approach/landing → 4: heading/speed）。
- 各 step は「目標」（例: JAL101 を滑走路へ送出）と成功条件を持つ。engine は scenario の goal イベントで判定する（special case コードを作らない）。

## G10. UI ワイヤフレーム方針（詳細 docs/UI_WIREFRAMES.md）

- 案 A「マップ中心」: map が画面 70%、ストリップは折りたたみ。→ 混雑時の発見性能に難。
- 案 B「ストリップ+指令中心」（MVP 採用）: 左 280px ストリップ / 中央 map / 右 320px 指令パレット / 下部 radio log。 aviation 管制ゲームの標準的レイアウト。
- 選択同期・ラベル衝突回避・色以外区別・警告重要度差は §23 の設計メモに従う。

## G11. サウンド/無線のゲーム的役割

- 無線は演出ではなく **情報チャネル**: readback で指令の反映が確認できる。聞き直し（readback error）は低確率イベントで、難易度 Hard で有効化。
- マスターボリューム/mute、voice 選択（管制=1 種、航空会社 voice は将来）。MVP では音声 OFF でも全情報が見える（radio log）。

## G12. プレイ時間・セッション設計

- 1 ステージ 15–30 分、pause/xN で学習時に巻き戻しなしで調整可能。
- セーブ/ロードは MVP なし（Phase 8）。ステージは短時間で完結する設計を保証する（= 完了条件の交通量上限）。

## G13. 決定事項（2026-12-04 ユーザー承認済み）

1. heading 指令 UI: ダイヤル（30° step + fine ±5°）既定 + 数値直接入力併設。E2E で操作時間比較して微調整可。
2. **line up and wait は MVP で使用する**（単滑走路 mix 運用の中核）。hold short との交互運用順序は RUNWAY_SPEC の計画層で担保。
3. **wake turbulence 判定の有効化は Phase 7**。MVP は CAUTION 警告のみ表示、データ表のみ先行実装。
4. （追加）滑走路使用パターン変更シナリオ（`pattern-switch`）を MVP シナリオに追加（REQUIREMENTS §16-2）。


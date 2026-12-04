# ATC_COMMAND_SPEC — 管制指令仕様（Phase 0）

版: v0.1。全 Command は discriminated union・直列化不可な意味単位・readback を伴う許可系と即時系に分類される。UI palette のボタン集合はこの union から生成する（手書き UI と仕様の二重管理を避ける）。

---

## Q0. 共通契約

```ts
type Command = { id: CommandId; tick: SimTime; } & ( ...variants )
validate(world, cmd) → { ok: true } | { ok: false; reason: RejectCode }
```

- `RejectCode` は日本語 UI 文言に map される（例: `NOT_ESTABLISHED` → 「ILS に捕捉していません」）。game logic は code で分岐し、**翻訳で壊れない**（§28）。
- readback を伴う指令は Clearance machine の granted を経由して反映。即時系（heading/speed/altitude）も comms tx は発生するが target 反映は受理時（readback 失敗再送は Hard のみ、M5 参照）。

## Q1. 許可系（clearance-gated）

| cmd | 意味 | 前提（validate） | 効果 |
|---|---|---|---|
| `pushback.approve/reject` | プッシュバック承認/拒否 | lifecycle awaiting-pushback | pushing-back 開始 |
| `taxi.grant {routeId}` | タキシング許可 + 経路 | pushback complete or at-stand(dep after IFR) / route が graph で valid、conflict-free である必要はない（閉塞は警告） | taxiing(routeId) |
| `taxi.hold` / `taxi.resume` | 移動停止/再開 | taxiing | hold-at(node) |
| `crossing.grant {rwy}` | 滑走路横断許可 | route に rwy crossing 含む、runway permit | crossing 進行許可 |
| `holdshort.release {toNode}` | 待機位置から進入（進入は cross/lineup の前段） | holding-short | lining-up / entering |
| `lineup {rwy}` | line up and wait | holding-short or released、runway available | line-up-complete |
| `takeoff.clearance {rwy}` | 離陸許可 | lined-up, runway clear（物理+計画） | takeoff-roll |
| `approach.clearance {rwy, procedure}` | 進入許可（ILS/visual/RNAV） | descending or vectoring、procedure が airport data に存在 | approach-cleared → final 誘導 |
| `landing.clearance {rwy}` | 着陸許可 | established-on-gls（or visual）、runway clear | cleared-to-landing |
| `goaround` | 復行指示 | arrival final states | missed-climb |

## Q2. 即時系（vector/target）

| cmd | 意味 | 制約 |
|---|---|---|
| `heading.assign {degTrue}` | 方角指令 | established-on-gls では拒否。terminal bank/rate 内 |
| `speed.assign {kt}` | 対気速度指令 | final（5NM 内相当）では FA 実務準拠で不可 → 設計: glideslope capture 後は拒否。下限は機種 stall マージン |
| `altitude.assign {ftMsl or agl}` | 高度指令 | SID initial-climb 中は lower limit ≥ 勾配維持値 |
| `altitude.stop` | 現在高度保持 | — |
| `direct.fix {fixId}` | 指定点直進 | vectoring のみ |

## Q3. 情報系（状態を変えない）

- `info.wind`, `info.runway-in-use`, `pilot.request.*`（要求は pilot → controller の engine イベント。プレイヤーは要求への応答のみ行う）。

## Q4. 手続データとの接続

- `approach.clearance.procedure` は airport data の `procedures.approaches[]` id を参照（ILS rwy / RNAV / visual）。SID/STAR は scenario 計画に紐付き、プレイヤー変更は Phase 7（route change cmd を予約のみ定義）。
- 経路候補 `routeId` は routing が生成した candidate の id。`taxi.grant` は candidate を凍結して route にコピー（以後の再探索で勝手に変わらない — 「指令で path が reset されない」契約）。

## Q5. handoff / 席（Phase 7）

- `handoff.accept/transfer {toPosition}` — MVP の統合卓では無効。engine 側は controller assignment を常に持つ（統合 = 単一 position id）。UI は Phase 7 で有効化。

## Q6. 拒否コード一覧（抜粋・固定 enum）

`NOT_AWAITING, NO_CLEARANCE_IFR, RUNWAY_BLOCKED, RUNWAY_IN_USE_FUTURE, NOT_LINEUP, NOT_ESTABLISHED, PROCEDURE_UNKNOWN, ROUTE_INVALID, AIRCRAFT_STATE_MISMATCH, OUTSIDE_POSITION_SCOPE, TOO_LOW_FOR_CLIMB_GRADIENT, SPEED_NOT_ALLOWED_PHASE`

## Q7. 無線文句（phraseology）と日本語訳

- engine は **意味**のみ持つ。表示文言は phraseology table（データ）: `cmd → en radio text template + ja display text`。readback 文言も同表。
- 英語文例（初期）: "Tokyo Tower, JAL101, cleared to land runway 32L" — RJOO では "Osaka Tower"。MVP は空港 data の `callsigns.tower/ground/approach` から生成。

## Q8. テスト対応

- T-CMD-1: 全 cmd の受理/拒否マトリクス（lifecycle state × cmd）。
- T-CMD-2: 未許可離陸・未許可着陸が起きないこと（scenario 自動進行テストで invariant 監視）。
- T-CMD-3: 同一指令再発行の冪等（target 不変、path 非リセット）。
- T-CMD-4: phraseology table の key 網羅（cmd union と enum 一致を型+テストで強制）。

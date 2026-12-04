# AIRCRAFT_STATE_MACHINE — 状態機械仕様（Phase 0）

版: v0.1。設計原則: 「単一の巨大 state + 多数の bool」を避け、**独立した小さな機械**に分ける。各機械は純粋 transition 関数 + イベント。全遷移を列挙テストで網羅する。

---

## M0. 機械の分割

| 機械 | 内容 | 備考 |
|---|---|---|
| `Lifecycle` | 運用 lifecycle（係留→出発完了 など） | 単一 owner。phase はここだけ |
| `Clearance` | 許可の有効/無効・種類別スロット | boolean でなく per-clearance state |
| `Comms` | 通信状態（idle / tx / awaiting-readback / readback-error） | engine 決定的処理、音声と独立 |
| `GuidanceMode` | 現在追従中の飛行モード（taxi/sid/cruise/vector/gls/…） | lifecycle とは別軸（例: arrival でも go-around 中は sid-like） |

- 機械間の整合は **guard 条件**で強制（例: takeoff roll は Clearance.takeoff = granted AND runway.occupancy permit でしか entry できない）。矛盾状態は transition 表に存在しない（型で表現し、不正組み合わせを compile-time に排除する discriminated union を使う）。

## M1. Lifecycle — departure

```
at-stand → (request: clearance-request) → awaiting-clearance
  DEL 自動: clearance.granted (IFR) → pushback-required?
awaiting-pushback → pushback-approved → pushing-back → pushback-complete
→ taxi-requested → taxi-granted → taxiing(hold-short-of nodes 含む)
→ holding-short（stop point 到達 or 指令）
→ [release/line-up] → lining-up(enter edge を taxi) → line-up-complete
→ takeoff-roll (requires Clearance.takeoff) → rotation → initial-climb
→ sid-flight → leaving-area → departed(completed, despawn after boundary)
```

- 各状態に定義: entry 条件 / 動作（guidance target）/ 受理可能 command / exit 条件 / timeout / 異常 / emit event。
- timeout 例: pushback 承認後 30s 経過で pilot が要求を再送（comms 経由）。

## M2. Lifecycle — arrival

```
entering-area (radar identified) → star-flight → descending(to approach planning)
→ approach-cleared（進入許可 granted）→ vectoring/final-intercept
→ established-on-gls → cleared-to-landing（着陸許可。無ければ decision point で go-around）
→ flare → touchdown → landing-roll → runway-exiting → taxi-in → at-stand(completed)
```

- **decision point**: glideslope intercept 後の固定点（data: `goAroundDecisionDistM`、MVP では DA(H) 地点）。着陸許可なしで通過 → go-around。
- approach clearance ≠ landing clearance。landing clearance は established 後にのみ受理可能。

## M3. Lifecycle — go-around

```
established-on-gls | cleared-to-landing → go-around-initiated
→ missed-climb → re-entry-requested（APP に要求 or controller AI が指示）
→ star-flight / vectoring（re-entry path）→ approach-cleared → …
```

- 位置連続（F8）。lifecycle は arrival のサブ分岐としてではなく独立状態列として定義し、「異常消滅」とは絶対に合流しない。

## M4. Completion と despawn の区別

- `completed-at-stand` / `departed-area` = 正常完了（物理削除、軽量 record 保持）。
- `left-area`（区域退出 but stage 未完了）= 運用上「処理済み」とみなす scenario 設定を明示。
- despawn reason を伴わない消滅は bug（test: aircraft count conservation — spawned = completed + left + active）。

## M5. Clearance machine

- slots: `ifr, pushback, taxi(route), crossing(rwy), lineup, takeoff, approach(procedure), landing, vector(heading/alt/speed は target で clearance ではない)`。
- 状態: `none → requested → granted(readback) → executed|revoked`。revocation（例: hold short の解除→line up）は明示イベント。
- **readback**: granted 時に comms が readback を生成・照合、成功で target 反映。失敗（Hard のみ）は再送 → 二重指令バグ防止のため target 反映は readback 完了後。

## M6. Comms machine（engine 決定的部分）

- `idle → tx(msg) → [awaiting-readback] → ack | readback-error(retry)`。
- 同一周波数の直列化は **表現層**（音声）と **論理層**（request-grant の順序付け）の両方があるが、MVP（統合卓）では論理キューのみ。5 席実装時に frequency を data 化する。

## M7. GuidanceMode（抜粋）

```
ground: taxi-path(routeId) | pushback(edge) | hold-at(node)
air:    sid(path) | enroute-vector(hdg,alt,spd) | star(path) | approach-procedure(procid)
        glideslope-capture | missed-approach(path)
```

- lifecycle との対応表を AIRCRAFT_STATE_MACHINE の付録として置き、対応外の組み合わせは guard で拒否。

## M8. 実装契約

- transition 関数は `(state, event, world-read-only) → { next, actions[] }`（純粋）。
- side effect（physics target 変更・イベント発行）は actions として列挙し、sim が適用。
- テスト: 機械ごとに **全 (state × event) 組み合わせの遷移表スナップショット**。未定義組み合わせは reject を返すことを検証。

## M9. §28 対応

- 「特定 flight mode の安全除外なし」→ safety は lifecycle を参照しない（GuidanceMode も参照しない）。位置・速度のみで判定。
- 「成功完了機を異常消失として扱わない」→ M4。
- 「ground contact 誤高度」→ flare/touchdown phase ゲートは FLIGHT_MODEL F5 と lifecycle decision point の二重ガード。

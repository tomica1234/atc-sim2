# GROUND_MOVEMENT_SPEC — 地上移動仕様（Phase 0）

版: v0.1。AIRPORT_DATA_SPEC の graph を入力に、routing・追従・交通規則を定義する。原則: **自動で解決するのは安全な追随・停止まで。閉塞・対向・デッドロックは警告 + プレイヤー判断**（§12）。

---

## G1. Routing（A*）

- 入力: from node, to node（stand→runway entry など）、aircraft size class、current occupancy cost map。
- 出力: `RouteCandidate { id, nodes[], costBreakdown }` × N（最短 / 混雑回避(occupancy penalty) / 指定 taxiway 経由(constraint)）。
- コスト関数: `distance + speedLimit による time proxy + junctionPenalty + occupancy(node 占有中なら +λ)`。MVP では λ は固定定数、tuning は bench で決める。
- **凍結契約**: `taxi.grant(routeId)` で candidate を aircraft.route にコピー。以後 occupancy 変化で再探索しない（プレイヤーの明示 change route 指令があるまで不変）。§28「経路が勝手に変わらない」。

## G2. 追従制御（per tick）

```
target speed = min( edge.speedLimit, type.maxTaxi, gapControl(ahead), stopControl )
gapControl: 先行機後面との距離 < d_follow(type) → 減速、< d_stop → 停止
d_follow/d_stop: 全長 + 安全マージン（game-simplified 値、SAFETY_SPEC に集約）
```

- centerline 追従は polyline distance parameter で進める（FLIGHT_MODEL F9）。turn は edge 間の angle から rMinGround で減速（角度的に急な接続は速度上限が下がる）。
- **stop point**: hold-short ノード、taxi.hold 位置、stand。物理停止後は release まで動かない。

## G3. 対向・交差・閉塞の検出（警告のみ）

| 状況 | 検出 | engine の自動挙動 | 警告 |
|---|---|---|---|
| 同一 edge 対向 | edge 方向 vs heading | 接近時に双方 stop（安全停止は自動） | CAUTION `HEAD_ON` + 回避経路提案イベント |
| junction 同時進入 | ノード占有 lock（1 機のみ同時占有、寸法で占有時間計算） | 後着機はノード前で stop | CAUTION `JUNCTION_CONFLICT` |
| 閉塞（前方が長時間停止/駐機） | gapControl が stop を維持 & 先行 speed=0 > t | 待機継続（自動回避しない） | WARNING `BLOCKED` + alternative route 提示 |
| デッドロック | cycle detection（占有 lock グラフの SCC） | なし | WARNING `DEADLOCK` |

- 「過度な自動衝突回避をしない」= head-on の自動すれ違い・自動 reroute を行わない。stop は安全のための自動、解決は玩家判断。

## G4. Stand / pushback

- stand 占有状態（occupied/free/claimed-by-arrival）。到着機の stand は scenario 計画で予約（claim）→ 出発機と競合したら player に再割当を要求（MVP: scenario が事前割り当て、競合時は ground blocked 警告）。
- pushback: `pushbackOnly` edge を reverse で 3–5kt。完了ノードが taxi route の start。

## G5. 寸法と占有

- ノード/edge 占有は OBB（全長×翼幅）の path projection。crossing 判定は runway strip と OBB の交差（RUNWAY_SPEC §R1）。
- 「航空機がお互いを貫通しない」: 地上 edge lock + gapControl で担保。violation test: 地上での bbox 重なり = FATAL（接触）ではなく VIOLATION→接触距離閾値で FATAL（SAFETY_SPEC に一元化）。

## G6. テスト

- T-GM-1: 対向 edge → 双方停止 + HEAD_ON。自動回避なしを assert。
- T-GM-2: junction lock の直列性（3 機同時でも貫通・衝突ゼロ）。
- T-GM-3: 閉塞検出と代替経路提示イベントのみで自動 reroute しない。
- T-GM-4: route 凍結（grant 後に occupancy 変化しても nodes 不変）。
- T-GM-5: pushback → taxi の連続性（位置・方角連続）。

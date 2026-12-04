# COORDINATE_SYSTEM — 座標系と単位系の契約（Phase 0）

版: v0.1。engine のあらゆる数値の「何の単位か・どの基準か」を一意に定義する。§28 の禁止事項のうち単位・座標混同系はこの文書の契約で構造的に排除する。

---

## C1. 世界の階層

```
[地球] lat/lon (deg, WGS84)          … データ入力のみ（airport ARP、waypoint）
  ↓ 変換（データロード時 1 回、engine 実行中に再計算しない）
[空港ローカル ENU メートル系]        … engine の唯一の物理水平座標系
  ↓ viewport transform（render/view 専用）
[画面 px 系]                         … render・UI のみ。engine は知らない
```

- **ENU**: East = +x, North = +y, Up = +z。原点 = airport ARP（lat/lon, elevation）。
- engine が触る水平位置は ENU メートルのみ。lat/lon への変換（Mercator 近似ではなく **ローカル tangential plane (ENU tangent)** を採用、空港スケール（数十 km）で誤差は無視可能 <1mm）。変換式: `x = (λ−λ0)·cos φ0·R`, `y = (φ−φ0)·R`（R は平均地球半径 6371008.8m）。waypoint が遠い場合（100NM ≈ 185km）でも tangential plane 誤差は数百 m 級 → MVP の radar scope では十分。将来の長距離対応時は geodesic 変換に差し替え可能にしておく（関数境界を units/geo.ts に隔離）。
- 方角: **true bearing, deg clockwise from true north**。磁北は airport data の `magneticDeclinationDeg` で変換し、滑走路番号・ILS 進入方位など運用表記は magnetic で保持、物理計算は load 時に true へ正規化する。engine 実行中に magnetic を触らない。

## C2. 高度の階層（3 基準を型で区別）

| 型 | 意味 | 用途 |
|---|---|---|
| `AltitudeFtMsl` | 平均海面からの高さ ft | ATC 指令高度、FL（FL は 100ft 単位 → `FlightLevel` 変換関数で橋渡し） |
| `HeightFtAgl` | 地上（空港標高基準）からの高さ ft | 離着陸・最低高度・glideslope 計算 |
| `ElevationM` | 地形/滑走路/障害物の標高 m | airport data の runway elevation など |

- 変換は `mslToAgl(msl, refElevM)` / `aglToMsl()` の明示関数のみ。暗黙の加算を禁止（lint: branded type で ft と m の直接演算不可）。
- engine 内部の z は **MSL メートル**（`AltitudeM`）で保持し、ft 表示・指令は境界変換のみ。glideslope は threshold (runway end elevation) + TCH から AGS 計算。

## C3. 速度

| 型 | 意味 |
|---|---|
| `AirspeedKt` (IAS/TAS 区別は初期は同一扱い、データに `speedBasis: "ias"|"tas"` を残す) | 対気速度 kt。指令・性能表の単位 |
| `GroundSpeedMs` | 地対地速度 m/s。物理積分の内部単位（MVP は無風 → TAS=GS） |
| `VerticalFpm` | fpm。指令・性能表の表示単位。内部は m/s |

- 換算定数は units/ に 1 箇所だけ定義（KT_TO_MS = 0.514444, FPM_TO_MS = 0.00508, M_PER_NM = 1852, M_PER_FT = 0.3048）。
- **風導入時**（将来）: airspeed/groundspeed/heading/track の区別は physics/wind.ts のみが行い、指令単位は airspeed のまま。

## C4. 時間

- `SimTime` = ms 整数（epoch = stage start, int64-safe な number で十分: 30 分=1.8e6ms）。tick = 100ms 固定。
- engine は `Clock`（stage time）のみ使用。Date/wall clock は UI のみ。時刻表示は scenario の `startLocalTime` から派生。

## C5. 方角・角度

- `HeadingDegTrue`, `TrackDegTrue`, `BearingDegTrue`: deg, 0–360, 正規化関数 `normDeg` を math/ang に統一実装（比較は `angDiffDeg ∈ [-180,180]` のみ使用。「到達不能な角度」バグを angDiff ゲートで防ぐ）。
- 旋回目標の完了判定は「残り角 < ε」ではなく **終了条件付き arc-following**（FLIGHT_MODEL §F3）: 目標 heading へ一定 rate で回り、残角が制動可能領域に入ったら保持。

## C6. 画面座標と camera

- `CameraState { centerEastingM, centerNorthingM, pxPerMeter, rotationDeg }` — view state。
- screen→world / world→screen は render/common/camera.ts の純関数。picking は world 空間で行い、UI には AircraftId のみ渡す（px を engine に渡さない）。

## C7. 航空機寸法と衝突体型

- MVP: 地上 = 2D OBB（全長×翼幅）、空中 = 球近似 + 3D box は将来。wake・separation は水平距離 + 高度差の規則（SAFETY_SPEC）。
- 寸法は fleet data の `lengthM, wingspanM`（observed 値、Wikipedia/製造元公表値）。

## C8. 禁止事項の機械的担保（テスト・lint）

1. units/ 外で `number` への暗黙変換を使う演算 → branded type で型エラー。
2. px と m の混在 → 型名が異なる（ScreenPoint vs WorldPos）。
3. ft/min と ft/sec → fpm 型と ft/s は同一ファイルに置かない・fpm 以外の鉛直速度型を作らない。
4. runway heading magnetic/true 混同 → airport loader で true に正規化し、magnetic は表示用のみに保持。
5. 「オフスクリーンで消える」→ despawn 条件は scenario/sim の論理のみ（render は culling するが削除しない）。TEST_PLAN §S4。

# FLIGHT_MODEL — 飛行・地上運動モデル仕様（Phase 0）

版: v0.1。単位契約は COORDINATE_SYSTEM、tick 統合は SIMULATION_SPEC §S2-4 に従う。物理は「実測に近い自然な動き」が目的で、空力完全再現は目的としない。

---

## F1. 状態変数（航空機ごと）

```
pos: {eastingM, northingM, altitudeM(msl)}
gs: {eastMs, northMs}            // 水平地速ベクトル（無風時は heading と整合）
hdgTrueDeg                       // 方角（track と同一方向を向く飛行のみ。風導入まで分離しない）
tasKt (内部 m/s)                 // 対気速度目標追従の現在値
vsMs                             // 鉛直速度（fpm は表示変換）
bankDeg, pitchDeg                //  attitude（render と turn model が使用。gear/flap/lights は Phase 9）
```

- 位置積分は水平 = ベクトル、方角は separate に保持し「位置から方角を復元しない」（連続性担保）。

## F2. 目標追従の一般形（guidance → physics の分離）

- guidance が生成する target: `{ headingTarget, speedTarget(kt), altitudeTarget(ft msl or agl semantics per context), pathTarget(fix/route/glideslope) }`。
- physics は target を **性能制限内で**追う。指令値の瞬時適用はしない（§28）。
- 各 phase で使用可能な target 集合が異なる（例: final approach では heading/speed 上書き不可 — ILS capture 後は速度・方角指令を受理しない）。

## F3. 水平旋回（coordinated turn）

```
bankForRate(v, ω)   : φ = atan(ω·v/g)
rateForBank(v, φ)   : ω = g·tanφ / v
radius              : r = v²/(g·tanφ)
```

- 段階別上限: enroute/terminal bank ≤25°、rate ≤3°/s（ICAO holding ルール「bank 25° か 3°/s の小さい方」をそのまま一般形として使用 — RESEARCH R2.4）。final/cleared-to-landing では旋回禁止。
- **低速域**: r = v²/(g·tanφ) は v→0 で r→0。航空機の地上転換はノーズギア限界なので、飛行機にも `minTurnRadiusM`（機種別、翼幅と速度から妥当値）を下限として課し、v < 15kt では rate = ω_max(3°/s) 固定で打ち切る（除算不安定なし）。
- 完了判定は arc-following: 残角が `brakeArc(rate, v)` 未満なら bank を戻して保持。`angDiffDeg` ゲートのみ使用（到達不能角バグ防止）。

## F4. 加速・減速

- 性能表から phase 別の加速度包絡: `accelEnvelope(phase) = { aMax(v), aMin(v), decel }`。
- speed target に対し bang-bang + 制限内 PI でなく **trapezoidal velocity planning**（目標までの距離考慮で early deceleration）。target と現在値から required decel を計算し、性能超過なら到達不能として guidance が plan を組み替える（指令は無理に実現しない — 「unreachable angle」系の対策と同一思想）。
- 禁止: 空中停止、瞬時加速。テスト: tick 間の速度差 ≤ aMax·dt（property）。

## F5. 上昇・降下

- ROCD は機種別 climb/descent performance + 対気速度から計算: `roc = f(v, weightClass)`（初期値: jet climb 1500–3000fpm 級が v に応じて出る曲線、descent 1000–2000fpm）。
- altitude target への追従は **altitude acquisition profile**: 残り高度で ROCD を落とし capture（overshoot ≤50ft 目標）。
- SID 初期上昇: 標準勾配 ≥200ft/NM 相当を下限として guidance が速度・ROC を決める。400ft AGL above DER まで turn 禁止（RESEARCH R2.4、runway data の `initialTurnAltitudeFtAgl`, `firstTurnDistanceM` でデータ化）。
- glideslope: threshold (elevation, TCH≈15m) + glidePathAngleDeg(3.0)。intercept 後は altitude target を GS にロック、deviation なしで追従。flare は単純化（threshold crossing height まで GS、以降は touchdown までの短い glide-down 補間 — 「数千米での接地判定」バグを phase ゲートで禁止: flare は AGH < 30ft のときのみ active）。

## F6. 離陸滑走・ローテーション

- line-up 完了後 `takeoff roll`: `v += a(v)·dt`、a は機種 accel envelope（満重量近似の固定曲線 + データで weightClass スケール）。Vr（機種別）到達で rotation: pitch を rate ≤2.5°/s で引き起こし、climb target へ。
- DER 通過前に altitude が 35ft AGL に満たない場合は continue climb（障害物クリア簡略化）。takeoff roll 時間 30–60s は **結果**として検証テストに使用（RESEARCH §R2.2 と整合する accel/Vr をデータに設定）。

## F7. 着陸滑走・走行離脱

- touchdown: GS 追従が AGH≈0 で接地判定（AGH<1ft + vs 条件）、pitch → ground state。
- landing roll: `decel = brakeEnvelope(type)`（3–5 m/s²、taxi-exit 速度まで）。exit ノード（data の `runwayExits`）で減速計画をとり、overshoot したら次の exit へ extend（自動、プレイヤー介入なし — 滑走路離脱自体は管制業務にしない）。
- 「着陸と滑走路離脱が同一 step で完了」→ decel/距離から物理的に最短でも数十 tick。property test: landing→exit の最小時間。

## F8. 復行（go-around）

- missed: GA パターン = 滑走路方向で pitch up（rate ≤3°/s）、climb target（airport `missedClimbAltitudeFt`）、SID 初期経路へ join。位置連続は保証（テレポート禁止）。
- lifecycle は arrival → approach-re-entry に遷移し、新的な進入許可を要求する。

## F9. 地上運動（概要、詳細 GROUND_MOVEMENT_SPEC）

- taxi: graph edge の centerline polyline を追従。速度は edge `speedLimitKt` ∩ 機種 max ∩ 先行機 gap。
- turn: ノード間の曲率 + 自機の `maxTaxiRate = v / rMinGround(type)`。pushback は reverse taxi（3–5kt、edge `pushbackOnly`）。

## F10. attitude の扱い

- bankDeg/pitchDeg は guidance/physics が計算する **物理量**として engine が保持（render は表示のみ、決定性テストの対象にも含める — 将来 3D で「render 変更で物理が変わらない」契約の担保: attitude が render 由来でないことを test で示す）。
- gear/flap/lights/lighting: Phase 9。snapshot では nullable。

## F11. 性能データ（fleet JSON のフィールド契約）

```
{ id, name, wakeCategory(H/M/L), lengthM, wingspanM, heightM,
  vrefKt, vrKtRange, approachSpeedBandKt, taxiMaxKt, pushbackKt,
  accelEnvelopeId, decelLandingMs2, rocFpmBand, bankLimitDeg, rateLimitDps,
  minTurnRadiusM, rMinGroundM, estimatedRwyNeedM }
```
- 値は RESEARCH R2 を根拠に「game approximation」タグ必須（§18）。MVP は 3 クラス（small/medium/large）+ DH4D turboprop の 4 型から。

## F12. 検証テスト（本書に対応）

- T-FM-1: 連続性 — 全 tick で |Δpos| ≤ vmax·dt、|Δhdg| ≤ rateMax·dt。
- T-FM-2: 倍速不変 — x1 と x10 で同一 tick 列の state hash が一致。
- T-FM-3: 旋回 — bank/rate 上限と rMin、arc-following の overshoot < 5°。
- T-FM-4: takeoff roll 時間 30–60s（機種データに対するレンジ検証）。
- T-FM-5: landing → runway exit 最小時間 > 20s。
- T-FM-6: go-around 位置連続 + re-entry 要求イベント。

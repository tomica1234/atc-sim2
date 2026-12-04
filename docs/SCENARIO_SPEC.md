# SCENARIO_SPEC — シナリオ仕様（Phase 0）

版: v0.1。時刻表ベースのステージ制（§20）。シナリオは完全なデータであり、チュートリアルも特殊コードではなく scenario data で表現する（REQUIREMENTS §11, GAME_DESIGN G9）。

---

## P1. トップレベル

```jsonc
{ "schemaVersion": 1, "id": "mix-basic", "airport": "FAKE-DEMO",
  "name": {"ja": "...","en":"..."}, "difficulty": "normal",
  "startLocalTime": "09:00", "durationMin": 25,
  "runwayPattern": "P-36",              // airport data を参照（MVP は固定）
  "weather": { "kind": "calm", "windDirDeg": null, "windKt": 0, "visibilityM": null },
  "controllerProfile": "consolidated",   // MVP: GND+TWR+APP 統合。Phase 7: full
  "automation": { "delivery": "auto", "departureGuidance": "auto", "approachSequencing": "assist" },
  "trafficPlan": [ ...movement entries... ],
  "tutorialSteps": null,                 // tutorial-* シナリオのみ
  "clearConditions": { "type": "all-processed-or-timeout", "minCompletion": 0.8 },
  "seedRange": [1, 9999] }
```

## P2. Movement entry（運航計画）

```jsonc
{ "id": "JAL101", "callsign": {"ja":"日本航空101","en":"Japan 101"},
  "airline": "JAL", "type": "B738", "kind": "dep|arr",
  "origin": "RJOO-ish/FAKE", "destination": "...",
  "schedTimeMin": 5,                    // stage start からの分（scheduled）
  "spawnAt": { "stand": "STAND-03" } | { "entryFix": "NISHI", "levelFtMsl": 6000, "iasKt": 210 },
  "runway": "RWY-B", "sid": "DEP1B", "star": "ARR3A", "procedure": "ILS-B",
  "stand": "STAND-05",                  // arrival の割当 spot（claim）
  "specialEvents": [] }                 // 将来: engine failure 等
```

- **出現位置は有効な空域内・公式進入点**（§20）: arrival は `entryFix`（airspace boundary 上の waypoint）でのみ spawn。departure は stand。境界外への spawn、画面範囲と sim 存在の混同を禁止（render culling ≠ despawn）。
- 生成時刻は schedTimeMin + seeded jitter（difficulty で jitter 幅）。時刻表は固定が基本（§20）。

## P3. Stage lifecycle

```
armed → running(sim advance) → ending(時間経過後の整理フェーズ、新規 spawn なし)
→ ended(summary) / aborted(gameOver fatal)
```

- `ending` フェーズ: 未処理機は (a) 係留完了 or 区域退出へ進行継続（player 操作可）、(b) 一定時間で「left-area / in-progress」として記録。消滅事故にしない（M4）。
- 完了率 = processed / planned。clearConditions.minCompletion を下回ると stage failed（安全な失敗、スコアには残す）。

## P4. tutorialSteps

```jsonc
{ "unlock": ["taxi","lineup","takeoff"], "goal": { "type": "airborne", "movementId": "..." },
  "hintJa": "...", "onFail": "retry-hint" }
```

- engine は goal イベントのみ評価。UI は解禁・ヒント表示。チュートリアル失敗は retry 可能（state reset）。

## P5. weather（MVP）

- `kind: calm` のみ実装。スキーマに wind/visibility を予約（REQUIREMENTS §19 の将来拡張契約）。
- runwayPattern 変更を伴う天候シナリオは Phase 8。

## P6. バリデーション・ツール

- scenario loader は zod + cross-reference 検証: airport data に存在しない fix/runway/stand/sid を参照したら load 失敗。trafficPlan の時刻整合（arr dep 競合、stand claim 重複）を静的検査。
- tools/: schedule から scenario JSON を生成するスクリプト（実運用データから作る将来シナリオの入口）。

## P7. テスト

- T-SC-1: spawn は airspace boundary / stand のみ（negative fixture）。
- T-SC-2: stage ended で全機が completed / left-area / in-progress のいずれかに分類、unknown 消滅ゼロ。
- T-SC-3: 同一 seed + scenario で golden 一致（決定性）。
- T-SC-4: tutorialSteps の解禁・goal 判定の unit test。

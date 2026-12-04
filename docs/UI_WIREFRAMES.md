# UI_WIREFRAMES — UI ワイヤフレーム比較（Phase 0）

版: v0.2（レビュー承認反映）。§23 の基本レイアウトを前提に、2 案を ASCII で提示し、MVP 採用案を決める。解像度 1920×1080 基準（1280×720 では左パネル collapsible）。

---

## 案 A: マップ中心（情報密度は map に閉じ込める）

```
┌──────────────────────────────────────────────────────────────┐
│ RJOO ITM  09:34  ▶x3 ⏸  Score 87  安全 2注意  RWY32 180/6kt │  top bar (h=48)
├──────────────────────────────────────────────────────────────┤
│                                                              │
│                    MAP / RADAR (全幅)                         │
│   aircraft labels + leader lines + predicted paths            │
│   [strip は tab でオーバーレイ呼出]                            │
│                                                              │
├──────────────────────────────────────────────────────────────┤
│ radio log (h=160)                                   palette→  │
└──────────────────────────────────────────────────────────────┘
```

- 長: map が広く視認性が高い。ラベル情報で運用を把握する上級者向け。
- 短: 「指令待ち・要求」の一覧性が弱い（発見が視覚探索依存）。strip 切替の操作コスト。

## 案 B: ストリップ + 指令中心（MVP 採用）

```
┌──────────────────────────────────────────────────────────────┐
│ RJOO ITM 09:34 ▶x3 ⏸ Score 87 安全⚠2 RWY32(1) 風180/6 traffic 7 │ top bar (h=48)
├─────────┬──────────────────────────────────────┬─────────────┤
│ STRIP   │            MAP / RADAR               │ COMMAND     │
│ DEP ▸3  │                                      │ PALETTE     │
│ JAL101… │   runways/taxi/stands/aircraft       │ (selected)  │
│ ARR ▸4  │   labels+leader lines                │ ─ 高度 7000 │
│ ⚠REQ:2  │   predicted paths (dashed)           │ ┌ hdg dial  │
│ filter  │   runway occupancy shading           │ │ spd/alt   │
│ sort    │   alerts icons                     │ │ [ILS] [LDG]│
│         ├──────────────────────────────────────┤ [GA] …      │
│ (w=280) │ radio log / warnings (h=170)          │ (w=320)     │
├─────────┴──────────────────────────────────────┴─────────────┤
│ pos switch: DEL GND TWR DEP APP  (MVP: 統合表示のみ)          │ h=40
└──────────────────────────────────────────────────────────────┘
```

- 長: 要求・指令待ちが左に集約（コアループ「要求に応える」を UI が支える）。指令は選択機に固定パレットで迷子にならない。§23 のセクション構成と 1:1。
- 短: map が中央残り 1300px。label は衝突回避レイアウトが必須（renderer に label layout module を置く根拠）。

## 比較結論

- MVP は **案 B**。理由: コアループの入口が「pilot request / awaiting clearance」であり、それを一覧化する案 B が G1 と一致。上級者向け map 密度は将来「map 全画面モード」（view profile）で両立可能（renderer/ui の view state で切替、engine 不変）。
- heading 指令 UI: ダイヤル（30° step + fine ±5°）をデフォルト、数値直接入力を併設。→ E2E で操作時間を比較して最終決定（GAME_DESIGN G13-1 の解消手順）。

## 詳細設計メモ（§23 対応の実装契約）

- selection state は single source: Zustand `selectedAircraftId` を map/strip/palette が共有購読。
- 「指令待ち」row は request event から派生バッジ（色 + アイコン + テキストの三重符号、色 alone 禁止）。
- label overlap: renderer.labelLayout（priority = selection > alert > request > others）。
- warning 重要度: CAUTION amber / VIOLATION red border+icon / FATAL modal。animation は minimal（点滅は alert icon のみ、prefers-reduced-motion で停止）。
- 拒否理由の表示: palette ボタン disabled + tooltip(RejectCode 日本語 map)。

## 決定事項（2026-12-04 ユーザー承認済み）

1. strip の既定ソートは **要求優先**（トグルで時刻順に切替可）。
2. radar 側の高度表示は **FL290 未満 ft・以上 FL**（日本実務準拠）。strip は一貫して ft + FL 併記表記。

# DEVELOPMENT_PROCESS — 開発運用（Phase 0）

版: v0.1。§32 の要求をそのまま運用化する。

---

## V1. リポジトリ・ブランチ

- `main` = dev デプロイ（Pages）。feature branch + PR、squash merge。force push 禁止、既存履歴の破壊禁止。
- commit は小さな実装単位（engine / render / ui / data / docs を分離して混ぜない）。
- tag `vX.Y.Z` は Phase 5 以降の release 用（任意）。

## V2. 実装単位の Definition of Done

1. typecheck（tsc strict）+ lint 緑
2. unit/integration テスト追加・緑（対応する T-* ID を PR 本文に記載）
3. headless build + browser build 成功
4. 該当 E2E（UI 変更を伴う場合）
5. docs 更新（設計を変えたら仕様書、変えないなら TRACEABILITY のみ）

## V3. バグ対応プロトコル（§31-7 を運用化）

```
1 再現条件の特定 → 2 再現テスト作成（先に赤を作る）→ 3 根本原因分析
4 設計修正が必要なら docs 改訂 → 5 実装修正 → 6 回帰テスト実行 → 7 docs/TRACEABILITY 更新
```

- 「teleport・チェック除外・forced transition・条件緩和でバグを隠さない」。test-only の special case を入れたら PR で明示レビュー。

## V4. 正直な報告（§32）

- 未実装を実装と言わない。mock/temp は `// TEMP:` と docs の status に記録。
- テスト結果は実行したコマンドと出力を PR/セッションに貼る。失敗は失敗のまま報告。

## V5. CI（GitHub Actions）

```
PR: typecheck → lint → vitest(unit+headless) → build(web) → playwright smoke(main のみ)
nightly: perf bench + long-run memory + full E2E(Chromium/Firefox)
deploy: main merge → Pages (dev バッジ付き)
```

## V6. 文書管理

- docs/* は設計の正本。コードと食い違ったら docs を直すか、コードを docs に合わせる（無記録の乖離禁止）。
- TRACEABILITY.md: §28 禁止事項 × テスト ID マトリクス（Phase 1 で作成・維持）。

## V7. セッション運用（AI エージェント開発）

- 各セッション冒頭で `git status` + docs/ROADMAP の現在 Phase を確認。
- 長時間タスクは goal を設定し、完了条件を ROADMAP の該当 Phase 完了条件に一致させる。
- 検証コマンドは毎回実行し、結果を引用する（前回の緑を信用しない）。

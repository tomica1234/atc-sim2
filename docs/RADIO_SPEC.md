# RADIO_SPEC — 無線通信仕様（Phase 0）

版: v0.1。二層構造: **engine の決定的 comms（意味）** と **UI の音声/表示（表現）**。前者は決定性テストの対象、後者はゲーム進行に影響しない。

---

## N1. engine comms（決定的層）

- イベント: `comms.tx {fromId, kind, payload}`, `comms.readback {cmdId, ok}`。
- 種別: pilot request（clearance-request, pushback-request, taxi-request…）、controller clearance、readback、negative readback（Hard difficulty のみ有効）。
- **comms delay**: request→grant→readback に data で決まる遅延（`commsDelayMs` 0–1500ms、seeded）。指令の反映は readback ok 後（Clearance M5）。MVP では delay を小さめ既定値 + difficulty で増幅。
- 音声再生の成否・完了は engine に届かない。TTS が壊れてもゲームは同一に進行する（E2E: 音声 off で full playthrough）。

## N2. 送信キュー（周波数単位）

- MVP（統合卓）: 単一論理キュー = 「同時に 1 つの通話」。request/grant は直列化される。
- Phase 7: frequency を airport data から読み、席ごとに分離。「同一周波数での同時送信なし」を engine の comms scheduler が保証する（表現層の TTS キューとは別）。

## N3. phraseology（表現テーブル）

- `phraseology.json`: `{ cmdKind | requestKind → { en: template, ja: display } }`。テンプレ変数は callsign / runway / fix など data から。
- 英語文例: controller "JAL101, taxi to runway B via A, C2, hold short of B" / pilot readback 同文。readback 文言は granted cmd の payload から再構成（照合成功の定義 = 同一 payload の再生成、negative readback は Hard で content mutation を seeded に適用）。
- 日本語 UI: radio log に "着陸許可 → JAL101" + 英語原文を併記。指令パレットも日本語 + 英語 phraseology プレビュー。

## N4. Web Speech API（音声層）

- `RadioPresenter`: comms イベント → utterance queue（voice select: controller voice / airline voice は pitch/rate で作り分け、OS 実在 voice から選択）。
- 制御: master volume, mute, rate slider。発話中の new request → キュー待ち（cut-off しない）。キュー長上限で古い INFO を捨てるが clearance/readback は捨てない。
- voice 不在環境: speechSynthesis.available=false の検出→テキストのみモード（設定 UI に警告表示）。

## N5. radio log（UI）

- ring buffer + windowed view。filter: by position / kind / aircraft。指令履歴として「誰がどの指令を出し何が起きたか」を再現可能にする（replay ではなく閲覧）。
- §23 の下部パネルに対応。警告も同ストリームに混在（kind=alert）。

## N6. テスト

- T-RD-1: 音声 off/on で sim 結果が完全一致（golden hash 比較）。
- T-RD-2: readback 失敗時の再送プロトコル（Hard のみ、seeded で再現）。
- T-RD-3: 同一周波数の直列性（Phase 7。MVP は単一キューで自明だが invariant test を置く）。
- T-RD-4: phraseology key と Command union の網羅一致（型 + test）。

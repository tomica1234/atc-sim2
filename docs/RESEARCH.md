# RESEARCH — 事前調査（Phase 0）

策定日: 2026-12-04 (Asia/Tokyo)
状態: **ドラフト v0.1** — 設計レビュー時に一次資料の追加確認が必要な項目には `⚠要確認` を付す。

本書は「実在の航空管制・航空機性能の事実」と「ゲームのための単純化」を明確に区別する。
各項目に出典を残す。Web 検索結果は外部データであり、そのまま規範としない。

---

## R1. 航空管制（日本 / ICAO 系）

### R1.1 管制席の役割

| 席 | 英語 | 主な業務 |
|---|---|---|
| DELIVERY (DEL) | Clearance Delivery | IFR 出発許可（CRAFT: Clearance, Radio freq, Altitude, Route, Transponder code）、出発滑走路・SID・初期高度の指定。地上移動の指揮は行わない |
| GROUND (GND) | Aerodrome / Ground Control | プッシュバック許可、タキシング許可・経路指定、滑走路横断許可、待機指示。滑走路進入待機位置より内側（ランウェイ側）は TWR の管轄 |
| TOWER (TWR) | Aerodrome / Tower | 滑路上の全航空機・車両の指揮、離陸許可、着陸許可、風情報。滑走路占有の最終責任者 |
| DEPARTURE (DEP) | Departure Control | 出発後の上昇管制、レーダー誘導、高度・速度・航法指示、エリア退出時の区域管制へのハンドオフ |
| APPROACH (APP) | Approach Control | 進入航空機の降下許可、レーダー誘導、進入順序付け、進入許可（approach clearance）、ILS 進入の最終整列。着陸滑走路の変更も APP が行うことがある |

- 出典: ICAO Doc 4444 (PANS-ATM) の管制単位業務、FAA JO 7110.65（米系だが構造は共通）、Wikipedia "Air traffic control"。⚠要確認: 日本語 AIP GEN へのリンク確定。
- **ゲーム化方針**: 5 席は独立した「責任範囲」として実装し、ハンドオフは航空機の区域境界で自動的に要求→完了するイベントとして扱う。MVP では GND/TWR/APP を統合した単一管制卓 + 自動 DEL/DEP（設計詳細は GAME_DESIGN §4）。

### R1.2 IFR 出発許可（clearance）の構成

- CRAFT mnemonic: **C**learance（目的地・経路）、**R**adio（周波数）、**A**ltitude（初期高度）、**R**oute（SID）、**T**ransponder code。
- 日本では DEL が IFR clearance を発行し、readback を求める。出発許可＝taxi permission とは別。
- 出典: FAA JO 7110.65 §7（IFR clearance contents）、ICAO Doc 4444 Appendix 2 (Pilot–controller communications)。⚠要確認: ICAO の正式な CRAFT 記載箇所。

### R1.3 プッシュバック / タキシング許可

- プッシュバックは「許可」ではなく **operation on own initiative + 通知** が標準（FAA JO 7110.65 §3-2-1 は pushback を clearance としない）。ただし日本の多くの空港では GND に pushback intent の報告が慣例化している。
- タキシング許可は経路（taxiway via）指定を含む。滑走路横断は明示的な横断許可が必要（"crossing runway XX, hold short of YY" 形式）。
- **ゲーム化方針**: プッシュバックは「要求→承認」または「自動進行+警告」のどちらでも構成可能な設計にする（初期は承認制で統一し、後述の難易度設定で自動化）。

### R1.4 離陸許可と着陸許可

- 離陸許可 (line up and wait / cleared for takeoff) は TWR の独占的権限。line-up と takeoff clearance は区別される。
- 着陸許可 ("Cleared to land") も TWR。進入許可 (cleared ILS approach / cleared visual approach) は APP が発行し、**着陸許可とは別の許可**である。着陸許可がない航空機は決定点（ゲームでは最終進入の固定点）で復行 (go-around) する。
- 出典: FAA JO 7110.65 §3-9（landing clearance, takeoff clearance）、ICAO Doc 4444 8.7 / phraseology。

### R1.5 滑走路占有と待機位置

- Runway holding position（滑走路進入待機位置）は CAT I/II で距離が異なる（ILS critical area 保護のため通常 90m/120m クラス）。ゲームでは「待機位置ノード」を単一の stop point として持ち、CAT II 差異は当面無視。⚠要確認: AIP AD2 の holding position 記述。
- 離陸滑走中の航空機が完全に出るまで、後続の進入航空機の着陸許可・地上機の横断を制限する（same runway separation）。FAA JO 7110.65 §3-9-6 は Category I 同士で 3,000 ft / Cat II で 4,500 ft / Cat III で 6,000 ft の間隔を基準とする。
- **ゲーム化方針**: 「物理的占有」「使用予定（計画）」「管制許可」の 3 層を分離して管理する（RUNWAY_SPEC）。

### R1.6 SID / STAR / ILS / ホールディング

- SID: 計器出発手続。標準上昇勾配は 200 ft/NM（FAA TERPS、PBN Doc 8168 は 5%≈306 ft/NM を基本設計勾配に使用）。⚠要確認: PANS-POS/Doc 8168 の数値の正確な引用箇所。
- STAR: 計器進入準備手続。速度制限が高度層ごとに付くことが一般的（例: FL230 以下 250kt — 米規則）。ゲームでは簡略化した「進入準備速度・高度ブリーチ」のみ実装。
- ILS: 通常下滑角 3.0°、CAT I DA(H) は 200ft 程度（RJOO 32L の published DA(H) は約 281ft MSL / 250ft height）。ゲームでは「glideslope 追従 + 復行判定高度」の単純化モデル。
- ホールディング: 標準パターンは右旋回、速度上限が高度帯で変わる（14,000ft 以下 200kt など）。⚠要確認: ICAO PANS-ATM holding speed limits の正式引用。ゲームでは進入待ちは「レーダーベクトル・round」を主に使い、holding パターンは将来拡張。
- 出典: [FAA TERPS/aviation.stackexchange 経由の TERPS 引用](https://aviation.stackexchange.com/questions/64333/when-does-the-mandatory-minimum-climb-gradient-during-an-instrument-departure-procedure-end)、[ILS Wikipedia](https://en.wikipedia.org/wiki/Instrument_landing_system)。

### R1.7 復行 (go-around) と尾翼乱気流・後方乱気流

- Go-around は missed approach 手続に従い再上昇 → 通常 APP の re-entry 経路に戻る。物理的にテレポートせず連続的に再進入する。
- Tailwind turbulence（後方乱気流 wake turbulence）: ICAO Doc 4444 §8.7.3 の距離基準（surveillance 使用時、approach/departure phase）:

| 先行 | 後行 | 距離 |
|---|---|---|
| HEAVY | HEAVY | 7.4 km (4.0 NM) |
| HEAVY | MEDIUM | 9.3 km (5.0 NM) |
| HEAVY | LIGHT | 11.1 km (6.0 NM) |
| MEDIUM | LIGHT | 9.3 km (5.0 NM) |

- 時間基準（非 surveillance arrival）: MEDIUM behind HEAVY 2 分、LIGHT behind HEAVY/MEDIUM 3 分等。離陸側: LIGHT/MEDIUM behind HEAVY 2 分、中間地点からの出発は +1 分。
- 出典: [ICAO Doc 4444 (PDF, 16 版)](https://recursosdeaviacion.com/wp-content/uploads/2021/01/icao-doc-4444-air-traffic-management.pdf) §8.7.3.4、[Wikipedia Wake turbulence category](https://en.wikipedia.org/wiki/Wake_turbulence_category)、[FAA JO 7110.65 §3-9-6/3-9-7](https://faa.gov/air_traffic/publications/atpubs/atc_html/chap3_section_9.html)。
- **ゲーム化方針**: wake 間隔は「現実基準の定数」として SAFETY_SPEC に分離し、 difficulty で有効/無効を切り替える。wake 超過は FATAL ではなく WARNING + ペナルティ扱い（現実でも事故ではなくリスク管理）。

### R1.8 レーダー管制間隔（通常）

- RNAV/radar での進入時 minimum radar separation は 3 NM（5.6 km）が一般的（ターミナル）。ILS 同滑走路进入の trailing spacing も 3 NM 級。
- 出典: [FAA JO 7110.65 §5](https://faa.gov/documentLibrary/media/Order/7110.65AA_ATC_Basic_dtd_4-20-23_FINAL.pdf)、[IVAO wiki wake minima](https://wiki.ivao.aero/en/home/training/documentation/Wake_turbulence_separation_minima)。⚠要確認: 日本 AIP/管制運用の radar separation 記述。
- **ゲーム化方針**: 「通常間隔 3 NM」「wake 間隔」を両方データ化し、警告は予測ベース（CONFLICT）と実測違反（VIOLATION）を区別する。

---

## R2. 航空機運動

### R2.1 地上速度類

- Taxi speed: 公式規制はほぼ無いが、運航会社基準で直線 30kt 上限・転換 10kt が事実上の標準（Boeing 推奨 20kt 説、SAFO 09004 の "fast walking speed"）。
  - 出典: [aviation.stackexchange taxi speed](https://aviation.stackexchange.com/questions/426/what-is-the-maximum-taxi-speed-and-who-defines-it)、[Simple Flying](https://simpleflying.com/how-fast-do-planes-taxi/)。
  - ゲーム値: タキシー線直進 12–25kt（機種別）、ターン 8–10kt、プッシュバック 3–5kt。→ ユーザー提示値と整合しており問題なし。
- プッシュバック速度 3–5kt、時間 60–120s は実運用と整合。

### R2.2 進入・着陸速度

- A320 の Vref 級: フルフラップ 130kt / flap3 約 140kt（Vapp = VLS+5〜1/3 wind）。B737NG も同水準。
  - 出典: [flyawaysimulation A320 landing speed](https://flyawaysimulation.com/ask/answers/airbus-a320-landing-speed-simulator/)、[reddit r/MFS A320 speeds](https://reddit.com/r/MicrosoftFlightSim/comments/1rkgy2z/landing_speeds_a320)。
  - ゲーム値: final approach 130–160kt（機種別 Vref + wind compensation 簡略化）、approach phase 210–250kt は速度制御の実務と整合（[IVAO speed control guidance](https://docs.khaleejvacc.net/Training-vMATS/(S3)-Terminal-Controller-Training-vMATS/05.%20Radar%20Vectoring/5.6%20Speed%20Control%20in%20Vectoring): initial 220kt / base 180kt / final 160kt、FAA は final 5NM 内での speed assignment を禁止）。
- 着陸滑走距離: FAA Part 25.125 は 50ft から停止までを landing distance と定義。B737/A320 クラスの実運用接地〜停止は数百 m 級（研究文献あり）。
  - 出典: [FAA HFSTUDY landing performance](https://hf.tc.faa.gov/people/andrew-cheng/2007-a-study-of-normal-operational-landing-performance/full_text.pdf)。
  - ゲーム値: 接地後ブレーキ+スポイラー減速 3–5 m/s^2、停止まで 400–800m（機種別）。

### R2.3 上昇・降下率

- 商用噴射機の climb 1,500–3,000 fpm、descent 1,000–2,000 fpm は概ね実勢と整合。
- SID 標準勾配 200 ft/NM（速度 180kt で約 600fpm 相当）→ 初期上昇は速度依存で計算する方が現実的。ゲームでは「目標高度までの ROCD を性能表+速度から算出」方式を採用（§FLIGHT_MODEL）。
- 出典: [aviation.stackexchange climb gradient](https://aviation.stackexchange.com/questions/64333/when-does-the-mandatory-minimum-climb-gradient-during-an-instrument-departure-procedure-end)。

### R2.4 旋回（水平協調旋回）

- 標準公式（ユーザー提示どおり、正しい）:
  - 半径 r = v² / (g·tan φ)
  - 角速度 ω = g·tan φ / v
- 実務制約: ICAO はホールディングで「bank 25° または 3°/s のいずれか小さい方」を要求。180kt TAS を超えると rate-one turn に 25° 超の bank が必要なため高速機は 25° 上限で回る。
  - 出典: [Wikipedia Standard rate turn](https://en.wikipedia.org/wiki/Standard_rate_turn)、[Pilotinstitute](https://pilotinstitute.com/standard-rate-turns-explained/)。
- ゲーム値: enroute bank ≤25°、terminal vectoring ≤20–25°、最終進入後の旋回なし（ILS は直線）。ターミナル低速域は rate 上限 3°/s。**離陸直後 400ft/1NM までは旋回禁止**（FAA 実務: 400ft AGL above DER まで turn not authorized）→ ゲームの初期上昇制限に反映。⚠要確認: JO 7110.65 の該当節番号。
- タキシング旋回はノーズギア操舵モデル（ノード間経路に沿った最大転換率 + ノードでの taxi-turn）。速度が低いほど小半径 → 「低速時に除算不安定」は ω = v/r 形式に反転して回避する（r_min は機種別最小ターニング半径）。

### R2.5 ILS 進入幾何

- 下滑角 3.0°、threshold crossing height (TCH) 約 15m、CAT I DA(H) 約 200ft AGL。RJOO 32L: LOC 110.1 ISK / GP 334.4、DA(H) 281ft MSL（標高 39ft なので約 242ft AGL）。
  - 出典: [ILS Wikipedia](https://en.wikipedia.org/wiki/Instrument_landing_system)、[AviatData RJOO](https://aviatdata.com/airport/itm.html)。
- ゲーム値: glideslope 3.0° 固定、復行判定は DA(H)（机型差なしで初期は空港データに書く）。

---

## R3. ゲームデザイン

### R3.1 先行タイトル（Boku wa Kōkū Kanseikan 4 など）の操作系一般論

- 商業 ATC ゲームの共通パターン:
  - 航空機クリック/選択 → コマンドパレット（高度・速度・_heading_・進入許可等）を発行。キーボードショートカット併用。
  - フライトストリップ / 進路表示で予測パスを示す。
  - 「時間巻き戻し」「自動進行」は難易度補助として存在するが、判定と物理は同一であるべき（当プロジェクトでは pause/x1–x10 のみ、rewind は将来）。
- ⚠要確認: Boku wa ATC 4 の具体的な操作体系は一次情報（取扱説明書・公式ページ）未取得。商業ゲームの画像・音源・用語はそのまま使わない（独自実装）。
- 長時間プレイ負荷対策として、MVP では「1 シナリオ = 15–30 分・15–20 機」を上限に設計する（ユーザー仕様と一致）。

### R3.2 情報提示と学習曲線

- 初心者の失敗要因は (a) 周波数/席の概念、(b) 許可の順序（進入許可→着陸許可）、(c) 地上の閉塞。チュートリアルはこれを 1 変数ずつ導入する構成が有効（R4 の技術調査と合わせ、チュートリアルは「シナリオデータの一部」として実装可能にする）。
- 警告の重要度段階: INFO（情報）/ CAUTION（予測衝突・接近）/ WARNING（間隔超過・滑走路侵入）/ FATAL（接触・事故 = ゲームオーバー）。4 段階で固定し、色以外（アイコン+音声トーン+ラベル）でも区別する。

---

## R4. 技術

### R4.1 レンダリング

- Canvas 2D: 数十〜100 機 + ラベル + 空港図の静的背景キャッシュで 60fps は十分達成可能（スプライトはオフスクリーン canvas にプリレンダー、動的レイヤーのみ毎フレーム再描画）。
- PixiJS/WebGL: 1000+ スプライトなら有利だが、初期規模では過剰。Three.js orthographic でも 2D は可能だが、カメラ・シーン管理のオーバーヘッドと「2D 専用最適化（label collision, screen-space UI）」の実装コストが増える。→ **Canvas 2D を採用し、Renderer インターフェースで将来 Three.js を差し込める形にする**（ARCHITECTURE §6）。
- 出典: MDN Canvas performance guidance（⚠URL 確定要）、PixiJS docs の "when to use"。

### R4.2 音声

- Web Speech API (speechSynthesis): 無料・オフライン不可（OS 依存 voice）、発話がブラウザ間で大きく異なる、同時発話の制御はキューで自前実装必須。読み上げ完了イベントはあるが信用度が低い → **ゲーム進行は音声完了に依存しない**（ユーザー仕様と一致）。
- プリ生成音声: 品質は良いがライセンス・サイズ問題。初期は不採用。外部 TTS API は「paid API 不要」制約に抵触するため不採用。
- 方針: Web Speech API + フォールバック（発話不可環境ではテキストの radio log のみで正常動作）。

### R4.3 決定性シミュレーション

- fixed timestep (0.1s sim tick) + 明示的疑似乱数 (seeded PRNG, e.g. mulberry32/sfc32)。Math.random 禁止、日付・wall clock は engine に渡さない（clock を注入）。
- Node と browser で同一結果: float64 演算の同一順序を保証するため、集約ループの順序固定とテストでの golden hash を採用。⚠要確認: IEEE754 の環境非依存性は保証されるが、Math.* 超越関数のブラウザ差が存在しうる → engine コアでは加算・三角関数自前 LUT または多項式近似を使う選択肢を FLIGHT_MODEL に記載。

### R4.4 スケール参考値（Itami）

- RJOO: 標高 39ft、ARP 34°47'2"N 135°26'23"E、RWY A (14L/32R) 1,828×45m、RWY B (14R/32L) 3,000×60m、平行滑走路間隔約 1,200m、ILS は 32L のみ（CAT I、DA(H) 281ft MSL）、運航時間 07:00–21:00、**1 日 370 発・到着は時 18 発上限**。
  - 出典: [SKYbrary RJOO](https://skybrary.aero/airports/rjoo)、[OurAirports RJOO runways](https://ourairports.com/airports/RJOO/runways.html)、[Kansai Airports 公式](https://www.kansai-airports.co.jp/en/business/airports-itm/)、[Wikipedia Itami](https://en.wikipedia.org/wiki/Osaka_International_Airport)、[AviatData RJOO](https://aviatdata.com/airport/itm.html)。
- ゲームのピーク時フロー設計: 実運用 18 arr/h + dep で約 30 発/h → シナリオ「30 分 15–20 機」は現実の約半分（ゲームとして緩やか）。妥当なレンジ。

### R4.5 現行安定版ツールチェーン（2026-12-04 時点、npm registry で確認）

| パッケージ | 最新安定版 |
|---|---|
| typescript | 7.0.2（Go ネイティブポート、[公式発表](https://devblogs.microsoft.com/typescript/announcing-typescript-7-0/)。7.1 まで programmatic API 不安定 → ESLint 系が未対応の可能性に注意） |
| vite | 8.4.1（Rolldown ベース、[Vite 8 発表](https://vite.dev/blog/announcing-vite8)） |
| vitest | 5.1.2 |
| react | 19.3.1 |
| zustand | 5.1.0 |
| playwright | 1.65.2 |
| three | 0.187.0（Phase 9 まで導入しない） |
| zod | 4.6.7 |

- ⚠要確認: TypeScript 7 と typescript-eslint の対応状況。未対応なら `typescript@6` を開発ツール用に併用するフォールバックを TECH_STACK に記載済み。

---

## R5. データソース（空港・気象）

| ソース | 用途 | ライセンス/注意 |
|---|---|---|
| OurAirports (ourairports.com) | 空港基本情報・滑走路寸法 | ODbL。クレジット必要 |
| OpenStreetMap | 誘導路形状の下書き | ODbL。クレジット必要 |
| Japan AIP (JRCC) | 手続・ILS・SID/STAR 一次資料 | 利用規約確認要（再配布制約あり）。ゲーム数値は「AIP 参照の独自簡略化」として記録 |
| Flightradar24 / 空港統計 | 時間帯別の発着分布 | データの利用条件確認要。参考のみ |
| Wikipedia / SKYbrary | 概要把握 | 一次資料への導線として使用 |

**方針**: ゲームに組み込む空港 JSON はすべて `source` フィールドを持ち、`"observed"`（公開実測）と `"inferred"`（ゲーム簡略化・推定）を区別する。ODbL 由来の幾何はファイル単位でクレジットを data/ATTRIBUTION.md に記録する。

---

## R6. 未解決の調査課題（設計レビューまでに潰す）

1. Boku wa ATC 4 の操作系の一次情報（チュートリアル設計の参考）。
2. 日本 AIP の GEN 005/管制用語の日英対照（radio 文言の正確性）。
3. ICAO holding speed limits・vectoring 速度下限の正式引用。
4. RJOO のタキウェイ形状の実測（OSM から抽出して「inferred」扱いで整形）。
5. TypeScript 7 と lint ツールチェーンの対応状況。

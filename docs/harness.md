# uma-memo のハーネス

エージェント（または人）に変更を頼んでから PR が上がるまでを支える仕組み全体の設計。
何を作るかの伝え方から、どこに書いてよいか、どう見せるか、何を操作してよいか、
どう確かめるか、良かったかをどう判断して次に活かすかまでを、6つの層に分けて決める。

- 作成日: 2026-09-23 / 最終更新日: 2026-12-12
- **読む場面:** ハーネスの仕組みそのものを変えるとき。lint の規則・検査を足すとき。
  日々の作業では読まなくてよい（要ることは AGENTS.md の目次から各文書へ）
- **ここに無いもの:** 作業の手順と完了の条件は [AGENTS.md](../AGENTS.md)、検証の仕組みの使い方は [testing.md](./testing.md)、
  評価の手順と観点は [evaluation.md](./evaluation.md)、レビューの手順と観点は [review.md](./review.md)、
  依存の向きの表と機能の並びは [architecture.md 第2章](./architecture.md)、見た目の決まりは [design-system.md](./design-system.md)、
  何を作るかは [product.md](./product.md)

---

## 0. 目的と、層の分け方

**人に回すのは「見た目と使い心地が意図どおりか」の判断だけにする。**

機械で確かめられることは、PR が上がる前に全部機械で確かめ終えている状態を作る。
適用する依頼の範囲は [AGENTS.md「目指す状態」](../AGENTS.md#目指す状態) に従う。
検証を完了できない場合は [testing.md 1-2](./testing.md#1-2-検証を完了できないとき) に従い、未完了として引き継ぐ。
そのために、エージェントが迷ったり間違えたりする場所を6つに分け、層ごとに
「正はどこに書いてあるか」「機械がどこまで強制するか」「人は何を判断するか」を決める。

```
┌────────────────────────────────────┐
│ 1. Goal / Product Context          │  何を・なぜ作るか
├────────────────────────────────────┤
│ 2. Architecture Constraints        │  どこに・どう実装してよいか
├────────────────────────────────────┤
│ 3. Design System                   │  どう見せるか
├────────────────────────────────────┤
│ 4. Tools / Runtime                 │  何で開発・検証を動かすか
├────────────────────────────────────┤
│ 5. Verification                    │  正しく動くか
├────────────────────────────────────┤
│ 6. Evaluation / Feedback Loop      │  良い UI・UX なのか
└────────────────────────────────────┘
```

上の3層は「書く前に知っておくこと」、第4層は「書く・確かめるための実行環境」、第5・6層は「書いたあとに確かめること」。
第6層で見つかった指摘は、同じ指摘が二度と来ないように上の層の規則へ戻す（→ 6-4）。
6層の知識を、エージェントがどの順でどこから読むかは第7章「コンテキストの設計」で決める。

```mermaid
flowchart LR
    subgraph before["書く前"]
        L1["1 目的<br/>product.md / issue テンプレート"]
        L2["2 構造の制約<br/>（ESLint boundaries: まだ無い）"]
        L3["3 デザインシステム<br/>shadcn + トークン"]
    end
    subgraph during["書いている間"]
        L4["4 実行環境と操作<br/>Dev Container / pnpm scripts / 権限"]
    end
    subgraph after["書いたあと"]
        L5["5 検証<br/>pnpm run verify / screens"]
        L6["6 評価<br/>Evaluator・レビュアー / 人 / 実利用"]
    end
    L1 --> L2 --> L3 --> L4 --> L5 --> L6
    L6 -. "同じ指摘が2回来たら規則に昇格" .-> L1
    L6 -.-> L2
    L6 -.-> L3
    L6 -.-> L5
```

### 各層の現状

| 層 | 正（どこに書いてあるか） | 機械の強制 | 現状 |
| --- | --- | --- | --- |
| 1 目的 | README / product.md / ux.md / `.github/ISSUE_TEMPLATE/` | なし | 仕様・頼み方の型（1-4）・使う人と場面と判断の物差し（ux.md）はある。原則 P1〜P7 は 1-3 の草案のままで、product.md に上がっていない |
| 2 構造 | architecture.md 第2章 | **一部**（パッケージ単位の禁止は `lint` で止まる。ファイル間の向きと横の軸は言葉の約束） | 違反がある（→ 2-5） |
| 3 見せ方 | design-system.md / `layout.css` / `components/ui/` | なし | パレットの生の色指定が数百箇所残る。shadcn のトークンが半分しか使われていない |
| 4 操作 | AGENTS.md「コマンド」/ README.md「セットアップ」 | `.claude/settings.json` の deny / `.codex/rules/`（4-3） | Dev Container と `pnpm run setup` は稼働中。本番に触るコマンドは権限で止める（すり抜けの穴は 4-3）。hook はまだ無い |
| 5 検証 | testing.md | `pnpm run verify` / CI | 稼働中 |
| 6 評価 | evaluation.md / review.md | `pr-body.yml`（評価の欄と、`review:plan` が選んだレビュアーの結果があるか） | Evaluator と分野ごとのレビュアーが PR の前に見る。指摘を規則に戻すのは人の判断（6-4） |

**機械の強制が無い層は、エージェントが読み落とした時点で破られる。** この設計の中心は、
第2層と第3層の約束を ESLint に落とし、`pnpm run lint`（＝ `verify` と CI）で止めることにある。
どの層をどの順で入れるかは第9章。

---

## 1. Goal / Product Context — 何を・なぜ作るか

### 1-1. 役割

エージェントが「この変更で誰の何が良くなるか」を知った状態で書き始めるようにする。
これが無いと、指示の字面は満たしているが使う場面に合わない画面ができる
（例: スマホで観戦しながら書くのに、横に長いフォームを作る）。
第6層の評価も、ここに書いた原則を物差しにする。

### 1-2. 正の置き場

| 文書 | 中身 | 状態 |
| --- | --- | --- |
| [README.md](../README.md) | 何のアプリか・いまのフェーズ | ある |
| [product.md](./product.md)（旧 design.md） | 要件・やらないこと（画面ごとの仕様は pages.md、データモデルは data-model.md） | ある |
| [ux.md](./ux.md) | 使う人と場面（第1章）、画面の構成・導線・state を決める物差し（第2章） | ある |
| product.md の冒頭 | UX 原則（1-3） | **まだ無い**（足す） |
| `.github/ISSUE_TEMPLATE/` | 変更の頼み方の型（1-4） | ある |

product.md は仕様の詳細で長いので、UX 原則は冒頭の1画面に収め、エージェントが最初に読む入口にする。

### 1-3. UX 原則（草案）

product.md・pages.md とこれまでの PR で下された判断から拾った。番号は PR や Evaluator の評価（→ [evaluation.md 第3章](./evaluation.md)）から
`P3` のように引くためのもの。

| # | 原則 | 根拠 |
| --- | --- | --- |
| P1 | **ふりかえりは1画面・1送信。** 全頭分を1画面で書き、1回で保存する | pages.md の `/races/[id]` |
| P2 | **既定は閉じる。** 他人のメモはどこにも出ない。共有は1件ずつ、明示の操作で | product.md 第2章 2-2 |
| P3 | **時間で入口を分ける。** 開催前は予想、開催後はふりかえり。その時に要らない操作は出さない | pages.md の `/races/[id]/preview` |
| P4 | **毎回踏む導線だけ出しっぱなし。** それ以外は畳む（アカウントメニュー、`⋯`） | pages.md 1-2 の共通ナビ（下の帯は3つ＋メニュー、残りは畳む） / 共有や予想画面の操作を `⋯` に畳んだ変更 |
| P5 | **スマホで書ける。** 390px で横にはみ出さず、片手で押せる | 画面カタログの mobile 幅 |
| P6 | **書きかけを失わない。** 送信前に画面を離れても戻せる | `DraftKeeper` |
| P7 | **色だけに意味を持たせない。** 枠・印・グレードは必ず文字も出す | `BracketBadge` のコメント |

これは草案で、正にするのは product.md の冒頭に入れる PR で人が確かめてから（第9章 #5）。
それまでは Evaluator の Product の観点も、この草案を物差しにする。

### 1-4. 頼み方の型 — issue テンプレート

指示が「〜を直して」だけだと、エージェントは受け入れ条件を自分で作るしかない。
issue を次の型で書けば、そのまま PR の「なぜ」と第6層の評価の物差しになる。
Lead が Issue から作業を始めるときの入力にもなる（[orchestration.md](./orchestration.md)）。

型の正は `.github/ISSUE_TEMPLATE/change.yml`（GitHub の「変更の依頼」のフォーム）。項目と説明はそちらを見る。
場面と受け入れ条件を必須にし、受け入れ条件を E2E か画面カタログの1行に落とせる粒度で書かせるのが、この型の要。

空の Issue（テンプレートを使わない作成）は許す（`.github/ISSUE_TEMPLATE/config.yml`）。6-5 のとおり、使っていて引っかかったことを
「場面」と「困っていること」だけで残す使い方を、受け入れ条件が必須のフォームで塞がないため。清書するときにフォームの型へ直す。

### 1-5. 機械の強制

この層は文章なので機械では止めない。代わりに、PR テンプレートの「なぜ」に
関係する原則の番号を書かせ、第6層の Evaluator と人のレビューで見る
（テンプレートへの追記は第9章 #5 で入れる。今のテンプレートには無い）。

---

## 2. Architecture Constraints — どこに・どう実装してよいか

### 2-1. 役割

「この処理はどのファイルに書いてよいか」「どこからどこを import してよいか」を
**CI で止める**。architecture.md 第2章の依存の向きのうち、パッケージ単位の禁止は `lint` で止まる。ファイル間の向きと横の軸はいま言葉の約束だけで、実際に破られている（→ 2-5）。
エージェントは近くにある既存コードを真似て書くので、一度破られた約束はそのまま増える。

依存の向きは **縦（層）と横（機能）の2軸**で決め、どちらも一方向にする。

### 2-2. 規則の中身 — architecture.md 第2章

**import してよい先の表と機能の並びは [architecture.md 第2章「依存の向き」](./architecture.md) を正にする。**
エージェントが書くときに読むのはそちらで、この文書は「どう止めるか」だけを持つ。
boundaries の設定（機能の順序の配列を含む）は architecture.md の表と並びから作り、両者を揃える。
ルート（`src/routes/`）は機能を組み合わせる場所なので、横の軸の制約は受けない。

パッケージ単位の禁止（`@sveltejs/kit`・`$app/*`・`drizzle-orm`・`arctic`・`#lib/server` を使ってよい場所）は
**入っている**（`eslint.config.js`。ESLint 標準の `no-restricted-imports` を `files` ごとに掛けた。表は architecture.md 第2章）。
ブロックの分け方の注意は `eslint.config.js` の注釈にある。
ファイル間の向きと横の軸は次の 2-4 のプラグイン（まだ無い）で見る。

### 2-3. 機能をディレクトリで表す

ファイル名から機能を推すのは規則に書けないので、
component と utils は architecture.md 第2章の機能の並びに合わせたディレクトリ（`components/races/` など）に移す。
共有のもの（`components/ui/`・`AccountMenu` などの shell、`utils` の `date` / `redirect` / `role`）は shared のディレクトリに置く。
service はもともと1機能1ファイルなのでそのまま。どのファイルをどこへ移すかの一覧は、移す PR で作る。

どのディレクトリにも当たらないファイルは `boundaries/no-unknown-files` で落とす。
新しいファイルを足すときに、どの層・どの機能かを決めることを強制するため。

### 2-4. 検査の仕組み — eslint-plugin-boundaries（まだ無い）

`eslint-plugin-boundaries` を入れ、`pnpm run lint` の中で回す。CI の「整形と lint」の段で
そのまま止まるので、ワークフローは変えない。

**dependency-cruiser ではなくこれを選んだ理由。** 両方をこのリポジトリに当てて比べた。

| | dependency-cruiser 18.4 | eslint-plugin-boundaries 7.2 |
| --- | --- | --- |
| `.svelte` の読み方 | Svelte コンパイラに通してから読む | svelte-eslint-parser の構文木をそのまま読む |
| `.svelte` の `import type` | **コンパイルで消えて見えない** | 見える |
| `PastRuns.svelte` → `services/races` の違反（当時あったもの） | **検出できない** | 検出した |
| 実行の場所 | 別コマンド・別の段 | `pnpm run lint` に入る。エディタにも出る |
| 循環の検出 | ある | 無い（順位で並べるので要らない） |

画面側からサーバーの型を引く違反が実際にあり、それを見逃すツールでは目的を果たせない。

規則の書き方の骨子（v7 の書式で動くことを確認済み）:

```js
settings: {
  'import/resolver': { typescript: { project: './tsconfig.json' } }, // #lib（package.json の imports）を解決する
  'boundaries/elements': [
    // capture は pattern の * を順に拾う
    { type: 'component', pattern: 'src/lib/components/*/*.svelte', capture: ['feature'] },
    { type: 'service', pattern: 'src/lib/server/services/*.ts', capture: ['feature'] },
    // …層ごとに1行
  ],
  'boundaries/ignore': ['**/*.spec.ts'] // テストは対象の隣に置くので規則の外に出す
},
rules: {
  'boundaries/dependencies': [2, { default: 'disallow', policies: [
    ...layerPolicies,     // architecture.md 第2章の縦の表
    ...featurePolicies    // 同じく横の並びから生成。左 → 右 を disallow
  ] }],
  'boundaries/no-unknown-files': 2
}
```

試して分かった注意点:

- **policies は後ろに書いたものが勝つ。** 機能の禁止（disallow）は層の許可（allow）より後ろに置く
- `captured` に `{ anyOf: [...] }` を書くとプラグインが落ちる。1機能1 policy で生成する
- spec ファイルを `ignore` しないと `notes.spec` という機能として扱われる
- `mode: 'full'` は非推奨。`partialMatch: false` を使う

違反のメッセージには policy の `message` で「なぜ駄目か・どこに置けばよいか」を返す。
エージェントはエラー文を読んで直すので、規則名だけより直りが早い。

### 2-5. 今ある違反

**規則を入れる PR で、`pnpm run lint` が出す違反を全部直す**（件数が少ないので、抑制して先送りしない）。
固定の一覧はコードが動くとすぐずれるので持たない。パッケージ単位の禁止はもう入っていて、当てたときに出た違反（admin ルートの SQL・`PagedList` の置き場・Google ログインのルートの `arctic`）は直した。
boundaries 待ちで残るのは次の1件。

- `src/lib/server/services/notes.ts` が `utils/dashboard` の型（`WatchSourceRow`）を使う（notes → dashboard の向き。横の軸なので型を notes 側に置く）

どの機能にも割り当てていない service（第8章）は、所属を決めるまで機能の規則を当てられない。

### 2-6. ランタイム上の約束との関係

architecture.md 第0章「守ること」のうち、この層の規則で止まるようになるものと、残るもの。

| 約束 | 止め方 |
| --- | --- |
| サービス層は SvelteKit を import しない | **規則で止まる**（2-2。パッケージの禁止） |
| 画面側はサーバーのコードを型ですら import しない | **規則で止まる**（2-2。`import type` も、`../server` のような相対パスも止める） |
| 認証の判断は `hooks.server.ts` に閉じる | 一部。`auth` を import してよいのを endpoint に限る |
| `lib/server/mcp` は SvelteKit・auth・`drizzle-orm` を import しない | **規則で止まる**（2-2。パッケージの禁止。`../auth` の相対パスも止める。ファイル間の向きは boundaries 待ち） |
| メモを読む関数は `viewerId` を必須で受け、WHERE に入れる | 規則では止まらない。単体テストと E2E（他人の id で開けない）で見る |
| D1 クライアントはリクエストごとに作る | 規則では止まらない。`createDb` をモジュールスコープで呼ぶのを `no-restricted-syntax` で止めるのが候補 |
| 1リクエストの D1 クエリは10以内 | 第5層で数える（→ 5-4） |

ほかの約束（`/mcp` は Bearer だけ、Worker は外部のデータ元へ行かない、など）の止め方は、boundaries を入れる PR で決める。

---

## 3. Design System — どう見せるか

### 3-1. 役割

エージェントが画面を書くときに、色・大きさ・部品を**選ぶだけ**で済むようにする。
いまは `text-gray-500` のような生の色が数百箇所あり、画面ごとに少しずつ違う灰色や赤が
使われている。エージェントは近くの画面を真似るので、揺れはそのまま増える。

shadcn-svelte を前提に「① トークン → ② shadcn の部品 → ③ ドメイン部品」の3段で組み、
**下の段にあるもので済むなら上の段を作らない。**

### 3-2. 決まりの中身 — design-system.md

**トークンの表・部品の選び方・ドメイン部品の一覧・大きさと文言の決まりは
[design-system.md](./design-system.md) を正にする。** この文書は、その決まりを
どう止めるか（3-3）と、今の生の色をどう移すか（3-3 の後半）だけを持つ。

要点:

- 色は意味で呼ぶ。shadcn のトークン（`text-muted-foreground`・`border-border`・`bg-muted`・`destructive`）で足りないものは
  アプリ固有のトークン（`--warning`・`--success`・`--info`・`--bracket-1〜8`・`--grade-g1〜g3`・`--text-2xs`）として足す
- 枠色とグレードは外の世界で決まっている色なので、トークンにして1箇所に閉じ込める
- `components/ui/` は `pnpm exec shadcn-svelte add` で入れ、手で直さない。素の `<button>` `<select>` `<textarea>` を書かない
  （画面側にまだ残っている）

### 3-3. 機械の強制（まだ無い）

| 決まり | 止め方 | 確認 |
| --- | --- | --- |
| 素の `<button>` `<select>` `<textarea>` を画面に書かない | `svelte/no-restricted-html-elements`（eslint-plugin-svelte に入っている） | 規則があることは確認済み |
| パレットの色名を使わない（`(bg\|text\|border\|ring\|fill)-(gray\|red\|…)-\d+`） | `eslint-plugin-better-tailwindcss` の `no-restricted-classes` | **未確認**。Svelte 5 と Tailwind v4 で動くかを実装の PR で最初に確かめる。動かなければ正規表現で探す小さなスクリプト（`scripts/check-design.ts`）を `lint` に足す |
| 任意値（`text-[11px]`）を使わない | 同上 | 同上 |
| `components/ui/` を手で直さない | 規則では止めない。lint の対象外にしてあるので、差分があれば PR で見て分かる | — |

`<input>` は止めない。多くはフォームの `type="hidden"` で、要素名だけでは
区別できないため。hidden 以外は置き換えの PR で `Input` に寄せる。

**置き換えは「見た目が変わらない」ことを機械で確かめながら進める。**
生の色を同じ値のトークンに置き換える PR は、`pnpm run screens <機能名> after` で
**残る画像が0枚**になるはず（→ [testing.md 5-1](./testing.md)。変わらなかった組は自動で消える）。1枚でも残れば
置き換えを間違えている。デザインの変更と置き換えを別の PR にするのはこのため。

**既存の違反は ESLint の一括抑制で凍結してから直す。** 数百箇所を1つの PR で直すと
見比べられないので、規則を入れる PR で `eslint --suppress-rule` により今ある違反だけを
`eslint-suppressions.json` に記録する。新しい違反は即座に落ち、記録された違反は
画面ごとの置き換え PR で減らしていく（`--prune-suppressions` で記録も減る）。
記録の件数は増やさない、を約束にする。

---

## 4. Tools / Runtime — 何で開発・検証を動かすか

### 4-1. 役割

人とエージェントが同じ実行環境で「何を叩けば何が分かるか」を知っていて、
「叩いてはいけないもの」は叩けないようになっている状態を作る。

### 4-2. 操作面

コマンドの一覧は [AGENTS.md「コマンド」](../AGENTS.md#コマンド) と `package.json` の `scripts` が正。
ここには、操作面をそろえる理由と、これから足すものを書く。

**`pnpm run preview:e2e`。** E2E と同じビルドと D1 で上げるコマンド。
開発サーバー（`.dev.vars` に `MOCK_AUTH="1"` を置いた `pnpm run dev`）は手元の D1 を見るので、エージェントがブラウザで
触った画面とキャプチャの画面が一致しない。E2E の webServer（`playwright.config.ts`）と同じ
定義を `scripts/preview-e2e.ts` にまとめ、単独でもキャプチャと同じ状態を操作できる。
`.claude/launch.json` にも同じサーバーを `preview-e2e` として載せ、Claude Code デスクトップの Preview から上げられる。
`pnpm run preview:e2e` を挟まず `node --experimental-strip-types scripts/preview-e2e.ts` を直接起動するのは、`pnpm run` が受けた SIGTERM を子に渡さず、
PID だけを止めると workerd がポートに残るため（#206 で確かめた。`scripts/preview-e2e.ts` は受けたシグナルを子まで渡す）。
ポートは `env` の `E2E_PORT` と `port` を 4173 にそろえ、`autoPort: false` でぶつかったら誤りにする（Preview は script の中のポートを移せない）。

### 4-3. 叩いてはいけないもの — 言葉から権限へ

本番に触るコマンド・PR のマージ・force push と `main` への push を、文章の約束（architecture.md 第0章・[orchestration.md 第0章](./orchestration.md)）に加えて
エージェントの権限設定で止める。Orca はどちらのエージェントも確認なしで起動するので、確認のダイアログには頼れない。

| エージェント | 置き場 | 止まり方 | 止まらないもの |
| --- | --- | --- | --- |
| Claude Code | `.claude/settings.json` の `permissions.deny` | `*` はどこにでも置け、`&&` でつないだコマンドも1つずつ見る（パイプを含むと当たり方が変わる。下の箇条）。確認を飛ばすモードでも拒否する。保存すれば効く（少し遅れることがある。下） | `sh -c '...'` などで包んだもの、`gh api graphql` の `mergePullRequest` でのマージ、`node … scripts/odds-update.ts`（下の `odds:update`）、`main` への push のうち下に挙げた形 |
| Codex | `.codex/rules/uma-memo.rules` の `forbidden` | コマンドの先頭一致。`&&` でつないだものも分解して見る。`--dangerously-bypass-approvals-and-sandbox` を付けた `codex exec` でも、Orca が起動する対話の Codex でも拒否した（#205 の試運転） | 引数の途中に出るもの（`wrangler d1 execute … --remote` など）、`gh api` でのマージ、`git -C <dir> push`、`sh -c '...'` で包んだもの |

- 2つの置き場は書き方が違うだけで、止めたいものは同じ。変えるときは両方を揃える。script は `pnpm run <名前>`・`pnpm <名前>`（pnpm は `run` を省いても実行する）・`npm run <名前>` のどれでも止める
- Claude Code の `*--remote*`・`*db:migrate:remote*` などは、`grep` の検索語のように文字列として入っているだけでも拒否する。そのときの扱いは AGENTS.md「読み落とすと事故になること」
- **Claude Code は、パイプ（`|`）を含むコマンドを `&&` でつなぐと、後ろのコマンドの語にも deny が当たる。** 仕組みは分かっていない。害の無い形で見たこと:

  | コマンド | 結果 |
  | --- | --- |
  | `git push --dry-run origin <作業ブランチ> 2>&1 \| tail -1 && echo "--base main --head x"` | 規則に `git push * main *`（` main` のあとに語が続く形を宛先に依らず止める）を置くと拒否される（後ろの ` main ` に当たる）。今の規則には置いていない |
  | 同じもので後ろを `echo done` にする／パイプを外して `&& echo "a main b"` にする | 通る |
  | `true \| cat && gh pr merge --help` | 拒否（パイプの後ろの merge も止まる） |

- **`main` への push は、`main` で終わる形と `origin` を名指しした形で止める**（`git push * main`・`git push *:main`・`git push *origin main *`・`git push *origin *:main *`・`git push *refs/heads/main*`）。
  ` main` のあとに語が続く形を `origin` に絞るのは、上の当たり方で、つないだほかのコマンドの ` main `（`gh pr create --base main` など）にまで当たり、正しい push が止まるため。
  `main` のブランチ保護は管理者が素通りでき、手元の認証情報は持ち主のものなので、この規則が最後の止め。
  - 止まることを `--dry-run` で確かめた形: `git push origin main`・`git push -u origin HEAD:main`・`git push origin <ブランチ> main`・`git push origin --no-verify main`・`git push <URL> main`・`git push origin HEAD:refs/heads/main`・`git push origin main --no-verify`・`git push -u origin HEAD:main --no-verify`
  - 止まらないもの: `origin` 以外の remote や URL に向けて ` main` のあとに語を続けた形（`git push <URL> main --no-verify`）、
    `main` にいるときの引数なしの `git push` と `git push -u origin HEAD`。つないだコマンド全体が ` main` で終わると、まだ誤って当たる。
    だから push と PR の作成は単独のコマンドで叩く（CLAUDE.md）
  - 規則を保存してから効くまで少し間があることがある。確かめるときは同じものを2回叩く

- **Codex には `git push` を丸ごと禁じている。** 先頭一致では「force だけ」「`main` だけ」を書き分けきれないうえ、Codex は Worker としてだけ使い、push は Lead が行うため（orchestration.md 第4章）
- `odds:update` は `--local` が無ければ、ほかにどんな引数を付けても、`node … scripts/odds-update.ts` で直接呼んでも本番の D1 を書く。
  Claude Code で止めているのは引数なしの `pnpm run odds:update`・`pnpm odds:update` だけで、Codex では止めない（先頭一致だと `--local` まで止まるため）。手元に認証情報が無いので構造で失敗する
- 確かめ方: Claude Code は、止まらなくても害の無い形（`--help`・`--dry-run`・`echo`）を叩いて拒否されることを見た。
  Codex は `codex execpolicy check -r .codex/rules/uma-memo.rules <コマンド>` で一致を見て、承認なしで起動した `codex exec` と Orca の Worker で拒否されることを見た

**最後の防波堤は構造のほう**で、Cloudflare の API トークンは手元にも、PR で走るワークフロー（`ci.yml`・`pr-body.yml`）にも無い。
持っているのは、main か人・Worker の起動でしか走らないワークフロー（`deploy.yml`・`data-import.yml`・`odds-update.yml`・`staging.yml`）だけ。

### 4-4. 書いている間の即時の手応え — hook（まだ無い）

`verify` は数分かかるので、層の違反に気づくのが遅れる。ファイルを書いた直後に、
そのファイルだけを整形して lint する hook を置く。

```jsonc
// .claude/settings.json の hooks（案）
"PostToolUse": [{
  "matcher": "Edit|Write",
  "hooks": [{ "type": "command", "command": "node scripts/hook-lint-file.ts" }]
}]
```

`scripts/hook-lint-file.ts` は、書かれたファイルが `src/` 以下なら `prettier --write` と
`eslint` をそのファイルにだけ掛け、違反があれば出力をエージェントに返す。
第2層・第3層の規則がここで効くので、import を1行書いた時点で「その向きは駄目」と分かる。

### 4-5. 実行環境の前提

- [`.devcontainer/devcontainer.json`](../.devcontainer/devcontainer.json) は、人・Claude Code・Codex・CI の環境差を減らすための第4層 **Tools / Runtime** であり、検証の合否は決めない。
  中身と起動方法、Dev Container が無いときの代替手順は [README.md「セットアップ」](../README.md#セットアップ) を正にする
- 検証の入口 `pnpm run verify` と CI の検査は第5層 **Verification** に置く。Dev Container の作成や `setup` の成功を `verify` の代わりにしない
- 本番 D1・シークレット・デプロイの権限を Dev Container に渡さず、自動セットアップでも実行しない
- Windows と Linux の両方で動くこと。script は `node --experimental-strip-types` で書き、シェルに依存しない

---

## 5. Verification — 正しく動くか

稼働中。**仕組みの説明と使い方は [testing.md](./testing.md) を正にする**（テストの置き場、E2E 専用の D1、seed、
画面カタログ、キャプチャの撮り方と比べ方、決定性の約束、限界）。この文書は、なぜこう組んだかの要点と、これから足す検査だけを持つ。

### 5-1. 組み方の要点

- **1コマンドで全部確かめられる。** `pnpm run verify` が green なら、型・整形・lint・単体テスト・
  E2E（画面が開けること、認可、CSRF を含む）は通っている。CI は同じものに `data:check` を足して回す
- **キャプチャは誰が撮っても同じになる。** E2E 専用の D1 を毎回 seed から作り直し、手元の開発データを写さない
- **見せるのは変わった画面だけ。** after を before と画素で比べ、変わらなかった組は消す
- 第2層・第3層の規則が入ると、`pnpm run lint` に「層と機能の依存の向き」「トークンと部品の使い方」が加わる

### 5-2. 全体の流れ

手順は [AGENTS.md「作業の手順」](../AGENTS.md#作業の手順) が正。評価の要否は [evaluation.md 第0章](./evaluation.md#0-評価が必要な変更)、
レビューは [review.md 第0章](./review.md#0-いつ頼むか)、検証できないときは [testing.md 1-2](./testing.md#1-2-検証を完了できないとき)。

### 5-3. 画面カタログに足す検査（まだ無い）

`screens.e2e.ts` は全画面を2幅で開いているので、1画面ごとに見られる UI の品質はここに足すのが安い。

| 検査 | やり方 | 落とす基準 |
| --- | --- | --- |
| アクセシビリティ | `@axe-core/playwright` を各画面に掛ける | 重大度 `critical` / `serious` だけ。`moderate` 以下は PR に件数を出すだけ |
| 押せる大きさ（P5） | mobile 幅で `a, button, [role=button], input, select, textarea` の外接矩形を測る | 24px 四方未満（WCAG 2.2 の 2.5.8）。インラインの文中リンクは除く |

どちらも初回は既存の違反が出るはずなので、画面ごとの許容リストを `screens.ts` に持たせて
始め、減らしていく（第3層の一括抑制と同じ考え方）。

### 5-4. 1リクエストの D1 クエリ数（まだ無い）

[architecture.md 7-1](./architecture.md) の「1リクエストの D1 クエリは10以内」はいま機械で見ていない。
E2E のビルドだけで、リクエストごとのクエリ数を応答ヘッダ（例: `x-uma-memo-queries`）に載せ、
`screens.e2e.ts` で10以下を確かめる。

- 数えるのは `createDb` に渡すリクエストごとの observer（`locals.monitor.onQuery`）で行う。リクエストごとに作るので
  数もリクエストに閉じる（モジュールスコープに持たない、の約束と両立する）
- ヘッダを付けるのは `wrangler dev --var E2E:1` のときだけ。`MOCK_AUTH` と同じく、
  本番のビルドでは分岐ごと消える形にする

### 5-5. CI の構成

手元の `pnpm run verify` と CI は同じものを回す（CI はそれに `data:check` を足す。E2E は、手元は文書だけ、CI は `data/` と文書だけの変更で飛ばす。→ [testing.md 第1章](./testing.md#1-何をどこで確かめるか)）。**CI にしか無い検査を作らない**（手元で再現できないと直せない）。
PR 本文の検査も、手元で `pnpm run pr:check` として回せる。

| ワークフロー | ジョブ | 回すもの |
| --- | --- | --- |
| `ci.yml` | 検証 | `data:check` → `check` → `lint`（Prettier・ESLint・`docs:check`）→ 単体テスト |
| `ci.yml` | E2E | `test:e2e`（画面カタログを含む）。キャプチャを artifact `screens` に上げる。一部の PR では飛ばす（[testing.md 第1章](./testing.md#1-何をどこで確かめるか)） |
| `pr-body.yml` | 欄が埋まっているか | `scripts/check-pr-body.ts`。テンプレートの欄が空でないかと、選ばれたレビュアーの結果があるか（[review.md 第6章](./review.md)） |

ほかのワークフロー（デプロイ・出走馬データの投入・オッズ・出走馬の取得・ステージング・監視）は [operations.md](./operations.md) と [monitoring.md](./monitoring.md)。

これから lint と E2E に入るもの（ワークフローは変えずに、中身が増える）:

| 層 | 入るもの | 入る場所 |
| --- | --- | --- |
| 2 | 層と機能の依存の向き（boundaries）・パッケージの禁止 | 検証 / lint |
| 3 | パレットの色名・任意値・素の操作部品の禁止 | 検証 / lint |
| 5 | axe・押せる大きさ・1リクエストの D1 クエリ数 | E2E |
| 6 | Evaluator | **人が決める**（第8章） |

---

## 6. Evaluation / Feedback Loop — 良い UI・UX なのか

### 6-1. 役割

第5層は「壊れていないか」までしか見ない。「使いやすいか」「頼まれたものか」は
機械では決めきれないので、**判断の物差しを先に文にしておき**（[evaluation.md](./evaluation.md)・[review.md](./review.md)）、
Evaluator と分野ごとのレビュアー・人のレビュー・実際に使った感触の3段で見る。そして、繰り返し出る指摘を下の層の規則に戻す。

以下は Evaluator 評価が必要で、検証を完了できた変更のフィードバックの流れ。

```mermaid
flowchart LR
    G["Generator<br/>実装・verify・キャプチャ"] --> B["① Evaluator と分野ごとのレビュアー（並行）<br/>別の文脈で evaluation.md・review.md の観点を判定"]
    B -- "✗・必須があれば（2往復まで）" --> G
    B --> C["② 人のレビュー<br/>PR で判断"]
    C --> D["マージ → 週末に実際に使う"]
    D --> E["③ 使った感触<br/>issue に残す"]
    C -- 差し戻し --> F{"同じ指摘は<br/>2回目か"}
    E --> F
    F -- はい --> R["規則に昇格<br/>lint / テスト / 評価の観点 / 原則"]
    F -- いいえ --> H["その PR で直す"]
    R --> G
```

### 6-2. ① Generator と Evaluator を分ける

評価が要る条件・渡すもの・観点・判定・返す形は [evaluation.md](./evaluation.md)、
分野ごとのレビュアーの起動・重さ・観点・返す形は [review.md](./review.md) が正。ここには、なぜ分けるかだけを置く。

**書いたエージェントに、自分の成果物の合否を付けさせない。** 書いた本人は「こう作ったつもり」を
知っているので、自分の画面を甘く読む。キャプチャを自分で見て確かめる（AGENTS.md 手順5）のは崩れを拾うためで、
合否の判断ではない。合否は、別の文脈で動く Evaluator が付け、Generator の説明や意図の解説を渡さない。
Claude Code での Generator（設計するメインのセッションと implementer）の分け方は CLAUDE.md。

機械で見られる項目（label・contrast・focus の一部）は、axe を入れたら（5-3）機械に移し、Evaluator からは外す。

**Evaluator とは別に、コードそのものを分野ごとのレビュアーに読ませる。**
Evaluator はできあがった画面と振る舞いを見るので、コードの約束（誰のデータかの絞り込み、マイグレーションで消える行、
本番に入るデータ、エージェントへの指示の食い違い）は見落とす。
誰を起動するかとその重さは、差分から機械（`pnpm run review:plan`）で決める。Generator が選ぶと、自分の変更を軽く見積もるため。

### 6-3. ② 人のレビュー

人は PR のキャプチャを見て判断する。差し戻すときは、**どの層の問題かを1語添える**。

| ラベル | 意味 | 直す場所 |
| --- | --- | --- |
| `意図` | やりたいことと違う | 第1層（指示・issue の書き方） |
| `構造` | 置き場所・依存の向きがおかしい | 第2層 |
| `見た目` | 揃っていない・トークンを外れている | 第3層 |
| `壊れ` | 動かない・崩れている | 第5層（なぜ機械で止まらなかったか） |
| `使い心地` | 動くが使いにくい | 第6層（evaluation.md の観点） |

### 6-4. 指摘を規則に昇格する

**同じ指摘が2回来たら、3回目が起きないように下の層の仕組みにする。** 人のレビューで
同じことを言い続けるのが一番高くつくため。**昇格するかは、人が差し戻すときに判断する（エージェントはしない）。**
エージェントは1回目の指摘を覚えておく場所を持たず、2回目だと気づけないため。昇格先は機械で止められるものから選ぶ。

1. lint の規則にできるか（第2層・第3層）
2. テストか画面カタログの検査にできるか（第5層）
3. evaluation.md の観点か、review.md の観点・重さの規則（`scripts/review/rules.ts`）にできるか（第6層）
4. どれも無理なら、原則（product.md）か、第7章の置き場に従って分野の文書の約束にする

昇格したものはこの文書の末尾「昇格の記録」に1行ずつ残す（いつ・どの指摘が・どこに入ったか）。
規則が増えすぎていないか、効いていない規則が無いかを見返せるようにするため。

### 6-5. ③ 使った感触

実際の利用は週末に集中する（architecture.md 第1章）。使って引っかかったことは、
その場で issue に「場面」と「困っていること」だけ書いて残す（型は 1-4。テンプレートは受け入れ条件が必須なので、メモだけなら空の Issue でよい）。
清書は平日にやればよい。本番のエラーは Discord の通知と Workers Logs で人が見る（[monitoring.md](./monitoring.md)。エージェントからは見ない）。

---

## 7. コンテキストの設計 — AGENTS.md は知識の目次

### 7-1. 役割

エージェントは作業のたびに AGENTS.md を読む（Claude Code は CLAUDE.md から毎回読み込む）。
ここに全部を書くと、毎回の読み込みが重くなり、関係の無い約束に埋もれて肝心の約束を読み落とす。
逆に分けただけで入口が無いと、要る文書にたどり着けない。

**AGENTS.md は知識の目次にし、詳細は分野ごとの文書に1つずつ置く。** エージェントは
目次から「いま触る分野」の文書だけを開く。

### 7-2. 形

目次そのものは [AGENTS.md「知識の目次」](../AGENTS.md#知識の目次) が正。読む深さは3段にする。

| 段 | 何を | いつ |
| --- | --- | --- |
| 1 | AGENTS.md — 目指す状態、止めてよいとき、手順の骨子、目次 | 毎回 |
| 2 | 分野の文書 — 冒頭の「読む場面」で要否を決め、要る章だけ読む | 触る分野だけ |
| 3 | コードのコメント — その場所に固有の理由（「なぜ 404 か」など） | そのファイルを触るとき |

### 7-3. 書き方の約束

| 約束 | 理由 |
| --- | --- |
| AGENTS.md には詳細を書かない。**120行以内** | 毎回読むものは短くないと読み落とされる |
| 1つの知識は1つの文書にだけ書き、他からはリンクする | 写すと片方だけ直されてずれる |
| どの文書も冒頭を「題 → 1〜2行の説明 → 作成日 / 最終更新日の1行 → 読む場面 → ここに無いもの（どこにあるか）」の順にする | 開く前に要否を決められ、開いたあと他所へ探しに行ける |
| 更新の履歴は冒頭に積まない（git log に任せる）。本文にも日付や経緯を書かず、理由だけを残す | 履歴が「読む場面」より前に積もると、毎回読む部分が長くなり、古い経緯が今の約束に見える |
| 約束は理由と一緒に書く | 理由が無いと、例外の場面で判断できない |
| 「書くときに要る決まり」と「なぜそう組んだか・これから入れるもの」を分ける | 前者は frontend / design-system / testing / api / architecture 第0章、後者は product / architecture / harness。日々の作業で後者を読まずに済む |
| まだ無いもの（予定のトークン・規則）は「まだ使えない」と書く | 書いてあるものは使えると読まれる |
| 名前で取り違えない | design.md を product.md に改名したのは design-system.md と紛れるため。画面ごとの仕様を pages.md にしたのは、画面カタログの `e2e/screens.ts` と紛れないため（mcp.md・data-model.md も中身をそのまま名前にした） |
| 文書を足したら AGENTS.md の目次に足す | 目次に無い文書は読まれない |
| CLAUDE.md は AGENTS.md を読み込み、Claude Code 固有のことだけを書く | 他のエージェントと同じ知識を見るため |
| スキルは本体を `.claude/skills/<名前>/` に置き、`.agents/skills/<名前>` から symlink を張る。約束や仕様は分野の文書に置き、スキルは手順の入口だけを書く | Claude Code は `.claude/skills/`、Codex などは `.agents/skills/` を読む（codex-cli 0.164.0 の `codex debug prompt-input` で確かめた）。写すと片方だけ直されてずれる |

### 7-4. 長く自走させるための書き方

Opus 5.5 の使い方の手引き（[Getting the most out of Opus 5.5](https://claude.dev/blog/getting-the-most-out-of-opus-5-5/)）から、
このリポジトリに当てはまるものを取り入れた。

| 取り入れたこと | どこに |
| --- | --- |
| **完了の条件を先に書く。** 何がそろえば終わりかが分かれば、途中で確認を求めずに進められる | AGENTS.md「目指す状態」の完了の条件 |
| **止まる条件を決める。** 確認が要る条件と、検証できないときの引き継ぎを区別する | AGENTS.md「目指す状態」 / [testing.md 1-2](./testing.md#1-2-検証を完了できないとき) |
| 取り消しにくい操作は権限の確認を残す | AGENTS.md と architecture.md 第0章の文章に加え、4-3 の権限の設定（確認なしで動くエージェントにも効く） |
| **長い作業は進み具合をファイルに残す。** 会話が要約されても続きを拾える | AGENTS.md「作業の手順」の `TASKS.md`（コミットしない） |
| 複数のエージェントで進める作業は、Issue に再開地点を残す。セッションを作り直しても続きを拾える | [orchestration.md](./orchestration.md) のチェックポイント |
| **サブエージェントの結果は確かめてから採る** | evaluation.md・review.md の手順（指摘をそのまま採らない） |
| **確かめていないものは確かめていないと書く** | evaluation.md の `?`、review.md の「確かめられなかったもの」 |
| 人のレビューの前にエージェントに差分を見させる | 第6層 6-2（Evaluator と分野ごとのレビュアー）。どれにも当たらないコードは `/code-review` も使える |
| **人の判断が要ることを先に読ませる** | PR テンプレートの「レビューで見てほしいところ」を2番目に上げた |
| デザインは「避けたいもの」を並べる | design-system.md 第6章 |
| 「よく考えて」のような指示は書かない（モデルが自分で考える） | 文書と、Evaluator の定義（`.claude/agents/evaluator.md`） |

### 7-5. 機械の強制 — `scripts/check-docs.ts`

`pnpm run lint` の中で回る（＝ `verify` と CI で止まる）。

- 文書の中の相対リンクの先が在る
- `docs/*.md` がすべて AGENTS.md から張られている（目次に無い文書を作らない）
- AGENTS.md が120行以内
- コード・文書に出てくる `〇〇.md` という名前の文書が在る（改名したときの取り残しを拾う）。
  `drizzle/` の生成物は手で直さない約束なので対象外

見出しへのリンク（`#...`）の先までは見ない。日本語の見出しの anchor の作り方が GitHub 次第で、
確かめる手間に見合わない。

---

## 8. 決めたこと・決めていないこと

| 論点 | 決めたこと | 理由 |
| --- | --- | --- |
| 依存の検査ツール | eslint-plugin-boundaries | `.svelte` の `import type` を見逃さない（2-4） |
| 機能の表し方 | 層の下に機能のディレクトリ | SvelteKit の `#lib/server` の保護を保ったまま、規則を glob で書ける |
| 既存違反の扱い（第2層） | 規則を入れる PR で全部直す | 数件しかない（2-5） |
| 既存違反の扱い（第3層） | 一括抑制で凍結して、画面ごとに減らす | 数百箇所あり、1つの PR で見比べられない |
| 見た目の回帰テスト | 入れない | [testing.md 第7章](./testing.md) |
| 規則への昇格 | 人が差し戻すときに判断する | エージェントは2回目だと気づけない（6-4） |

決めていないこと（実装の PR で決める）:

- **機能を最上位のディレクトリにするか。** `src/lib/features/<機能>/` に層を入れる形も
  取れる。機能の境界はこちらのほうが強く見えるが、サーバーのコードが `#lib/server` の外に出るので
  `*.server.ts` の命名で守ることになる。今は移動の少ない「層の下に機能」を選んでいる
- **share と dashboard を service で分けるか。** レースの共有は `services/race-shares.ts` に分かれているが、
  メモ単位の共有（`getSharedNote`・`setNoteVisibility`・`listSharedNotes`）とダッシュボードの `listWatchSources` は
  `services/notes.ts` に残っている。分けるのは、機能の向きの規則が効き始めてから、違反の出方を見て決める
- **機能の並びに入っていない service の所属。** `favorites`・`profile`・`mcp-usage`・`race-shares`・`entries-fetch`・`results-fetch`・`insights` が
  architecture.md 第2章のどの機能（または shared）に入るかは未決。boundaries を入れる PR で決め、architecture.md に足す
- 第3層の lint を ESLint プラグインにするか、自前のスクリプトにするか（3-3 の確認次第）
- **Evaluator を CI で自動で回すか。** PR ごとに GitHub Actions から回す形（`anthropics/claude-code-action` など）も取れるが、
  API キーをリポジトリのシークレットに置くことになり、料金もかかる。シークレットの扱いは人が決める約束
  （architecture.md 第0章）なので、今は手元で Generator が呼ぶ形にし、CI に載せるかは人が決める

---

## 9. 入れる順番

1つの PR で1つの層を入れる。前の PR の仕組みが次の PR の検証に効くよう、この順にする。

| # | PR | 層 | 中身 | 画面への影響 |
| --- | --- | --- | --- | --- |
| 0 | コンテキストと評価（**済み**） | 5 / 6 / 7 | AGENTS.md を目次にし、分野の文書に分けた。`docs:check`・Evaluator のサブエージェント・`pr-body.yml`。分野ごとのレビュアーと `review:plan` | なし |
| 1 | 依存の規則（一部済み） | 2 | **済み:** パッケージ単位の禁止（`no-restricted-imports`）と、そのときの違反の修正。**まだ:** boundaries と resolver を入れる。component / utils を機能のディレクトリへ移す。2-5 に残る違反を直す | なし（キャプチャ0枚を確かめる） |
| 2 | 操作と即時の手応え（一部済み） | 4 | **済み:** Dev Container と `pnpm run setup`、`preview:e2e` と `.claude/launch.json`、権限の deny（`.claude/settings.json`・`.codex/rules/`）。**まだ:** hook | なし |
| 3 | トークンと lint（まだ） | 3 | design-system.md 2-2 のトークンを足し、「今使えるもの」に移す。lint 規則と一括抑制 | なし |
| 4〜 | 画面ごとの置き換え（まだ） | 3 | 生の色と素の操作部品をトークンと shadcn に置き換える。1画面か1機能ずつ | **無いことを確かめる**（残る画像0枚） |
| 5 | 目的の型（一部済み） | 1 | **済み:** issue テンプレート、使う人と場面と判断の物差し（ux.md）。**まだ:** product.md の冒頭に UX 原則、PR テンプレートの「なぜ」に原則の番号 | なし |
| 6 | 画面カタログの検査（まだ） | 5 | axe、押せる大きさ、D1 クエリ数、カタログに無い admin の画面（`/races/new`・`/races/[id]/entries`。`/settings/admin` はもうある） | なし |

2 を 3 より先にするのは、hook があると置き換え中の違反がその場で分かり、4 以降の PR が速くなるため。

---

## 昇格の記録

6-4 で規則に昇格した指摘。

| 日付 | 指摘 | 入れた先 |
| --- | --- | --- |
| — | — | — |

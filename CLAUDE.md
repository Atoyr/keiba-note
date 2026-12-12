@AGENTS.md

## Claude Code で作業するとき

- 指示・手順と、約束の目次は上の AGENTS.md にある。約束の詳細は目次から分野の文書を開く。
  このファイルには Claude Code 固有のことだけを書く
- `pnpm run screens <機能名> after` のあと、残った PNG は Read で開いて自分の目で確かめてから PR に進む
- スキル（`/race-data`・`/race-profile`・`/lead`・`/ui-ux`。使う場面は AGENTS.md「知識の目次」）は `.claude/skills/<名前>/` から読む。
  `/ui-ux` の設計はメインが行う
- レビュアーは `.claude/agents/reviewer-*.md` のサブエージェント。`model` の渡し方は [review.md 第3章「起動の仕方」](./docs/review.md#起動の仕方)。
  評価が要る変更なら Evaluator もレビュアーと同じメッセージで起動する
- `pnpm run verify` と `pnpm run screens` はビルドを含み数分かかる。バックグラウンドで回し、
  その間に PR 本文の下書きなど並行できることを進めてよい
- `git push` と `gh pr create` は1回に1つだけ叩き、ほかのコマンドとつながない。パイプ（`|`）を含むコマンドと `&&` でつなぐと、
  後ろのコマンドの語にも deny が当たる（見たことと規則の形は [harness.md 4-3](./docs/harness.md)）。つないで拒否されたときは、
  単独で1回だけ叩き直してよい（正しい形に戻すだけで、AGENTS.md の言う回り道ではない）。単独でも拒否されたら止めて人に回す
- 複数行の文をコマンドの中に書かない約束（AGENTS.md「読み落とすと事故になること」）の一時ファイルは、スクラッチパッドに Write する。
  作業ツリーに置くと `git add` でコミットに混ざる

## 設計と実装を分ける

メインのセッションは Opus 5.5 で動かし、**設計**をする。コードを書く部分は `.claude/agents/implementer.md`
（`model: sonnet`）のサブエージェントに渡す。Agent の `model` は渡さない（定義の `sonnet` を使う）。
メインが Opus 5.5 以外で動いていると気づいたら、分け方はこのまま進め、最初の報告でその旨を人に伝える。
AGENTS.md「作業の手順」との対応は次のとおり。

| 手順                                         | する人                                               |
| -------------------------------------------- | ---------------------------------------------------- |
| 1 読む・準備する、2 before を撮る、設計する  | メイン                                               |
| 3 実装する、4 `verify` を通す                | implementer                                          |
| implementer の結果を確かめる                 | メイン（差分を読み、設計どおりか・外れた理由を見る） |
| 5 after を撮って見る、6 レビューと評価、7 PR | メイン                                               |

- 設計に書く項目と、`implementer` に渡すもの・返ってくるものは [orchestration.md 第4章](./docs/orchestration.md) と同じ。
  返ってきた「決まっていないこと」はメインが決め（止まる条件に当たれば人に聞く）、`SendMessage` で同じ `implementer` に返して続けさせる。続けられないときだけ、指示の原文・設計・前回の「実装の結果」を渡して新しく起動する
- レビューの `必須`・評価の `✗` の直しも、事実を確かめたうえで implementer に返す。数行で済む明らかな直しはメインが直してよい
- レビュアーと Evaluator には設計を渡さない。設計は Generator の意図の解説にあたる（review.md 第3章・evaluation.md 第1章）
- 分けないもの: 文書だけの変更、`/race-data` スキルでのデータ投入、`/race-profile` スキルでの紹介の追加、数行で済む直し。メインがそのまま行う
- `implementer` の代わりに Orca の Worker（Codex など）へ渡す場面、Issue への記録と再開は [orchestration.md](./docs/orchestration.md)。
  メインはそこでの Lead にあたる

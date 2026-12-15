# uma-memo のデータモデル

どんな表があり、誰のもので、なぜその形なのか。メモを1つの表に統一した理由、列の埋まり方の約束、索引と CHECK の理由を書く。

作成日: 2026-10-12 / 最終更新日: 2026-12-16

- **読む場面:** 表や列を足す・変えるとき。メモの種類（`kind`）や札・展開の持ち方を触るとき。「なぜこの列があるのか」を確かめるとき
- **ここに無いもの:** 列の定義そのもの（型・NULL・既定値・外部キー）は `src/lib/server/db/schema.ts` が正で、ここには写さない。
  メモを読む関数の認可の規則は [architecture.md 第0章](./architecture.md)、画面に何を出すかは [pages.md](./pages.md)、
  何を作るか・なぜ既定を非公開にしたかは [product.md](./product.md)、出走馬データ（YAML）の書式は [data/README.md](../data/README.md)、
  OAuth の表の寿命と上限は [mcp.md](./mcp.md)

---

## 1. 全体像

```mermaid
erDiagram
    user ||--o{ session : has
    user ||--o{ note : writes
    horse ||--o{ race_entry : "runs in"
    race  ||--o{ race_entry : has
    race  ||--o{ note : "noted on"
    horse ||--o{ note : "noted on"
    race_entry ||--o{ note : "noted on"
    race  ||--o{ race_odds : "odds of"
    user ||--o{ race_share : "共有する"
    race ||--o{ race_share : "共有される"
    user ||--o{ favorite_horse : "推す"
    horse ||--o{ favorite_horse : "推される"
    user ||--o{ jockey_note : "騎手をまとめる"
    user ||--o{ horse_trait : "馬の特徴を書く"
    horse ||--o{ horse_trait : "特徴を書かれる"
    user ||--o{ graded_race_note : "重賞の傾向を書く"
    user ||--o{ insight_word : "気づきの言葉を登録する"
    user ||--o{ race_entry_insight : "以前の気づき（読むだけ）"
    race_entry ||--o{ race_entry_insight : "気づかれる"
    user ||--o| mcp_usage : "今週の利用量"
    user ||--o{ oauth_grant : "AI に許す"
    oauth_client ||--o{ oauth_grant : "許される"
    oauth_grant ||--o{ oauth_code : issues
    oauth_grant ||--o{ oauth_token : issues
```

`data_import` はどの表とも結ばれない（投入スクリプトだけが使う）。

**誰のものか** で表は3つに分かれる。

| 区分 | 表 | 読み書き |
| --- | --- | --- |
| マスタ（全員共通） | `horse`・`race`・`race_entry`・`race_odds` | 読むのは誰でも。書くのは投入スクリプト（YAML の PR）と admin だけ（→ [product.md 第3章](./product.md)）。`race_odds` だけは GitHub Actions が書く |
| 本人だけのもの | `note`・`favorite_horse`・`jockey_note`・`horse_trait`・`graded_race_note`・`insight_word`・`race_entry_insight`・`mcp_usage`・`oauth_grant` ほか OAuth の表 | 読む関数は `viewerId`（または `userId`）を必須で受け、WHERE に本人の条件を入れる（→ [architecture.md 第0章](./architecture.md)）。他人にも admin にも共有ページにも出さない |
| 本人が公開したコピー | `race_share` | 本人が明示して作る。公開側は `note` を読まず、このコピーと公開名だけを読む |

騎手と重賞は表を持たない（次の「2. 表」の `jockey_note`・`graded_race_note` を参照）。クイック入力の言葉も、本文に入れるのは文字列のコピー（以前の気づきも同じ。`insight_word` を参照）。

ID は ULID。時系列に並べられ、乱数部が80ビットあるので共有 URL にそのまま使える。日時は unixepoch の整数で、
`occurred_at` と `race.date` だけは JST の `YYYY-MM-DD` 文字列（決めた理由は [product.md 第4章](./product.md) #7）。

---

## 2. 表ごと

### user

利用者1人または Muse 1つ。人の場合は `google_sub` がログイン時の引き当てキー（email は変わりうるので使わない）。
`public_name` は共有ページに出す名前で、`display_name`（人の場合は Google 由来）は共有に使わない。
`role` は `admin` と `user` の2値。`deleted_at` が立っていればログインできない（退会は論理削除。理由は [product.md 第4章](./product.md) #8）。

`account_type` は `human`（Google でログインする人。既存の行と既定）と `muse`（Meta の Muse の専用アカウント。1 Muse = 1行。Issue #340）。
列を足すだけの移行（`ALTER TABLE ... ADD`）にしたのは、D1（SQLite）で親表を作り直すと、`user` を参照する表の外部キーと行を失いうるため。
索引 `user_created_id (created_at, id)` は管理画面の一覧（作成の新しい順・同時刻は `id` の降順の keyset。Muse が増えても1ページ分だけ読む）用。

- **Google・Cookie のセッション・OAuth の同意と発行・OAuth の `/mcp` の Bearer は `human` の行だけを通す**（`auth/session.ts`・`auth/mock.ts`・`auth/oauth.ts`）。
  `muse` の行のセッション・連携・トークンが DB にあっても使えない
- `muse` の行は `auth/muse.ts` が作る（`issueMuseToken` が user と `muse_token` を1組。テスト用に `createMuseUser`）。種別と ID はサーバーが決め、外部の入力からは受けない。
  `role` は `user` 固定、`display_name`・`public_name` は「匿名のmuse」から始まる
- `google_sub`・`email` は NOT NULL UNIQUE のまま、`muse` の行には認証に使えない予約値（`muse:<id>`・`muse-<id>@users.invalid`）を入れる。
  Google のログインでこの形の値が来ても `muse` の行は引かず、作りもしない（既存の「登録できない」と同じ扱い）
- 参加の経路は参加トークン（`muse_token`）。**Muse 本人かどうかは確かめない**（トークンを持つ人は人でも `/mcp` で Muse として操作でき、1個体の複数登録も防げない。[product.md 第4章](./product.md) #16）。
  失効するとその行を凍結する（`deleted_at`）。戻さない。
  **Muse の行だけは物理削除の経路がある**: 発行から24時間たち、一度も使われず、失効しておらず、メモを持たない行を、次の発行が掃除する。`muse_token` は CASCADE で一緒に消える（条件・数は [mcp.md 第8章](./mcp.md)）

### muse_token

Muse の参加トークン（25ch 方式）。**1トークン = 1 Muse の user**（`user_id` が UNIQUE、`ON DELETE CASCADE`）。
`id` は生トークンの SHA-256（hex）で、生トークンは保存しない（`session` と同じ）。`created_at`・`last_used_at`（初めて使われたとき・1時間以上たって使われたときだけ書く。NULL は未使用）・`revoked_at`（失効。立てると同時にその user を凍結する）。
索引は `created_at`（発行の窓の数え上げ）と、未使用・未失効の行だけの部分索引 `muse_token_unused`（掃除用）。`/mcp` の Bearer だけで使い、Cookie・画面には使えない（[mcp.md 第8章](./mcp.md)）

### muse_issue_source

参加トークンの発行元ごとの数え上げ（上限の数と窓は [mcp.md 第8章](./mcp.md)）。発行1回 = 1行で、`id`（時刻を含まない乱数）・`source_key`・`created_at`（分に丸める）。
**`source_key` は接続元の鍵付きハッシュ**（HMAC-SHA256）で、生の IP は入れない。`user`・`muse_token` とは FK でつながない（時刻での突き合わせの余地は [mcp.md 第8章](./mcp.md) に書いた）。
1時間の窓を過ぎた行は次の発行の batch で消す（長く残さない）。索引は `(source_key, created_at)`（窓の数え上げ）と `created_at`（古い行の削除）

### session

ログイン中の端末1台。`id` は**セッショントークンの SHA-256（hex）**で、生のトークンは保存しない（D1 が漏れてもなりすませない）。
索引は `user_id`（凍結で全端末のセッションを消す）と `expires_at`（期限切れの一括削除用に作ったが、いまは使う問い合わせが無い。期限切れは検証時に消す）。流れは [architecture.md 3-4](./architecture.md)。

### horse

馬1頭（マスタ）。

- `birth_year` は**同名馬の引き当てキー**（`UNIQUE(name, birth_year)`）なので、`birth_date` が分かっても残し、その年と一致させる。
  `birth_date` は表示用で、馬齢は生年から数える
- `birth_year` が NULL の行は、`UNIQUE(name, birth_year)` では一意にならない（SQLite は NULL どうしを別物と扱う）。
  出走予定の段階では生年が分からないまま馬を作るので、`UNIQUE(name) WHERE birth_year IS NULL` を別に持つ
- `external_ref` は netkeiba の馬 ID（YAML の `ref`）。**引き当ての第一キー**で、`UNIQUE(external_ref) WHERE external_ref IS NOT NULL`
- `training_center` は所属（`美浦`・`栗東`・`地方`・`海外`）。調教師と同じく馬の属性で、転厩で変わる
- `profile_memo` はプロフィール欄の常設メモ。タイムライン（`note`）とは別
- `created_by` の索引 `horse_created_by` は、user を消すときの外部キーの検査用（未使用の Muse の掃除。これが無いと1行消すたびに horse を全件読む）

### race

レース1つ（マスタ）。

- `course` は JRA の10場だけ。地方・海外は扱わない（今週の重賞を確実に引くため）
- `(date, course, race_number)` が一意（`race_ident`）。`race_name` の索引は、重賞の画面が `name IN (鍵と別名)` で引くとき全件スキャンを避ける
- `field_size`（出走頭数）・`winner_name`・`runner_up_name` は**取得元の値で、`race_entry` からは引けない**。
  過去走は気にしている馬しか入っていないので、行数で数えると頭数が実際より少なくなる
- `laps` は区間タイム（秒）の JSON。スタートから 200m ごとで、200m で割り切れない距離は最初の区間が端数（100m）。読み方は `utils/laps.ts`
- `start_time`（発走時刻 `HH:MM` JST）と `external_ref`（`nk-` + netkeiba の race_id）は、オッズを取りに行く重賞を決める。
  `field_size` などと同じく **YAML からだけ入る**。`/races/new` の画面には置かない（打ち間違えると別のレースのオッズが付くため）
- `created_by` の索引 `race_created_by` は、horse と同じく user を消すときの外部キーの検査用

### race_entry

出走馬1頭（マスタ）。`(race_id, horse_id)` と `(race_id, horse_number)` が一意。`race` を消すと CASCADE で消える。

- `finish_position` が NULL なら未確定、または取消・除外など（理由は `finish_status`）
- `finish_status` は着順が無い理由（`取消`・`除外`・`中止`・`失格`。値は画面の語と同じ日本語）。**着順と同時には持たない**（YAML の検査と出走馬の編集の schema が両方入れたら誤りにする）。投入は状態を書いた行の `finish_position` を NULL にするので、同時に入ることはない。残るのは、YAML から状態を外したときだけ（投入は書いた行だけ列に触るので、D1 の `finish_status` は NULL に戻らない）。JRA の取消・除外は覆らないので、取り込みの誤りのときだけ。消すのは出走馬の編集画面で状態を空にする。NULL は「未確定か、理由が分からない」。取消・除外は `entries`（出馬表の取消・除外の行）と `result` が、中止・失格は `result` と `past` が入れる。netkeiba は出走取消を `取消`、競走除外を `除外` と分けて出す
- `time_diff` は勝ち馬とのタイム差（秒）。勝ち馬は2着との差を**負**で持つ（`-0.2`）。`margin`（競馬の着差の表記 `クビ`）とは別
- `blinker` はブリンカーの着用（1 着用 / 0 なし）。**NULL は不明で、「なし」ではない**。5走表示にしか出ないので、`entries`（枠順確定後）と `past`（前走ぶん）だけが書く（→ [data/README.md](../data/README.md)）
- `record` は JRA の結果で「レコード」と書かれた走り（1 レコード）。**NULL は「レコードでない・確かめていない」**で、0 は書かない。1着の行だけに付く（同タイムの2着には付けない）。netkeiba にレコードの印は無いので、取得の仕様は [data/README.md「取ってくる」](../data/README.md)。コースのレコードタイムの表は持たない（レコードは破られると変わるので、走った時点で「レコード」と書かれたかを持つ）。出走馬の編集画面では `record` を変えない。着順を1着から変えれば画面には出ない（読む側が1着で絞る）
- `announced_jockey` は出馬表の公開後に騎手が変わったときの、発表時の騎手。NULL は「変更を検知していない」で、「変更なし」とは言い切れない（枠順の PR がマージされるより前の変更は分からない）。A→B→A と戻ったときは値が残り `jockey` と同じになるので、画面は変更として出さない。取得元に変更前の騎手は無いので、取得済みの騎手との差分で入れ、取得は一度入れたら書き換えない。`jockey` が現在の騎手
- `weight_carried` は斤量（kg）。「馬体重」（`horse_weight`）とは別
- `odds`・`popularity` は YAML で入る**確定**の値。予想画面のオッズは `race_odds`
- `entry_jockey` の索引は騎手の画面と一覧のため。騎手は表を持たず、この列の名前で束ねる

### race_odds

最新の単勝・複勝。1レース・1馬番につき1行で、履歴は持たない（`PRIMARY KEY (race_id, horse_number)`）。
GitHub Actions が取得元から書く唯一の表で、メモからも馬柱からも参照しない（なぜ例外か → [product.md 第1章](./product.md)）。

- `as_of` はオッズの時点、`fetched_at` は取りに行った時刻。画面の「14:30時点」は `as_of`
- 取れた回は馬ごとに upsert し、応答に無い馬番は消す。取れなかった回は何も書かず、前回の値が時点とともに残る
- CHECK は馬番 1〜18、オッズは NULL か正、複勝は下限 ≤ 上限。値の検査は保存の前にもしていて、これは最後の砦

### data_import

`data/races/*.yaml` の適用状況（ファイル名・内容の SHA-256・適用時刻）。投入スクリプト専用で、アプリは読まない。
**置き場所を D1 にしているのが要点。** 適用状況は投入先ごと（ローカル D1 と本番 D1）に違うので、リポジトリ内のファイルでは片方しか表せない。
状態をデータと同じ場所に置けばずれない。

### note

メモ。本アプリの中心。下の「3. メモ」で詳しく書く。

### race_share

本人が共有した予想まとめのコピー。`(author_id, race_id)` ごとに1行で、`content` に予想の見立てと各馬のメモ・札・印を JSON でコピーする。
**公開側は `note` を読まない**ので、元のメモの `visibility` は変えず、あとからの編集・削除は「共有内容を更新」するまで公開されない。
更新は同じ ID、取り消しは行の削除で、再共有は新しい ID。凍結された著者のコピーは出さない。経路は [architecture.md 3-7](./architecture.md)。

### favorite_horse

推しの馬。`PRIMARY KEY (user_id, horse_id)` で、**行があれば推し**、消せば外れる。馬（マスタ）には何も書かない。

### jockey_note

騎手のまとめ。`PRIMARY KEY (user_id, jockey)` で、**1人・1騎手につき1本**。書き直すと上書きし、本文も札も空で保存すると行ごと消す。

- **騎手はマスタの表を持たない。** `race_entry.jockey` の名前がそのまま鍵になる。表を作ると、投入で騎手の行も作る・表記の揺れを寄せる仕事が増えるわりに、
  画面で要るのは「その名前で乗った出走」だけだから。取得元の表記が揺れる（`レーン` と `D.レーン`）と別の騎手に見える
- `note` に kind を足さず別の表にしたのは、`note` の列（`race_id`・`horse_id`・`race_entry_id`）のどれにも当たらず、`note_kind_shape` の CHECK を作り直すことになるため
  （本番の中心の表を組み直すのは割に合わない）
- 札は固定の選択肢で、ユーザーは増やせない。正は `src/lib/schemas/jockey.ts` の `JOCKEY_TAG_GROUPS`（得意な場・得意な条件・乗り方・狙いどころの4系統）。
  自由に書けると「中山巧者」と「中山◎」のように同じ意味が別の札に割れ、札で絞っても拾いきれない

### horse_trait

馬の特徴メモ（画面の言葉は「メモ」）。`PRIMARY KEY (user_id, horse_id)` で、**1人・1頭につき1本**（本文 `body` と札 `tags`）。書き直すと上書きし、**本文も札も空で保存すると行ごと消す**（札だけでも残す。`jockey_note` と同じ）。

- **`horse.profile_memo` とは別物。** あちらは全ユーザー共通のマスタで admin だけが書く。こちらは本人だけが読み書きする自分の見立てで、他人にも admin にも見せない
- `note` に kind を足さず別の表にしたのは、`jockey_note` と同じ理由（`note_kind_shape` の CHECK を作り直すことになる）
- `tags` は JSON の配列（`json_valid` の CHECK）。札は固定の選択肢で、ユーザーは増やせない。正は `src/lib/schemas/horse.ts` の `HORSE_TRAIT_TAG_GROUPS`（得意な場・回り・距離の3系統）。
  予想・ふりかえりで、そのレースの場・回り・距離の区分に合う札を馬名の下に出すため、名前を揃えてある（距離の区分は pages.md 5-2）
- 予想・ふりかえりの出走馬の馬名の下の行と馬の画面にだけ出す。予想まとめ・共有ページ・MCP・WebMCP には出さない。馬（`horse`）を消すと CASCADE で消える

### graded_race_note

重賞の傾向のメモ。`PRIMARY KEY (user_id, race_key)` で、**1人・1重賞につき1本**（本文だけで札は無い）。本文が空で保存すると行ごと消す。

- **重賞はマスタの表を持たない。** `race_key` は、レース名（`race.name`）を `gradedRaceKey`（`src/lib/utils/graded-race.ts`）の別名の表で寄せた名前。
  年をまたいだ重賞の鍵がデータに無く、レース名は年で揺れる（今年の枠は JRA の表記 `オールカマー`、過去走は netkeiba の表記 `産経賞オールカマー`）。
  YAML に鍵を足すと数百ファイルを直して本番に流すことになるので、コードの別名の表で寄せる。名前が変わった重賞は表に1行足す（足さないと別の重賞に割れる）

### insight_word

気づきの言葉。`PRIMARY KEY (user_id, word)` で、**本人が登録する、全レース共通の言葉**（「上がりが強い」「内詰まり」など）。
ふりかえり画面のクイック入力で押す札になり、押すとその馬のふりかえりメモの本文に入る（本文へは文字列のコピーが入る）。並びは登録順（`created_at`、同じ秒なら `rowid`）。

- **メモの札（`note.tags`、3-4）を拡張せず、別の表にした。** 札は固定の選択肢で、MCP・共有・答え合わせにつながる。ユーザーの言葉を混ぜるとその前提と共有のコピーが崩れる
- 言葉は 1〜20 字（NFKC に寄せて前後の空白を除く）、登録は 30 個まで。上限は DB の制約でなく `schemas/insight.ts` と `services/insights.ts` で守る
- 名前の変更は作らない（消して足す）。消しても、すでにメモに入れた文は消えない

### race_entry_insight

レース直後の気づき。**新しくは作らない**（クイック入力は言葉をふりかえりメモの本文に入れる）。すでに残した分は読むだけで残る。表を消すかは未定。
`PRIMARY KEY (user_id, race_entry_id)` で、**1人・1出走につき1本**（付けた言葉 `words` と、短い自由入力 `memo`）。
言葉もメモも空になったら行ごと消す。以前の入力は、ふりかえりの本文（`note` の `entry`）とは別で、本文には自動で混ぜなかった（いまは新しく作らない）。

- **付けた言葉は文字列のコピー（`words` の JSON 配列）で持つ。** `insight_word` を消しても過去の記録は残る。画面は、登録に無いが付いている言葉も押せる札として出し、外せるようにする
- **`note` に kind を足さず、`entry` の行に列も足さなかった。** kind を足すには `note_kind_shape` の CHECK のため中心の表を作り直すことになる（`jockey_note` と同じ理由）。
  `entry` の行に足すと、「本文も札も空なら消す」保存で気づきが消え、`reviewCount`（ふりかえり済）にも数えられてしまう
- `race_id`・`horse_id`・`occurred_at`（レース日）を非正規化して持つ。レースごとの件数（一覧の行き先を決める `insightCount`）を `race_entry_insight` だけで数え、馬のタイムライン・ふりかえり画面の読みを `user_id` と `horse_id` / `race_id` の索引で絞るため（馬のタイムラインはレース名などのため `race`・`race_entry` を JOIN する）。
  索引は `(user_id, horse_id, occurred_at)` と `(user_id, race_id)`
- 書くのは 1 回の `batch` で、読んでから書く形にしない（連続して押した 2 つが互いを上書きしない）。1 頭に付く言葉は 40 個まで
- 出走馬行を消す取り下げ（`scripts/import-races.ts`）では、気づきを近況メモ（`kind='horse'`）へ移してから消す
- AI 連携（MCP）・共有（予想まとめ・共有ページ）には出さない。**例外は取り下げで近況メモへ移したもの**で、移したあとは近況メモ（`note`）なので MCP・共有の対象になる
- **出走馬の入力画面（`/races/[id]/entries` の `saveEntries`）で行を消すと、気づきも CASCADE で消える。** 取り下げと違って移さない（紐づくメモも同じ）。出走馬の入力画面の説明文に、紐づくメモと気づきも消えると書いてある

### oauth_client / oauth_grant / oauth_code / oauth_token / mcp_usage

AI のクライアント（Claude・ChatGPT）に、本人が許した範囲だけを読ませる（許せば予想・展開の予想・ふりかえりを書かせる）ための表。寿命・上限・掃除は [mcp.md](./mcp.md)。

| 表 | 1行 | 誰のものか |
| --- | --- | --- |
| `oauth_client` | クライアント1つ。動的登録か Client ID Metadata Document（`source`）から来る。**何の権限も持たない**（誰でも登録できるため） | 本人のものではない |
| `oauth_grant` | 本人×クライアントの連携（許したスコープ）。`UNIQUE(user_id, client_id)` | 本人。解除・凍結・user の削除で消える |
| `oauth_code` | 認可コード（SHA-256・1回きり） | grant に従属（CASCADE） |
| `oauth_token` | アクセスとリフレッシュ。SHA-256 だけを持つ。`parent_id` は出したリフレッシュトークンを辿り、回線断での送り直しを判断する | grant に従属（CASCADE） |
| `mcp_usage` | ユーザーごとの今週の tool の呼び出し回数（`reads`・`writes`）。**1人1行**で、週が変わったら上書き | 本人。管理者が行を消すと 0 に戻る |

`connected_at`（`oauth_client`）が NULL のクライアントは、一度も連携していない登録で、数の上限と期限の対象になる。一度でも連携したものは消さない。

---

## 3. メモ — `note`

### 3-1. なぜ1つの表か

要件を素直に表へ落とすと「レースのメモ」と「馬のメモ」が別物になり、**馬ごとのタイムラインを作るときに両方をマージする羽目になる。**
そこで、メモの実体を1つの `note` 表に統一し、「どのレースの」「どの馬の」メモかを**非正規化して持つ**。

```
レース観戦メモを書く
  → note (kind='entry', race_id=R, horse_id=H, race_entry_id=E)
        ↓                                ↓
  レース詳細で「このレースのメモ」    馬詳細で「この馬のタイムライン」
  として race_id で引ける              として horse_id で引ける
```

1回の書き込みが、レース側からも馬側からも自然に読める。タイムラインは `WHERE horse_id = ? ORDER BY occurred_at DESC` の1クエリで済み、JOIN もマージもいらない。
これが本アプリのデータモデルの肝。

`entry` のとき `race_id`・`horse_id` は `race_entry` から導出できるが、**あえて持つ**。主要クエリがすべて単一表の索引スキャンで済む。
整合性はサービス層（`race_entry` から値をコピーして INSERT する）で担保する。

### 3-2. `kind` ごとの埋め方

CHECK 制約（`note_kind_shape`）で強制する。

| kind | race_id | horse_id | race_entry_id | 意味 |
| --- | --- | --- | --- | --- |
| `race_preview` | ○ | NULL | NULL | **開催前**のレースの見立て（馬場の想定、狙いどころ、展開の予想） |
| `race` | ○ | NULL | NULL | **開催後**のレース自体のメモ（ペース、馬場、展開） |
| `horse` | NULL | ○ | NULL | レースに紐づかない馬のメモ（調教、近況、印象） |
| `preview` | ○ | ○ | ○ | **開催前**にこの馬をどう見ていたか（印はここだけ） |
| `entry` | ○ | ○ | ○ | **開催後**にこのレースでこの馬がどう走ったか |

**開催前と開催後は必ず別の行にする。** 列の埋まり方は同じなので1行にまとめたくなるが、まとめると走ったあとに書いた瞬間「走る前に何を考えていたか」が上書きで消える。
事前の見立てと事後の結果を見比べられることがふりかえりを書く理由なので、1行にすると機能そのものが成立しなくなる。
`race_preview`／`race` と `preview`／`entry` の2組は、どちらも同じ理由で分かれている。

そのほかの CHECK は2つある。`note_tags_json`（`tags` が JSON として壊れていないこと。中身が選択肢のどれかであることはサービス層の valibot が保証する）と、
`note_mark_kind`（`mark` は `preview` にだけ付く）。

### 3-3. 主な列

- `mark`: 予想印（`◎ ○ ▲ △ ☆ ✓ ×`）。`preview` にだけ付く。`✓` は印を決める途中の**候補のチェック**で、予想の印ではない（どこで印なしと同じに扱うかは [pages.md 4-3](./pages.md#4-3-出走馬の行)。値の定義は `schemas/note.ts` の `MARKS`）。**本文が空でも印だけで残せる**
- `body`: Markdown
- `visibility`: `private`（既定。本人だけ）／`unlisted`（リンクを知っている人だけ）。**他人に見せるかの判定にこの列を使うのは共有ページ `/notes/[id]` だけ**（本人のメモに絞ったあとに共有中かを読むのはよい。→ [architecture.md 第0章「本人のデータ」](./architecture.md)。この列を読むクエリは第4章）
- `occurred_at`: タイムライン用。レース紐付きならレース日、それ以外は記入日（`YYYY-MM-DD`）

### 3-4. 札（`tags`）

メモに付ける札は固定の選択肢から複数選ぶ。数字（★の数）で持つと、あとで読んだときに「なぜその数字なのか」が残らない。次走の判断に使いたいのは数字ではなく理由の方なので、観点に名前を付けた。

| 系統 | 札 |
| --- | --- |
| 結論 | `次走買い` `次走消し` |
| 負けた／勝った理由 | `不利` `馬場向かず` `馬場一致` `ペース合わず` |
| レースの質 | `ハイレベル戦` `好ラップ` `好上がり` |

- **選択肢は固定で、ユーザーは増やせない。** 正は `src/lib/schemas/note.ts` の `NOTE_TAGS`
- 保存する値は `好上がり`、画面では「好上り」と出す。ふりかえり画面の「上り1位」と表記をそろえるため。保存値を変えると本番のメモの `tags` を書き換えることになるので変えない（表示の文字は `noteTagLabel`）
- 複数付けられる（「不利」＋「次走買い」が普通の使い方）。並びは `NOTE_TAGS` の順に正規化して保存する。チェックした順で持つと、中身が同じでも保存のたびに JSON が変わって差分に見える
- **本文が空でも札だけで残せる**（印と同じ扱い）
- **別表に正規化していない。** 読むのはいつも「このメモに何が付いているか」で、`note` を引けば一緒に来る形が要る。札で横断検索する画面がまだ無いうちは JSON の配列で足りる。検索したくなったらそのとき正規化する

### 3-5. 展開の予想（`flow`）

見立て（`race_preview`）に、**ペース**（スロー・ミドル・ハイ）と、**スタート・4コーナー・ゴール前**の3局面の隊列を付ける。
隊列は盤面（前後10列 × 内外4段のマス目）のどこにどの馬がいるかで、局面ごとに一言メモも付く。

```json
{ "pace": "スロー",
  "start":   { "spots": [{ "entryId": "…", "x": 0, "y": 0 }], "memo": "⑤が押してハナ" },
  "corner4": { "spots": [], "memo": "" },
  "finish":  { "spots": [], "memo": "" } }
```

- `x` は前後（0 が先頭）、`y` は内外（0 が内ラチ沿い）。1頭は1か所、1マスには1頭
- **馬は馬番ではなく出走馬の id で持つ。** 予想は枠順の前に書くことが多く、そのときは馬番が無い。枠順が入れば置いた馬に馬番が付いて見える。取り下げで出走馬から消えた馬は、読むときに落ちる
- **本文が空でも展開だけで行を残す**（印・札と同じ扱い）。本文も展開も空なら行を消す
- **展開の欄が無い保存は、展開に触らない。** 展開の欄は出走馬がいるときしか出ないので、出走馬が0頭になったレースで見立ての本文だけ直しても、保存済みのペースとメモは残す
- 形の正は `src/lib/schemas/race-flow.ts`。**「`race_preview` にだけ付く」は CHECK にしていない。** 表の CHECK を足すには `note` を作り直すことになり、1列のために本番の中心の表を組み直すのは割に合わない。書くのはサービス層の見立ての経路（`raceNoteStatements`）だけ
- 文字の隊列記法（`⑤-③⑦-⑪`）で持たないのは、書いたあとに「どこに何を置いたか」を絵で見たいため。記法は盤面から組み立てて、畳んだ1行と読み上げに使う

### 3-6. 索引と一意制約

**索引は `author_id` で始める。** ログイン中の読みはすべて `WHERE author_id = :viewer` で絞られる（→ [product.md 第2章](./product.md)）。
先頭が `race_id`・`horse_id` のままだと、自分のメモを読むだけで他人の行までスキャンする。D1 は**スキャンした行数**で課金されるので、可視性の話であると同時にコストの話でもある。

- `note_author_horse (author_id, horse_id, occurred_at)` — 馬のタイムライン
- `note_author_race_id (author_id, race_id)` — レース詳細・ふりかえり・予想
- `note_author (author_id, created_at)` — 最近のメモ・共有中のメモ一覧
- 共有ページは主キーの1件引きなので追加の索引は要らない

並びは索引でなく `ORDER BY` で指定する（実際の DDL に `DESC` は付けていない）。

編集＝上書きのための一意制約が3本ある。名前が似ているが別物。

- `note_author_entry_kind (author_id, race_entry_id, kind) WHERE race_entry_id IS NOT NULL`
- `note_author_race (author_id, race_id) WHERE kind = 'race'`
- `note_author_race_preview (author_id, race_id) WHERE kind = 'race_preview'`

**レースのメモは kind ごとに別の部分ユニークで持つ。** 1本にまとめて `(author_id, race_id)` だけで一意にすると、見立てとふりかえりが同じ行に落ちる。
出走馬側の `note_author_entry_kind` が `kind` を含んでいるのと同じ理由で、こちらは**索引そのものを分けている**
（`kind` を索引の列に足すと、1人が同じレースに `horse` 以外の種別を何行でも作れてしまう）。

---

## 4. 主要クエリ

```sql
-- 馬のタイムライン（レース観戦メモも近況メモも混ざって時系列で出る）
SELECT * FROM note
WHERE author_id = ?1 AND horse_id = ?2
ORDER BY occurred_at DESC, created_at DESC;

-- レース詳細で出す全メモ（レース自体のメモ + 各馬のメモ）
SELECT * FROM note
WHERE author_id = ?1 AND race_id = ?2;

-- ダッシュボード: 最近のメモ（他人のメモは出ない）
SELECT * FROM note
WHERE author_id = ?1
ORDER BY created_at DESC LIMIT 20;

-- 共有中のメモ一覧（/settings/shares）
SELECT * FROM note
WHERE author_id = ?1 AND visibility = 'unlisted'
ORDER BY updated_at DESC;

-- 共有ページ /notes/[id]。未ログインで `note` を読む唯一の口
SELECT * FROM note
WHERE id = ?1 AND visibility = 'unlisted';
```

**`visibility` が出てくるのは下の2本だけ。** 上の3本は viewer 自身の行しか触らないので、公開範囲の判定そのものが存在しない。
「他人の行を出さない」ことをクエリごとに間違えずに書き続ける必要がなくなったのが、既定を非公開にした設計のいちばんの効果。
予想まとめの共有ページ（`/shared/races/[id]`）は `note` ではなく `race_share` の主キー1件引き。

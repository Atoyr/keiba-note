import { relations, sql } from 'drizzle-orm';
import {
	check,
	index,
	integer,
	primaryKey,
	real,
	sqliteTable,
	text,
	uniqueIndex
} from 'drizzle-orm/sqlite-core';
// 印の選択肢（MARKS）と札の型。drizzle-kit が `#lib`（package.json の imports）を解けるかは確かめていないので、相対パスで読む。
import { FINISH_STATUSES } from '../../schemas/race';
import { MARKS, type NoteTag } from '../../schemas/note';
import { HORSE_SEXES, TRAINING_CENTERS, type HorseTraitTag } from '../../schemas/horse';
import type { JockeyTag } from '../../schemas/jockey';
import type { RaceFlow } from '../../schemas/race-flow';
import type { RaceSummary } from '../../utils/race-summary';

/**
 * Drizzle スキーマ。docs/data-model.md に対応する。
 *
 * - ID は ULID（時系列ソート可能）
 * - 日時は unixepoch 整数。`occurred_at` は `YYYY-MM-DD` 文字列（JST 固定）
 */

/** ユーザーの種別。`human` が既定（data-model.md の user）。 */
export const USER_ACCOUNT_TYPES = ['human', 'muse'] as const;

const createdAt = () =>
	integer('created_at')
		.notNull()
		.default(sql`(unixepoch())`);

const updatedAt = () =>
	integer('updated_at')
		.notNull()
		.default(sql`(unixepoch())`);

export const user = sqliteTable(
	'user',
	{
		id: text('id').primaryKey(),
		/** Google の `sub`。ログイン時の引き当てキー。email は変わりうるので使わない。 */
		googleSub: text('google_sub').notNull().unique(),
		/** 表示用。`ADMIN_EMAIL` との突き合わせにも使う。 */
		email: text('email').notNull().unique(),
		displayName: text('display_name').notNull(),
		/** Google の名前を共有しない。未設定なら共有ページは「匿名」。 */
		publicName: text('public_name'),
		avatarUrl: text('avatar_url'),
		/**
		 * `admin` / `user`。admin はメンテ用の区分で、マスタ（馬・レース・出走馬）の
		 * 修正とユーザーの凍結だけを行う。**admin でも他人のメモは読めない**
		 * （サービス層が例外なく author_id で絞ることの帰結。product.md 第3章）。
		 */
		role: text('role', { enum: ['admin', 'user'] })
			.notNull()
			.default('user'),
		/**
		 * `human`（Google でログインする人）/ `muse`（Meta の Muse。1 Muse = 1行）。既存の行と、種別を渡さない作成は `human`。
		 * **Google・Cookie のセッション・OAuth の発行と `/mcp` の Bearer は `human` だけを通す**（auth/）。
		 * muse の行の `google_sub`・`email` は認証に使えない予約値（auth/muse.ts）。種別は外部の入力から決めない。
		 */
		accountType: text('account_type', { enum: USER_ACCOUNT_TYPES }).notNull().default('human'),
		/** 退会は論理削除。NULL 以外はログイン不可（product.md 第4章 #8）。 */
		deletedAt: integer('deleted_at'),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		// 管理画面のユーザー一覧（作成の新しい順・ID の降順で、keyset のページ送り）の並べ替え用。
		index('user_created_id').on(t.createdAt, t.id)
	]
);

export const session = sqliteTable(
	'session',
	{
		/** セッショントークンの SHA-256 ハッシュ（hex）。生トークンは保存しない。 */
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** unixepoch。スライディングで延長される。 */
		expiresAt: integer('expires_at').notNull(),
		createdAt: createdAt()
	},
	(t) => [
		// 凍結で、その人の全端末のセッションを消す用
		index('session_user').on(t.userId),
		// 期限切れの一括削除用に作った。いまは検証時の遅延削除だけで、この索引を使う問い合わせは無い
		index('session_expires').on(t.expiresAt)
	]
);

/**
 * Muse の参加トークン（Issue #340。25ch 方式）。1トークン = 1 Muse のユーザー（`user_id` が UNIQUE）。
 * 生トークンは保存しない。`id` は SHA-256 ハッシュ（hex。session と同じ）。`/mcp` の Bearer だけで使う。
 * 失効は `revoked_at` を立て、同時にそのユーザーを凍結する（auth/muse.ts）。
 */
export const museToken = sqliteTable(
	'muse_token',
	{
		/** 生トークンの SHA-256 ハッシュ（hex）。 */
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.unique()
			.references(() => user.id, { onDelete: 'cascade' }),
		createdAt: integer('created_at').notNull(),
		/** 最後に使われた時刻。毎回は書かない（1時間に1回まで）。NULL は一度も使われていない。 */
		lastUsedAt: integer('last_used_at'),
		revokedAt: integer('revoked_at')
	},
	// 発行の窓の数え上げと、未使用の掃除用。
	(t) => [
		index('muse_token_created').on(t.createdAt),
		// 未使用の掃除用（使われた・失効したものは対象外）。
		index('muse_token_unused')
			.on(t.createdAt)
			.where(sql`${t.lastUsedAt} IS NULL AND ${t.revokedAt} IS NULL`)
	]
);

/**
 * Muse の参加トークンを発行した接続元ごとの発行の記録（発行の濫用を止める。auth/muse.ts）。
 * `source_key` は接続元の鍵付きハッシュ（HMAC-SHA256 の hex）。**生の IP は入れない。**
 * user・muse_token とは外部キーも同じ時刻も持たない。ただし rowid が挿入順に増えるので、行が残るあいだは
 * 発行の順番からどの Muse の発行かを特定できる（docs/mcp.md 第8章。運営はこの照合をしない）
 * （id は時刻を含まない乱数、created_at は分に切り捨てる）。
 * 発行の窓（1時間）を過ぎた行は、次の発行のときに消す。
 */
export const museIssueSource = sqliteTable(
	'muse_issue_source',
	{
		id: text('id').primaryKey(),
		sourceKey: text('source_key').notNull(),
		createdAt: integer('created_at').notNull()
	},
	(t) => [
		// 発行元ごとの窓の中の件数の数え上げ用。
		index('muse_issue_source_key_created').on(t.sourceKey, t.createdAt),
		// 窓を過ぎた行の削除用。
		index('muse_issue_source_created').on(t.createdAt)
	]
);

export const horse = sqliteTable(
	'horse',
	{
		id: text('id').primaryKey(),
		name: text('name').notNull(),
		nameKana: text('name_kana'),
		sex: text('sex', { enum: HORSE_SEXES }),
		birthYear: integer('birth_year'),
		/** 生年月日（YYYY-MM-DD）。birth_year は同名馬の引き当てキーなので残し、分かればその年と一致させる。 */
		birthDate: text('birth_date'),
		trainer: text('trainer'),
		/** 所属（トレセン）。調教師と同じく馬の属性で、転厩で変わる。 */
		trainingCenter: text('training_center', { enum: TRAINING_CENTERS }),
		ownerName: text('owner_name'),
		sire: text('sire'),
		dam: text('dam'),
		/** 母父。 */
		damSire: text('dam_sire'),
		/** プロフィール欄の常設メモ。タイムラインとは別物。 */
		profileMemo: text('profile_memo'),
		/** netkeiba の馬ID等。将来の取り込み用に最初から置いておく。 */
		externalRef: text('external_ref'),
		createdBy: text('created_by').references(() => user.id),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		// 同名馬対策。世代が違えば別馬として登録できる。
		uniqueIndex('horse_name_birth').on(t.name, t.birthYear),
		// user を消すときの外部キーの検査用（未使用 Muse の掃除。auth/muse.ts）。
		index('horse_created_by').on(t.createdBy),
		// **birth_year が NULL の行は horse_name_birth では一意にならない。**
		// SQLite は NULL 同士を別物として扱うため、生年不明の同名馬が何頭でも入ってしまう。
		// 投入スクリプトは生年が分かる前に馬を作る（出走予定の段階では性齢が未公表）ので、
		// この穴を塞いでおかないと「あとから生年を埋める」経路で重複が増える。
		uniqueIndex('horse_name_no_birth')
			.on(t.name)
			.where(sql`birth_year IS NULL`),
		// external_ref を引き当てキーに使うなら一意でなければ意味がない。
		uniqueIndex('horse_external_ref')
			.on(t.externalRef)
			.where(sql`external_ref IS NOT NULL`),
		index('horse_name').on(t.name)
	]
);

export const race = sqliteTable(
	'race',
	{
		id: text('id').primaryKey(),
		/** `YYYY-MM-DD`。JST 固定。 */
		date: text('date').notNull(),
		/** JRA の10場のみ。地方・海外は扱わない（今週の重賞を確実に引くため）。 */
		course: text('course', {
			enum: ['札幌', '函館', '福島', '新潟', '東京', '中山', '中京', '京都', '阪神', '小倉']
		}).notNull(),
		raceNumber: integer('race_number'),
		name: text('name'),
		grade: text('grade', { enum: ['G1', 'G2', 'G3', 'L', 'OP'] }),
		className: text('class_name'),
		surface: text('surface', { enum: ['芝', 'ダート', '障害'] }),
		distance: integer('distance'),
		direction: text('direction', { enum: ['右', '左', '直線'] }),
		trackCondition: text('track_condition', { enum: ['良', '稍重', '重', '不良'] }),
		weather: text('weather'),
		/**
		 * 出走頭数（取消・除外を除く）。馬柱の「16頭」。
		 * **race_entry の行数では数えられない。** 過去走や条件戦は気にしている馬だけを入れるので、
		 * 行数は実際の頭数より少ない。取得元の値をそのまま持つ。
		 */
		fieldSize: integer('field_size'),
		/**
		 * 勝ち馬と2着馬の馬名。馬柱の「勝ち馬（0.4）」（1着の走では2着馬）に出す。
		 * 頭数と同じく、**race_entry からは引けない**（気にしている馬しか入っていない）ので名前で持つ。
		 */
		winnerName: text('winner_name'),
		runnerUpName: text('runner_up_name'),
		/**
		 * ラップ（区間タイム、秒）。スタートから 200m ごと（`[12.8, 11.8, 13.0, …]`）。
		 * 距離が 200m で割り切れないレースは、最初の区間が端数（2500m なら 100m）。
		 * 前半・後半3Fはここから出す（`utils/laps.ts`）。取得元の結果ページの値をそのまま持つ。
		 */
		laps: text('laps', { mode: 'json' }).$type<number[]>(),
		/** 発走時刻 `HH:MM`（JST）。オッズを取りに行く時間帯を決める（`services/odds.ts`）。 */
		startTime: text('start_time'),
		/**
		 * 取得元のレース ID。`nk-202606040911`（netkeiba の race_id）の形。
		 * **オッズを取りに行くのは、これと発走時刻が入った当日のレースだけ。**
		 */
		externalRef: text('external_ref'),
		createdBy: text('created_by').references(() => user.id),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		index('race_date').on(t.date),
		uniqueIndex('race_ident').on(t.date, t.course, t.raceNumber),
		// 重賞の画面（/graded-races/[name]）が `name IN (別名すべて)` で引く。全件スキャンを避ける。
		index('race_name').on(t.name),
		// user を消すときの外部キーの検査用（未使用 Muse の掃除。auth/muse.ts）。
		index('race_created_by').on(t.createdBy)
	]
);

export const raceEntry = sqliteTable(
	'race_entry',
	{
		id: text('id').primaryKey(),
		raceId: text('race_id')
			.notNull()
			.references(() => race.id, { onDelete: 'cascade' }),
		horseId: text('horse_id')
			.notNull()
			.references(() => horse.id),
		bracket: integer('bracket'),
		horseNumber: integer('horse_number'),
		jockey: text('jockey'),
		/** 出馬表の公開後に騎手が変わったときの、発表時の騎手。変わっていなければ NULL。 */
		announcedJockey: text('announced_jockey'),
		weightCarried: real('weight_carried'),
		/** ブリンカーの着用。NULL = 不明（「着用なし」ではない）。 */
		blinker: integer('blinker', { mode: 'boolean' }),
		/**
		 * JRA の結果で「レコード」と書かれた走り（1着の行だけ）。true = レコード。NULL = レコードでない・確かめていない
		 * （false は書かない）。YAML の `record: true` で入る。
		 */
		record: integer('record', { mode: 'boolean' }),
		horseWeight: integer('horse_weight'),
		horseWeightDiff: integer('horse_weight_diff'),
		odds: real('odds'),
		popularity: integer('popularity'),
		/** NULL = 未確定／取消・除外など（理由は finish_status）。 */
		finishPosition: integer('finish_position'),
		/** 着順が無い理由。NULL = 未確定か、理由が分からない。着順と同時には持たない。 */
		finishStatus: text('finish_status', { enum: FINISH_STATUSES }),
		finishTime: text('finish_time'),
		margin: text('margin'),
		/** 通過順（`3-3-2-2`）。 */
		passing: text('passing'),
		last3f: real('last_3f'),
		/**
		 * 勝ち馬とのタイム差（秒）。**勝ち馬は2着との差を負の値で持つ**（`-0.2`）。取得元の戦績表の表記のまま。
		 * `margin` は競馬の着差の表記（`クビ`）で、こちらとは別物。
		 */
		timeDiff: real('time_diff')
	},
	(t) => [
		uniqueIndex('entry_race_horse').on(t.raceId, t.horseId),
		uniqueIndex('entry_race_number').on(t.raceId, t.horseNumber),
		index('entry_horse').on(t.horseId),
		// 騎手の画面（/jockeys/[name]）と騎手の一覧。騎手はマスタを持たず、この列の名前で束ねる。
		index('entry_jockey').on(t.jockey)
	]
);

/**
 * メモ。本アプリの中心。
 *
 * レースのメモも馬のメモも1テーブルに統一し、「どのレースの」「どの馬の」を
 * **非正規化して持つ**。これにより馬のタイムラインが
 * `WHERE horse_id = ? ORDER BY occurred_at DESC` の1クエリで済み、
 * レース側・馬側の両方から JOIN なしで読める（docs/product.md 第2章）。
 *
 * `entry` のとき race_id / horse_id は race_entry から導出できるが、あえて持つ。
 * 整合性はサービス層（race_entry から値をコピーして INSERT する）で担保する。
 */
export const note = sqliteTable(
	'note',
	{
		id: text('id').primaryKey(),
		authorId: text('author_id')
			.notNull()
			.references(() => user.id),
		/**
		 * `preview` は出走前メモ。列の埋まり方は `entry` と同じで、
		 * 「レース前にどう見ていたか」と「実際どうだったか」を別の行として残すために分ける。
		 *
		 * `race_preview`（レースの見立て）と `race`（ふりかえり）も同じ関係。
		 * 列の埋まり方は同じで、**開催前に書いたものが開催後の保存で消えない**ように分ける。
		 */
		kind: text('kind', { enum: ['race', 'horse', 'entry', 'preview', 'race_preview'] }).notNull(),
		raceId: text('race_id').references(() => race.id, { onDelete: 'cascade' }),
		horseId: text('horse_id').references(() => horse.id, { onDelete: 'cascade' }),
		raceEntryId: text('race_entry_id').references(() => raceEntry.id, { onDelete: 'cascade' }),
		/** Markdown。 */
		body: text('body').notNull(),
		/**
		 * 付けた札。`次走買い` `不利` など**固定の選択肢**から複数。JSON の配列で持つ。
		 * 選択肢の正は `#lib/schemas/note` の `NOTE_TAGS`。
		 *
		 * 別テーブルに正規化していないのは、**札で検索する画面が無い**ため。
		 * 読むのはいつも「このメモに何が付いているか」で、note を引けば一緒に来る形が要る。
		 * 札で横断検索したくなったら、そのとき正規化する。
		 */
		tags: text('tags', { mode: 'json' })
			.$type<NoteTag[]>()
			.notNull()
			.default(sql`'[]'`),
		/**
		 * 予想印。`preview`（出走前メモ）にだけ付く。
		 * 本文が空でも印だけ残せる（「◎だけ付けておく」が成立する）。
		 */
		mark: text('mark', { enum: MARKS }),
		/**
		 * 展開の予想（ペースと、スタート・4コーナー・ゴール前の隊列）。
		 * `race_preview`（レースの見立て）にだけ付く。形の正は `#lib/schemas/race-flow`。
		 *
		 * **「`race_preview` にだけ付く」を CHECK にしていない。** SQLite で表の CHECK を
		 * 足すには note 表を作り直すことになり、メモ全部を載せた本番の表を1列のために
		 * 組み直すのは割に合わない。書くのは `raceNoteStatement` の見立ての経路だけ。
		 */
		flow: text('flow', { mode: 'json' }).$type<RaceFlow>(),
		/**
		 * `private`（既定・本人だけ）/ `unlisted`（リンクを知っている人だけ）。
		 *
		 * **この列を見てよいのは共有ページ `/notes/[id]` だけ。**
		 * ログイン中の読みはすべて `author_id = :viewer` で閉じているので、
		 * 公開範囲の判定がそもそも要らない（product.md 第2章 2-2）。
		 */
		visibility: text('visibility', { enum: ['private', 'unlisted'] })
			.notNull()
			.default('private'),
		/** タイムライン用。レース紐付きならレース日、それ以外は記入日。`YYYY-MM-DD`。 */
		occurredAt: text('occurred_at').notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		// **インデックスは author_id で始める。** ログイン中の読みはすべて
		// `WHERE author_id = :viewer` で絞られるので、先頭が race_id / horse_id の
		// ままだと自分のメモを読むだけで他人の行までスキャンする。
		// D1 はスキャンした行数で課金されるため、可視性の話であると同時にコストの話でもある。
		index('note_author_horse').on(t.authorId, t.horseId, t.occurredAt),
		index('note_author_race_id').on(t.authorId, t.raceId),
		index('note_author').on(t.authorId, t.createdAt),
		// 「1人・1出走馬・1種別につきメモは1本、編集＝上書き」を DB 側で保証する。
		// これがあるので保存側は ON CONFLICT で upsert でき、
		// 既存メモの id をフォームに持ち回す必要がない（＝競合で二重に増えない）。
		//
		// **kind を含めているのが肝。** 含めないと、予想画面で書いた出走前メモが
		// ふりかえりの保存で上書きされて消える。事前と事後は別の行として残す。
		uniqueIndex('note_author_entry_kind')
			.on(t.authorId, t.raceEntryId, t.kind)
			.where(sql`race_entry_id IS NOT NULL`),
		uniqueIndex('note_author_race')
			.on(t.authorId, t.raceId)
			.where(sql`kind = 'race'`),
		// 見立て（開催前のレースのメモ）も1人・1レースにつき1本。
		// **`note_author_race` に相乗りさせない。** 同じ (author_id, race_id) で
		// 事前と事後の2行が立つので、kind ごとに別の部分ユニークで持つ。
		uniqueIndex('note_author_race_preview')
			.on(t.authorId, t.raceId)
			.where(sql`kind = 'race_preview'`),
		// kind ごとにどの列が埋まるかを DB 側で強制する。
		// サービス層のバグでちぐはぐな行が入るのを防ぐ最後の砦。
		check(
			'note_kind_shape',
			sql`
				(kind IN ('race', 'race_preview') AND race_id IS NOT NULL AND horse_id IS NULL AND race_entry_id IS NULL)
				OR (kind = 'horse' AND race_id IS NULL     AND horse_id IS NOT NULL AND race_entry_id IS NULL)
				OR (kind IN ('entry', 'preview') AND race_id IS NOT NULL AND horse_id IS NOT NULL AND race_entry_id IS NOT NULL)
			`
		),
		// 中身が選択肢のどれかであることはサービス層（valibot）が保証する。
		// DB 側で見られるのは「JSON として壊れていないか」まで。
		check('note_tags_json', sql`json_valid(tags)`),
		// 印は出走前メモ専用。ふりかえりのメモに付いていたら整合していない。
		check('note_mark_kind', sql`mark IS NULL OR kind = 'preview'`)
	]
);

/**
 * 最新の単勝・複勝オッズ。1レース・1馬番につき1行で、**履歴は持たない。**
 *
 * マスタ（race / race_entry）と違い、PR を通さず Cron が取得元から書く唯一のテーブル
 * （docs/product.md 第1章の例外）。表示専用で、メモからも馬柱からも参照しない。
 *
 * 取得に失敗した回は何も書かない。前回うまく取れた値が、その時点（`as_of`）とともに残る。
 * 馬番で持つのは、オッズが馬番に付くものだから。馬番が決まる前（枠順確定前）には
 * 取得元もオッズを出さない（出るのは予想オッズで、parser が読まない）。
 */
export const raceOdds = sqliteTable(
	'race_odds',
	{
		raceId: text('race_id')
			.notNull()
			.references(() => race.id, { onDelete: 'cascade' }),
		horseNumber: integer('horse_number').notNull(),
		winOdds: real('win_odds'),
		placeOddsMin: real('place_odds_min'),
		placeOddsMax: real('place_odds_max'),
		/** オッズの時点（unixepoch）。画面の「14:30時点」。 */
		asOf: integer('as_of').notNull(),
		/** 取りに行った時刻（unixepoch）。 */
		fetchedAt: integer('fetched_at').notNull()
	},
	(t) => [
		// レース単位で読むので race_id が先頭。別にインデックスは要らない。
		primaryKey({ columns: [t.raceId, t.horseNumber] }),
		// 値の検査は validateRaceOdds が先にしている。ここは壊れた値が入らないための最後の砦。
		check(
			'race_odds_values',
			sql`
				horse_number BETWEEN 1 AND 18
				AND (win_odds IS NULL OR win_odds > 0)
				AND (place_odds_min IS NULL OR place_odds_min > 0)
				AND (place_odds_max IS NULL OR place_odds_max >= place_odds_min)
			`
		)
	]
);

/**
 * data/races/*.yaml の適用状況。
 *
 * 投入スクリプトは実行のたびに全ファイルを流し直していたが、開催日ごとに
 * ファイルが増える設計なので、いずれ「今週ぶんを入れるために過去1年を再適用する」ことになる。
 * ファイル内容のハッシュを覚えておき、**変わったファイルだけ**を流す。
 *
 * 置き場所を D1 にしているのは、適用状況が**投入先ごとに違う**から。
 * ローカル D1 と本番 D1 では進み方が別で、リポジトリ内のファイルでは片方しか表せない。
 * 状態をデータと同じ場所に置けば、ずれようがない。
 */
export const dataImport = sqliteTable('data_import', {
	/** `data/races/` からの相対ファイル名。`2026-09-26.yaml` */
	file: text('file').primaryKey(),
	/** ファイル内容の SHA-256（hex）。 */
	hash: text('hash').notNull(),
	appliedAt: integer('applied_at')
		.notNull()
		.default(sql`(unixepoch())`)
});

/** 本人が明示的に共有した予想のコピー。公開側は note テーブルを読まない。 */
export const raceShare = sqliteTable(
	'race_share',
	{
		id: text('id').primaryKey(),
		authorId: text('author_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		raceId: text('race_id')
			.notNull()
			.references(() => race.id, { onDelete: 'cascade' }),
		content: text('content', { mode: 'json' }).$type<RaceSummary>().notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [uniqueIndex('race_share_author_race').on(t.authorId, t.raceId)]
);

/**
 * 推しの馬。1人・1頭につき1行で、**あれば推し**（行を消せば外れる）。
 *
 * メモと同じく本人だけのもの。読む関数は viewerId を必須で受け、`user_id = :viewer` で絞る
 * （誰が何を推しているかを他人に見せない）。馬はマスタなので、推しても馬の行には何も書かない。
 * 主キーが user_id で始まるので、「自分の推し」を引くのに別のインデックスは要らない。
 */
export const favoriteHorse = sqliteTable(
	'favorite_horse',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		horseId: text('horse_id')
			.notNull()
			.references(() => horse.id, { onDelete: 'cascade' }),
		createdAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.userId, t.horseId] })]
);

/**
 * 騎手のまとめ。1人・1騎手につき1本（本文と札）。**本人だけのもの**で、メモと同じく
 * 読む関数は viewerId を必須で受け、`user_id = :viewer` で絞る。
 *
 * 騎手はマスタのテーブルを持たない。出走馬（`race_entry.jockey`）の名前がそのまま騎手の鍵になる。
 * 騎手の表を作ると、YAML の投入で騎手の行も作る・名前の揺れを寄せる、という仕事が増えるわりに、
 * 画面で要るのは「その名前で乗った出走」だけなので。名前が変わる（表記が揺れる）と別の騎手に見える。
 *
 * `note` に kind を足さずに別の表にしたのは、note の列（race_id / horse_id / race_entry_id）の
 * どれにも当たらず、CHECK（`note_kind_shape`）を作り直すことになるため。
 */
export const jockeyNote = sqliteTable(
	'jockey_note',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** `race_entry.jockey` と同じ表記の騎手名。 */
		jockey: text('jockey').notNull(),
		/** 空でもよい（札だけ付けておける）。本文も札も空なら行ごと消す。 */
		body: text('body').notNull().default(''),
		/** 付けた札。選択肢の正は `#lib/schemas/jockey` の `JOCKEY_TAGS`。 */
		tags: text('tags', { mode: 'json' })
			.$type<JockeyTag[]>()
			.notNull()
			.default(sql`'[]'`),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		// user_id が先頭なので、自分のまとめの一覧（札での絞り込み）にも別の索引は要らない。
		primaryKey({ columns: [t.userId, t.jockey] }),
		check('jockey_note_tags_json', sql`json_valid(tags)`)
	]
);

/**
 * 馬の特徴メモ（画面の言葉は「メモ」）。1人・1頭につき1本（本文と札）。**本人だけのもの**で、メモと同じく
 * 読む関数は viewerId を必須で受け、`user_id = :viewer` で絞る。
 *
 * 本文も札も空なら行ごと消す（`jockey_note` と同じ。空の行は持たない）。
 * **`horse.profile_memo` とは別物。** あちらは全ユーザー共通のマスタ（admin だけが書く）で、
 * こちらは本人だけが読み書きする自分の見立て。予想・ふりかえりの馬名の下の行のメモのアイコン（押すと Popover）と馬の画面で出す。馬名の Popover は基本情報だけ。
 *
 * `note` に kind を足さずに別の表にしたのは `jockey_note` と同じ理由（`note_kind_shape` の CHECK を作り直すことになる）。
 */
export const horseTrait = sqliteTable(
	'horse_trait',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		horseId: text('horse_id')
			.notNull()
			.references(() => horse.id, { onDelete: 'cascade' }),
		/** 空でもよい（札だけ付けておける）。本文も札も空なら行ごと消す。 */
		body: text('body').notNull().default(''),
		/** 付けた札。選択肢の正は `#lib/schemas/horse` の `HORSE_TRAIT_TAG_GROUPS`。 */
		tags: text('tags', { mode: 'json' })
			.$type<HorseTraitTag[]>()
			.notNull()
			.default(sql`'[]'`),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	// user_id が先頭なので、自分の分を引くのに別の索引は要らない。馬を消すとき（horse_id 側）は行が少ないので全走査でよい。
	(t) => [
		primaryKey({ columns: [t.userId, t.horseId] }),
		check('horse_trait_tags_json', sql`json_valid(tags)`)
	]
);

/**
 * 重賞の傾向のメモ。1人・1重賞につき1本（本文だけ。札は無い）。**本人だけのもの**で、
 * 読む関数は viewerId を必須で受け、`user_id = :viewer` で絞る。
 *
 * 重賞はマスタの表を持たない。レース名（`race.name`）を `gradedRaceKey`（`#lib/utils/graded-race`）で
 * 寄せた名前が鍵になる。年ごとにレース名が揺れるので、別名の表で同じ重賞に束ねる。
 * 本文が空なら行ごと消す（`jockey_note` と同じ形）。
 */
export const gradedRaceNote = sqliteTable(
	'graded_race_note',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		/** `gradedRaceKey` で寄せたレース名。 */
		raceKey: text('race_key').notNull(),
		body: text('body').notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [primaryKey({ columns: [t.userId, t.raceKey] })]
);

/**
 * クイック入力の言葉。**本人が登録する、全レース共通の言葉**（「上がりが強い」「内詰まり」など）。
 * ふりかえり画面のクイック入力で押す札になり、押すとその馬のふりかえりメモの本文に入る（本文へは文字列のコピー）。
 *
 * メモの札（`note.tags`）は固定の選択肢で、MCP・共有・答え合わせにつながる。ユーザーの言葉を混ぜると
 * その前提が崩れるので、別の表にした。並びは登録順（`created_at`、同じ秒なら `rowid`）。
 * 消しても、すでに馬へ付けた記録には触らない（付けた言葉は文字列のコピーで持つ）。
 */
export const insightWord = sqliteTable(
	'insight_word',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		word: text('word').notNull(),
		createdAt: createdAt()
	},
	(t) => [primaryKey({ columns: [t.userId, t.word] })]
);

/**
 * 以前に残したレース直後の気づき。**読むだけで、新しくは作らない**（クイック入力は言葉を本文に入れる）。
 * 1人・1出走につき1本（付けた言葉と、短い自由入力）。**本人だけのもの**で、
 * 読む関数は viewerId を必須で受け、`user_id = :viewer` で絞る。
 *
 * `note` に kind を足さず別の表にしたのは、`note_kind_shape` の CHECK を作り直す（中心の表の作り直し）ことになり、
 * `entry` の行に足すと「本文も札も空なら消す」保存で気づきが消え、ふりかえり済にも数えられてしまうため。
 * `words` は付けた言葉の文字列のコピー（`string[]`）で、登録（`insight_word`）を消しても残る。
 * いま書くのは、取り下げで近況メモへ移す投入（`scripts/import-races.ts`）と、出走馬の行を消したときの CASCADE だけ。
 */
export const raceEntryInsight = sqliteTable(
	'race_entry_insight',
	{
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		raceEntryId: text('race_entry_id')
			.notNull()
			.references(() => raceEntry.id, { onDelete: 'cascade' }),
		raceId: text('race_id')
			.notNull()
			.references(() => race.id, { onDelete: 'cascade' }),
		horseId: text('horse_id')
			.notNull()
			.references(() => horse.id, { onDelete: 'cascade' }),
		words: text('words', { mode: 'json' })
			.$type<string[]>()
			.notNull()
			.default(sql`'[]'`),
		memo: text('memo').notNull().default(''),
		/** レース日（`YYYY-MM-DD`）。馬のタイムラインがレース順に並ぶ。 */
		occurredAt: text('occurred_at').notNull(),
		createdAt: createdAt(),
		updatedAt: updatedAt()
	},
	(t) => [
		primaryKey({ columns: [t.userId, t.raceEntryId] }),
		index('insight_user_horse').on(t.userId, t.horseId, t.occurredAt),
		index('insight_user_race').on(t.userId, t.raceId),
		check('insight_words_json', sql`json_valid(words)`)
	]
);

/**
 * MCP クライアント（Claude・ChatGPT など）。OAuth の動的クライアント登録（`/oauth/register`）で作られる。
 *
 * 登録は誰でもできる（ログイン前のクライアントが自分で登録する仕組み）ので、**これ自体は何の権限も持たない。**
 * 権限は本人が同意画面で許した `oauth_grant` にだけある。公開クライアントなので秘密鍵も持たない（PKCE で守る）。
 */
export const oauthClient = sqliteTable(
	'oauth_client',
	{
		/** `client_id`。推測できない乱数。 */
		id: text('id').primaryKey(),
		/** クライアントが名乗った名前。同意画面と連携の一覧に出す（自己申告なので、行き先のホストも並べて出す）。 */
		name: text('name').notNull(),
		/** 登録された戻り先。認可の要求はこのどれかと一致しなければ受けない（ループバックだけポートを問わない）。 */
		redirectUris: text('redirect_uris', { mode: 'json' }).$type<string[]>().notNull(),
		/**
		 * 初めて連携（同意）した時刻。NULL は一度も連携していない登録で、数の上限と24時間の期限の対象になる。
		 * 一度でも連携した登録は、連携が解除されたあとも残す（同じアプリからつなぎ直せるように）。
		 */
		connectedAt: integer('connected_at'),
		/**
		 * どこから来た登録か。`registered` は動的クライアント登録（`/oauth/register`。id は uma-memo が振る）。
		 * `metadata` は Client ID Metadata Document（id は文書の HTTPS の URL。同意画面を開いたときに取得する）。
		 */
		source: text('source', { enum: ['registered', 'metadata'] })
			.notNull()
			.default('registered'),
		/** `metadata` の文書を最後に取得した時刻。24時間を過ぎたら、次に同意画面を開いたときに取り直す。 */
		fetchedAt: integer('fetched_at'),
		createdAt: createdAt()
	},
	(t) => [
		// 直近の登録の数（毎分の上限）。
		index('oauth_client_created').on(t.createdAt),
		// 一度も連携していない登録の数と、期限切れの掃除。
		index('oauth_client_unconnected').on(t.connectedAt, t.createdAt)
	]
);

/**
 * 本人がクライアントに許した連携。1人・1クライアントにつき1行。
 *
 * 消すと（`/settings/connections` の「連携を解除」）、そこから出した認可コードとトークンが CASCADE で消え、
 * 次の呼び出しから通らなくなる。
 */
export const oauthGrant = sqliteTable(
	'oauth_grant',
	{
		id: text('id').primaryKey(),
		userId: text('user_id')
			.notNull()
			.references(() => user.id, { onDelete: 'cascade' }),
		clientId: text('client_id')
			.notNull()
			.references(() => oauthClient.id, { onDelete: 'cascade' }),
		/** 最後の同意で許したスコープ（一覧に出す用）。効くのはトークンごとの `scopes`。 */
		scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
		/** 最後にトークンを出し直した時刻（unixepoch）。呼び出しのたびには書かない。 */
		lastUsedAt: integer('last_used_at'),
		createdAt: createdAt()
	},
	(t) => [
		uniqueIndex('oauth_grant_user_client').on(t.userId, t.clientId),
		index('oauth_grant_client').on(t.clientId)
	]
);

/** 認可コード。1回だけ使え、5分で切れる。セッションと同じく SHA-256 だけを持つ。 */
export const oauthCode = sqliteTable(
	'oauth_code',
	{
		/** コードの SHA-256（hex）。 */
		id: text('id').primaryKey(),
		grantId: text('grant_id')
			.notNull()
			.references(() => oauthGrant.id, { onDelete: 'cascade' }),
		scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
		/** 認可の要求に来た戻り先。トークンの要求でも同じ値が来なければ渡さない。 */
		redirectUri: text('redirect_uri').notNull(),
		/** PKCE（S256）の code_challenge。 */
		codeChallenge: text('code_challenge').notNull(),
		expiresAt: integer('expires_at').notNull()
	},
	// 連携の解除（CASCADE）と同意し直しでの削除用と、期限切れの掃除用。
	(t) => [index('oauth_code_grant').on(t.grantId), index('oauth_code_expires').on(t.expiresAt)]
);

/**
 * アクセストークンとリフレッシュトークン。生の値は持たず SHA-256 だけ（セッションと同じ）。
 *
 * リフレッシュトークンは使うたびに作り直す（OAuth 2.1 の公開クライアントの決まり）。使ったものは
 * 消さずに `used_at` を付けて残し、**同じものがもう一度来たら盗まれたとみなして連携ごと消す。**
 * ただし応答が届かずに送り直されたもの（30分の内で、次のトークンがまだ使われていない）は受ける（auth/oauth.ts）。
 */
export const oauthToken = sqliteTable(
	'oauth_token',
	{
		id: text('id').primaryKey(),
		grantId: text('grant_id')
			.notNull()
			.references(() => oauthGrant.id, { onDelete: 'cascade' }),
		kind: text('kind', { enum: ['access', 'refresh'] }).notNull(),
		/** このトークンで呼べる範囲。同意のあとで連携のスコープが変わっても、出したときの値で効く。 */
		scopes: text('scopes', { mode: 'json' }).$type<string[]>().notNull(),
		expiresAt: integer('expires_at').notNull(),
		/**
		 * リフレッシュトークンは使った時刻（使用済みの印）。アクセストークンは初めて /mcp で使われた時刻
		 * （リフレッシュの送り直しか盗まれたトークンかを分ける。auth/oauth.ts の judgeRetry）。
		 */
		usedAt: integer('used_at'),
		/**
		 * このトークンを出したリフレッシュトークンの id（ハッシュ）。認可コードから出したものは NULL。
		 * 応答が届かずに同じリフレッシュトークンで送り直されたとき、届かなかった1組を見つけて止めるのに使う。
		 */
		parentId: text('parent_id'),
		createdAt: createdAt()
	},
	(t) => [
		index('oauth_token_grant').on(t.grantId),
		index('oauth_token_expires').on(t.expiresAt),
		index('oauth_token_parent').on(t.parentId)
	]
);

/**
 * MCP の tool の呼び出しの、今週の回数。**1人1行**で、週が変わったら上書きする（行は週ごとに増えない）。
 *
 * 連携（`oauth_grant`）ごとではなくユーザーごとに数える。Claude と ChatGPT の両方をつないでも上限は合算で、
 * 連携を作り直しても逃れられない。`week_start` はその週の始まり（水曜 12:00 JST）の unix 秒で、
 * 数える側（`services/mcp-usage.ts`）が今週と違えば 0 から数え直す。上限の数字は `utils/mcp-quota.ts`。
 * 管理者が行を消すと 0 に戻る（次の呼び出しで作り直される）。
 */
export const mcpUsage = sqliteTable('mcp_usage', {
	userId: text('user_id')
		.primaryKey()
		.references(() => user.id, { onDelete: 'cascade' }),
	weekStart: integer('week_start').notNull(),
	reads: integer('reads').notNull().default(0),
	writes: integer('writes').notNull().default(0),
	updatedAt: updatedAt()
});

export const userRelations = relations(user, ({ many }) => ({
	sessions: many(session)
}));

export const sessionRelations = relations(session, ({ one }) => ({
	user: one(user, { fields: [session.userId], references: [user.id] })
}));

export type Horse = typeof horse.$inferSelect;
export type Race = typeof race.$inferSelect;
export type RaceEntry = typeof raceEntry.$inferSelect;
export type RaceOddsRow = typeof raceOdds.$inferSelect;
export type Note = typeof note.$inferSelect;
export type NoteKind = Note['kind'];
export type NoteVisibility = Note['visibility'];
export type User = typeof user.$inferSelect;
export type Session = typeof session.$inferSelect;
export type MuseToken = typeof museToken.$inferSelect;
export type UserRole = User['role'];
export type UserAccountType = User['accountType'];
export type DataImport = typeof dataImport.$inferSelect;

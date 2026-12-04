import {
	and,
	asc,
	between,
	count,
	countDistinct,
	desc,
	eq,
	inArray,
	like,
	lt,
	lte,
	or,
	sql
} from 'drizzle-orm';
import { ulid } from 'ulidx';
import type { Db } from '#lib/server/db/index.ts';
import { horse, note, race, raceEntry, type Race } from '#lib/server/db/schema.ts';
import { CANDIDATE_MARK } from '#lib/schemas/note.ts';
import { GRADED, type FinishStatus } from '#lib/schemas/race.ts';
import type { HorseSex, TrainingCenter } from '#lib/schemas/horse.ts';
import { addDays, currentWeek, shiftWeek, weekLookupRange, type Week } from '#lib/utils/date.ts';
import { groupByWeek, type AwaitingWeek } from '#lib/utils/dashboard.ts';
import type { RideForRecord } from '#lib/utils/jockey-horse-record.ts';
import { PAGE_SIZE, toPage, type Page } from '#lib/utils/paging.ts';
import { EMPTY_RACE_FILTER, yearRange, type RaceFilter } from '#lib/utils/race-filter.ts';
import { findOrCreateHorse } from './horses';

export type RaceListItem = Pick<
	Race,
	'id' | 'date' | 'course' | 'raceNumber' | 'name' | 'grade' | 'className' | 'surface' | 'distance'
> & {
	entryCount: number;
	noteCount: number;
	/** 着順の入った出走の数。行き先（予想かふりかえりか）を決める（→ `opensReview`）。 */
	resultCount: number;
	/** 自分のふりかえり（`race` と `entry`）の数。書いてあれば結果の前でもふりかえりへ向ける。 */
	reviewCount: number;
	/** 自分の気づき（レース直後に馬へ付けた言葉・自由入力）を残した馬の数。あれば結果の前でもふりかえりへ向ける。ふりかえり済には数えない。 */
	insightCount: number;
};

/**
 * レースの着順の入った出走の数。どの画面でもリンク先を `isSettled` で決めるための材料。
 *
 * 出走やメモとの JOIN で行が増えるクエリにもそのまま足せるよう、相関サブクエリにする。
 * **外側の列を `${}` で埋めない。** Drizzle が修飾なしで展開して内側の race_entry に
 * 束縛される（`listRaces` の注記）。代わりに外側の `"race"."id"` を文字で書くので、
 * 外側のクエリに `race` が別名なしで入っていることが前提。LEFT JOIN で race が無い行は 0。
 */
export function raceResultCount() {
	return sql<number>`(SELECT count(*) FROM race_entry AS settled WHERE settled.race_id = "race"."id" AND settled.finish_position IS NOT NULL)`;
}

/**
 * 自分が気づきを残した馬の数。`raceResultCount` と同じ理由で相関サブクエリにし、外側の `"race"."id"` を文字で書く。
 * 他人の分は数えない（`user_id = :viewer`）。
 */
export function raceInsightCount(viewerId: string) {
	return sql<number>`(SELECT count(*) FROM race_entry_insight AS ri WHERE ri.race_id = "race"."id" AND ri.user_id = ${viewerId})`;
}

/**
 * 絞り込み条件 → WHERE。指定の無い項目は `undefined` を渡して外す。
 *
 * `and` は `undefined` を捨てるので、全部空なら `undefined`（＝絞らない）になる。
 * 格付けは `IN` なので複数指定が OR になる。名前は部分一致で、
 * `name` が NULL の行は LIKE が NULL を返して自然に落ちる（名前未設定のレースは
 * 名前で探せない、で正しい）。
 */
function raceFilterWhere(filter: RaceFilter) {
	const year = filter.year === null ? null : yearRange(filter.year);
	return and(
		year ? between(race.date, year.from, year.to) : undefined,
		filter.grades.length > 0 ? inArray(race.grade, filter.grades) : undefined,
		filter.q ? like(race.name, `%${filter.q}%`) : undefined
	);
}

/**
 * レース一覧。日付降順（pages.md）。
 *
 * 件数は LEFT JOIN + GROUP BY。相関サブクエリを raw な `sql` で書くと
 * Drizzle が列をテーブル修飾なしで展開し、内側のテーブルの同名列に
 * 束縛されて壊れる（horses.ts の listHorses に同じ注記あり）。
 *
 * `filter` は年度・格付け・レース名の絞り込み（→ `#lib/utils/race-filter`）。
 * **メモ件数は viewer 自身のぶんだけ**を数えるのは絞り込みの有無によらない。
 *
 * `offset` 件目から `PAGE_SIZE` 件ずつ返す（画面は下端で続きを読む → `#lib/utils/paging`）。
 * 並びの最後に id を足してあるのは、同じ日・同じ R の別の場が offset の切れ目をまたいでも
 * 毎回同じ順に並べ、ページの間で重なったり抜けたりしないようにするため。
 */
export async function listRaces(
	db: Db,
	viewerId: string,
	filter: RaceFilter = EMPTY_RACE_FILTER,
	offset = 0
): Promise<Page<RaceListItem>> {
	const rows = await db
		.select({
			id: race.id,
			date: race.date,
			course: race.course,
			raceNumber: race.raceNumber,
			name: race.name,
			grade: race.grade,
			className: race.className,
			surface: race.surface,
			distance: race.distance,
			entryCount: countDistinct(raceEntry.id),
			noteCount: countDistinct(note.id),
			resultCount: raceResultCount(),
			reviewCount: sql<number>`count(DISTINCT CASE WHEN ${note.kind} IN ('race', 'entry') THEN ${note.id} END)`,
			insightCount: raceInsightCount(viewerId)
		})
		.from(race)
		.leftJoin(raceEntry, eq(raceEntry.raceId, race.id))
		.leftJoin(note, and(eq(note.raceId, race.id), eq(note.authorId, viewerId)))
		.where(raceFilterWhere(filter))
		.groupBy(race.id)
		.orderBy(desc(race.date), desc(race.raceNumber), asc(race.id))
		.limit(PAGE_SIZE + 1)
		.offset(offset);
	return toPage(rows, offset);
}

/** 絞り込みに当たるレースの数。一覧の「N 件」に出す（読んだ件数ではなく全体）。 */
export async function countRaces(db: Db, filter: RaceFilter = EMPTY_RACE_FILTER): Promise<number> {
	const rows = await db.select({ n: count() }).from(race).where(raceFilterWhere(filter));
	return rows.at(0)?.n ?? 0;
}

/**
 * 期間内のレースに添える、自分のメモの種類別の件数。ダッシュボードの進み具合
 * （見立て済・印 N頭・ふりかえり済 → `#lib/utils/dashboard` の `raceProgress`）の材料。
 */
export type RaceProgressItem = RaceListItem & {
	/** 見立て（`race_preview`）。 */
	outlookCount: number;
	/** 印を付けた出走前メモ。 */
	markCount: number;
};

/**
 * 期間内のレース。ダッシュボードの「今週のレース」「過去のレース」が読む。
 *
 * **重賞に絞らない**（`/this-week` とはここが違う）。ダッシュボードは予想の入口ではなく
 * 自分が書いたもの・これから書くものの置き場なので、条件戦が落ちると歯抜けに見える。
 *
 * `order` は日付の向き。今週は昇順（先に走るレースから）、過去は降順（最後に走ったレースから）。
 * 件数は `listRaces` と同じで viewer 自身のメモだけを数える。
 *
 * 種類別の件数は `count(DISTINCT CASE ...)`。出走馬との JOIN で行が増えるので、
 * 素の `sum(CASE ...)` だと出走馬の頭数ぶん水増しされる。
 */
export async function listRacesBetween(
	db: Db,
	viewerId: string,
	range: { from: string; to: string },
	order: 'asc' | 'desc' = 'asc'
): Promise<RaceProgressItem[]> {
	const dir = order === 'asc' ? asc : desc;

	return db
		.select({
			id: race.id,
			date: race.date,
			course: race.course,
			raceNumber: race.raceNumber,
			name: race.name,
			grade: race.grade,
			className: race.className,
			surface: race.surface,
			distance: race.distance,
			entryCount: countDistinct(raceEntry.id),
			noteCount: countDistinct(note.id),
			resultCount: raceResultCount(),
			outlookCount: sql<number>`count(DISTINCT CASE WHEN ${note.kind} = 'race_preview' THEN ${note.id} END)`,
			markCount: sql<number>`count(DISTINCT CASE WHEN ${note.kind} = 'preview' AND ${note.mark} IS NOT NULL AND ${note.mark} <> ${CANDIDATE_MARK} THEN ${note.id} END)`,
			reviewCount: sql<number>`count(DISTINCT CASE WHEN ${note.kind} IN ('race', 'entry') THEN ${note.id} END)`,
			insightCount: raceInsightCount(viewerId)
		})
		.from(race)
		.leftJoin(raceEntry, eq(raceEntry.raceId, race.id))
		.leftJoin(note, and(eq(note.raceId, race.id), eq(note.authorId, viewerId)))
		.where(between(race.date, range.from, range.to))
		.groupBy(race.id)
		.orderBy(dir(race.date), dir(race.raceNumber))
		.limit(100);
}

/**
 * 登録されているレースの開催年。絞り込みの選択肢に使う。新しい年が先。
 *
 * 選択肢を固定の範囲で作らない。データの無い年を出しても選ばせるだけ無駄で、
 * 逆に範囲を決め打つと古い開催を入れたときに選べなくなる。
 */
export async function listRaceYears(db: Db): Promise<number[]> {
	const rows = await db
		.selectDistinct({ year: sql<string>`substr(${race.date}, 1, 4)`.as('year') })
		.from(race);
	return rows.map((r) => Number(r.year)).sort((a, b) => b - a);
}

export async function getRace(db: Db, id: string): Promise<Race | null> {
	const rows = await db.select().from(race).where(eq(race.id, id)).limit(1);
	return rows.at(0) ?? null;
}

/**
 * 画面（/races/new）から入れる項目。取得元の値は YAML からだけ入れ、画面の入力には置かない（product.md `race`）。
 *
 * - 取得元の ID と発走時刻（`data:fetch entries`）: オッズを取りに行く対象を決めるもので、
 *   手で打ち間違えると別のレースのオッズが付く
 * - 頭数・勝ち馬・2着馬（`data:fetch past` / `result`）とラップ（`result`）: 取得元の値をそのまま持つ
 */
export type CreateRaceInput = Omit<
	Race,
	| 'id'
	| 'createdBy'
	| 'createdAt'
	| 'updatedAt'
	| 'externalRef'
	| 'startTime'
	| 'fieldSize'
	| 'winnerName'
	| 'runnerUpName'
	| 'laps'
>;

export async function createRace(
	db: Db,
	input: CreateRaceInput,
	createdBy: string
): Promise<string> {
	const id = ulid();
	await db.insert(race).values({ ...input, id, createdBy });
	return id;
}

export type EntryRow = {
	horseName: string;
	bracket: number | null;
	horseNumber: number | null;
	jockey: string | null;
	finishPosition: number | null;
	/** 着順が無い理由（取消・除外・中止・失格）。無ければ null。 */
	finishStatus: FinishStatus | null;
	finishTime: string | null;
	margin: string | null;
	last3f: number | null;
	popularity: number | null;
};

export type RaceEntryView = {
	entryId: string;
	horseId: string;
	horseName: string;
	/** 馬の性と生年。出走馬の行の性齢（`sexAgeLabel`）の材料。分からなければ null。 */
	sex: HorseSex | null;
	birthYear: number | null;
	bracket: number | null;
	horseNumber: number | null;
	jockey: string | null;
	finishPosition: number | null;
	/** 着順が無い理由（取消・除外・中止・失格）。無ければ null。 */
	finishStatus: FinishStatus | null;
	finishTime: string | null;
	/** JRA の結果で「レコード」と書かれた1着の走り。NULL（まだ取っていない）は false。 */
	record: boolean;
	margin: string | null;
	last3f: number | null;
	popularity: number | null;
	/** 通過順（`5-5-4-2`）。ふりかえり画面が4コーナーの位置を出すのに使う。 */
	passing: string | null;
	/** 斤量。分からなければ null。 */
	weightCarried: number | null;
	/** 結果として入る確定の単勝オッズと馬体重（増減）。出走前は null。 */
	odds: number | null;
	horseWeight: number | null;
	horseWeightDiff: number | null;
	/**
	 * 馬名を押して開く基本情報の材料（馬の画面の頭と同じ項目）。分からない項目は null。
	 * 馬の列をそのまま持つ（JOIN 済みの horse から読むだけで、問い合わせは増えない）。
	 */
	sire: string | null;
	dam: string | null;
	damSire: string | null;
	trainer: string | null;
	trainingCenter: TrainingCenter | null;
};

/** ふりかえりの出走馬。形は予想と同じ（確定の単勝・馬体重も `RaceEntryView` に入った）。並びだけが違う。 */
export type ReviewEntryView = RaceEntryView;

/** そのレースの出走馬。着順 → 馬番の順に並べる（ふりかえり用）。 */
export async function listEntries(db: Db, raceId: string): Promise<ReviewEntryView[]> {
	return reviewEntriesQuery(db, raceId);
}

/** ふりかえりのレースと出走馬を1往復で読む。 */
export async function getRaceForReview(db: Db, raceId: string) {
	const [races, entries] = await db.batch([
		db.select().from(race).where(eq(race.id, raceId)).limit(1),
		reviewEntriesQuery(db, raceId)
	]);
	return { race: races[0] ?? null, entries };
}

function reviewEntriesQuery(db: Db, raceId: string) {
	return (
		db
			.select({
				entryId: sql<string>`${raceEntry.id}`.as('review_entry_id'),
				horseId: horse.id,
				horseName: horse.name,
				sex: horse.sex,
				birthYear: horse.birthYear,
				sire: horse.sire,
				dam: horse.dam,
				damSire: horse.damSire,
				trainer: horse.trainer,
				trainingCenter: horse.trainingCenter,
				bracket: raceEntry.bracket,
				horseNumber: raceEntry.horseNumber,
				jockey: raceEntry.jockey,
				finishPosition: raceEntry.finishPosition,
				finishStatus: raceEntry.finishStatus,
				finishTime: raceEntry.finishTime,
				record:
					sql<boolean>`coalesce(${raceEntry.record} = 1 AND ${raceEntry.finishPosition} = 1, 0)`.mapWith(
						Boolean
					),
				margin: raceEntry.margin,
				last3f: raceEntry.last3f,
				popularity: raceEntry.popularity,
				passing: raceEntry.passing,
				// 確定の単勝・馬体重と増減。ふりかえりの行が、予想画面の行と同じ位置に出す。
				odds: raceEntry.odds,
				horseWeight: raceEntry.horseWeight,
				horseWeightDiff: raceEntry.horseWeightDiff,
				weightCarried: raceEntry.weightCarried
			})
			.from(raceEntry)
			.innerJoin(horse, eq(raceEntry.horseId, horse.id))
			.where(eq(raceEntry.raceId, raceId))
			// 着順未確定（NULL）は後ろへ。
			.orderBy(
				sql`CASE WHEN ${raceEntry.finishPosition} IS NULL THEN 1 ELSE 0 END`,
				raceEntry.finishPosition,
				raceEntry.horseNumber
			)
	);
}

/**
 * 出走馬をまとめて保存する。
 *
 * 付け替えを「削除＋再作成」ではなく UPDATE で扱うのが肝。
 * race_entry を消すと、そこに紐づく note が ON DELETE CASCADE で道連れになる
 * （product.md 第5章「`note` の非正規化」のリスク）。
 * そのため既存の馬はそのまま UPDATE し、フォームから消えた行だけを削除する。
 */
export async function saveEntries(
	db: Db,
	raceId: string,
	rows: EntryRow[],
	userId: string
): Promise<{ saved: number; removed: number }> {
	const existing = await db
		.select({ id: raceEntry.id, horseId: raceEntry.horseId })
		.from(raceEntry)
		.where(eq(raceEntry.raceId, raceId));

	const byHorseId = new Map(existing.map((e) => [e.horseId, e.id]));
	const keptHorseIds = new Set<string>();

	const statements = [];

	for (const row of rows) {
		if (!row.horseName.trim()) continue;

		// 馬の引き当ては1頭ずつ走る。MVP では許容（Phase 2 でサジェストに置き換える）。
		const horseId = await findOrCreateHorse(db, row.horseName, userId);
		keptHorseIds.add(horseId);

		const values = {
			bracket: row.bracket,
			horseNumber: row.horseNumber,
			jockey: row.jockey,
			finishPosition: row.finishPosition,
			finishStatus: row.finishStatus,
			finishTime: row.finishTime,
			margin: row.margin,
			last3f: row.last3f,
			popularity: row.popularity
		};

		const existingId = byHorseId.get(horseId);
		if (existingId) {
			statements.push(db.update(raceEntry).set(values).where(eq(raceEntry.id, existingId)));
		} else {
			statements.push(db.insert(raceEntry).values({ id: ulid(), raceId, horseId, ...values }));
		}
	}

	// フォームから消えた出走馬は削除する。紐づく note・race_entry_insight（レース直後の気づき）も CASCADE で消える（取り下げと違い、近況メモへは移さない）。
	const removed = existing.filter((e) => !keptHorseIds.has(e.horseId));
	for (const e of removed) {
		statements.push(db.delete(raceEntry).where(eq(raceEntry.id, e.id)));
	}

	if (statements.length > 0) {
		// batch は1トランザクション。途中で失敗しても半分だけ保存される事故が起きない。
		await db.batch(statements as [(typeof statements)[number], ...typeof statements]);
	}

	return { saved: keptHorseIds.size, removed: removed.length };
}

/**
 * 一覧に出すレースの条件。JRA（course が10場の選択式）の、芝の重賞とダートの G1。
 * ダートは G1 だけ（G2・G3 は入れない）。障害は格を問わず入れない。
 */
const thisWeekTarget = or(
	and(inArray(race.grade, [...GRADED]), eq(race.surface, '芝')),
	and(eq(race.grade, 'G1'), eq(race.surface, 'ダート'))
);

/**
 * 開催日だけを返す。週の終わりが月曜・火曜まで伸びるかの判定に使う。
 *
 * 一覧と同じ条件で引く。画面に出ないレースで週を伸ばしても、伸ばした先に出るものが無い。
 */
async function listGradedRaceDates(db: Db, from: string, to: string): Promise<string[]> {
	const rows = await db
		.selectDistinct({ date: race.date })
		.from(race)
		.where(and(between(race.date, from, to), thisWeekTarget));
	return rows.map((r) => r.date);
}

/**
 * 表示する週を決める。`offset` は一覧の「前の週 / 次の週」ぶん。
 *
 * 連休は月曜・火曜まで開催があるので、週の終わりは登録済みの開催日を見て決まる
 * （→ `#lib/utils/date` の `currentWeek`）。判定に要る日付は今週と移動先の前後に限られるので、
 * まとめて1回で引いてから週を解決する。
 */
export async function resolveWeek(db: Db, offset: number, now: Date = new Date()): Promise<Week> {
	const { from, to } = weekLookupRange(now, offset);
	const dates = await listGradedRaceDates(db, from, to);
	return shiftWeek(currentWeek(now, dates), offset, dates);
}

export type AwaitingReviewRace = Pick<
	Race,
	'id' | 'date' | 'course' | 'raceNumber' | 'name' | 'grade'
>;

/**
 * ふりかえり待ち。**予想した（見立てか印を付けた）のに、結果が出たあとに何も書いていない**レースを、開催週ごとに返す。
 *
 * - 結果が出た — 当日以前で、着順の入った出走がある（`isSettled` と同じ線引き）
 * - 予想した — 本人の `race_preview`、または本人の印（`✓` の候補は除く）
 * - ふりかえっていない — 本人の `race` / `entry` が無い。気づき（insight）は見ない（`reviewCount` と同じ）
 *
 * LIMIT は付けない。本人が予想したレースに絞った集合なので大きくならず、
 * 100件で切ると古い週に届かなくなる。他人のメモは数えない（`author_id = :viewer`）。
 * 本人のメモ（`note_author_race_id`）から入り、今日以前の race を全件なめない。
 * 週の判定に要る開催日は、本人が予想した最古のレースの14日前（前の週が月・火まで伸びているかには8日前まで要る。余裕を見る）から
 * 今日の翌週まで。**`db.batch` の1往復**で、レースと一緒に引く（1リクエストの D1 往復は10以内 → architecture.md 7-1）。
 * 開催日の範囲は、ふりかえり待ちに絞る前の「予想したレース」の最古から取る。範囲が少し広がるだけで、週の判定は変わらない。
 */
export async function listAwaitingReview(
	db: Db,
	viewerId: string,
	today: string
): Promise<AwaitingWeek<AwaitingReviewRace>[]> {
	// 本人が予想した（見立てか、✓ 以外の印を付けた）レース。
	const predicted = sql`SELECT p.race_id FROM note AS p WHERE p.author_id = ${viewerId} AND (p.kind = 'race_preview' OR (p.kind = 'preview' AND p.mark IS NOT NULL AND p.mark <> ${CANDIDATE_MARK}))`;

	const [rows, dateRows] = await db.batch([
		db
			.select({
				id: race.id,
				date: race.date,
				course: race.course,
				raceNumber: race.raceNumber,
				name: race.name,
				grade: race.grade
			})
			.from(race)
			.where(
				and(
					lte(race.date, today),
					sql`${race.id} IN (${predicted})`,
					sql`EXISTS (SELECT 1 FROM race_entry AS settled WHERE settled.race_id = ${race.id} AND settled.finish_position IS NOT NULL)`,
					sql`NOT EXISTS (SELECT 1 FROM note AS r WHERE r.race_id = ${race.id} AND r.author_id = ${viewerId} AND r.kind IN ('race', 'entry'))`
				)
			)
			.orderBy(desc(race.date), asc(race.raceNumber)),
		db
			.selectDistinct({ date: race.date })
			.from(race)
			.where(
				and(
					thisWeekTarget,
					lte(race.date, addDays(today, 8)),
					// サブクエリが NULL（予想したレースが無い）なら、比較が NULL になって行は返らない。
					sql`${race.date} >= date((SELECT min(m.date) FROM race AS m WHERE m.id IN (${predicted})), '-14 days')`
				)
			)
	]);
	if (rows.length === 0) return [];

	return groupByWeek(
		rows,
		dateRows.map((r) => r.date)
	);
}

/**
 * 今週の重賞。予想の入口。
 *
 * 対象は **JRA の、芝の重賞とダートの G1** に絞る。
 * - JRA — `course` が10場の選択式なので、列の値がそのまま JRA であることを意味する
 * - 芝の重賞 — `G1` / `G2` / `G3` のみ。`L` / `OP` は重賞ではない
 * - ダートの G1 — ダートの G2・G3 と、障害は対象外
 *
 * 週の範囲（連休は火曜まで）は `resolveWeek` が決める。
 * 該当が無い週は空で返す。条件を緩めて埋めたりはしない。
 */
export async function listGradedRacesInWeek(
	db: Db,
	week: Week,
	viewerId: string
): Promise<RaceListItem[]> {
	return db
		.select({
			id: race.id,
			date: race.date,
			course: race.course,
			raceNumber: race.raceNumber,
			name: race.name,
			grade: race.grade,
			className: race.className,
			surface: race.surface,
			distance: race.distance,
			entryCount: countDistinct(raceEntry.id),
			noteCount: countDistinct(note.id),
			resultCount: raceResultCount(),
			reviewCount: sql<number>`count(DISTINCT CASE WHEN ${note.kind} IN ('race', 'entry') THEN ${note.id} END)`,
			insightCount: raceInsightCount(viewerId)
		})
		.from(race)
		.leftJoin(raceEntry, eq(raceEntry.raceId, race.id))
		.leftJoin(note, and(eq(note.raceId, race.id), eq(note.authorId, viewerId)))
		.where(and(between(race.date, week.start, week.end), thisWeekTarget))
		.groupBy(race.id)
		.orderBy(asc(race.date), asc(race.raceNumber));
}

/**
 * 出馬表の並びで出走馬を返す（予想用）。
 *
 * 馬番の昇順。**馬番が未定（枠順確定前）の馬は後ろに回し、馬名順で並べる。**
 * 着順では並べない。出走前なので着順はまだ無い。
 */
export async function listEntriesForPreview(db: Db, raceId: string): Promise<RaceEntryView[]> {
	return previewEntriesQuery(db, raceId);
}

/** レースと出馬表を1往復で読む。セッション更新時にも予想ページを10クエリ以内に収める。 */
export async function getRaceForPreview(db: Db, raceId: string) {
	const [races, entries] = await db.batch([
		db.select().from(race).where(eq(race.id, raceId)).limit(1),
		previewEntriesQuery(db, raceId)
	]);
	return { race: races[0] ?? null, entries };
}

function previewEntriesQuery(db: Db, raceId: string) {
	return db
		.select({
			entryId: sql<string>`${raceEntry.id}`.as('preview_entry_id'),
			horseId: horse.id,
			horseName: horse.name,
			sex: horse.sex,
			birthYear: horse.birthYear,
			sire: horse.sire,
			dam: horse.dam,
			damSire: horse.damSire,
			trainer: horse.trainer,
			trainingCenter: horse.trainingCenter,
			bracket: raceEntry.bracket,
			horseNumber: raceEntry.horseNumber,
			jockey: raceEntry.jockey,
			// 出馬表の公開後に騎手が変わったときの、発表時の騎手。変わっていなければ NULL。
			announcedJockey: raceEntry.announcedJockey,
			weightCarried: raceEntry.weightCarried,
			odds: raceEntry.odds,
			horseWeight: raceEntry.horseWeight,
			horseWeightDiff: raceEntry.horseWeightDiff,
			// NULL = 不明（「着用なし」ではない）。
			blinker: raceEntry.blinker,
			finishPosition: raceEntry.finishPosition,
			finishStatus: raceEntry.finishStatus,
			finishTime: raceEntry.finishTime,
			record:
				sql<boolean>`coalesce(${raceEntry.record} = 1 AND ${raceEntry.finishPosition} = 1, 0)`.mapWith(
					Boolean
				),
			margin: raceEntry.margin,
			last3f: raceEntry.last3f,
			popularity: raceEntry.popularity,
			passing: raceEntry.passing
		})
		.from(raceEntry)
		.innerJoin(horse, eq(raceEntry.horseId, horse.id))
		.where(eq(raceEntry.raceId, raceId))
		.orderBy(
			sql`CASE WHEN ${raceEntry.horseNumber} IS NULL THEN 1 ELSE 0 END`,
			asc(raceEntry.horseNumber),
			asc(horse.name)
		);
}

/** 馬柱1走ぶん。過去のレースの race_entry がそのまま材料になる。 */
export type PastRun = {
	entryId: string;
	horseId: string;
	raceId: string;
	date: string;
	course: string;
	raceNumber: number | null;
	raceName: string | null;
	grade: string | null;
	/** 条件戦のクラス（`1勝クラス` 等）。重賞は格があるので普通は NULL。 */
	className: string | null;
	surface: string | null;
	distance: number | null;
	trackCondition: string | null;
	/** 出走頭数。race_entry の行数ではなく取得元の値（過去走は気にしている馬しか入っていない）。 */
	fieldSize: number | null;
	/** 勝ち馬と2着馬の馬名（race の列）。この馬が勝った走では2着馬を出す。 */
	winnerName: string | null;
	runnerUpName: string | null;
	/** 勝ち馬とのタイム差（秒）。勝ち馬は2着との差が負で入る。 */
	timeDiff: number | null;
	bracket: number | null;
	horseNumber: number | null;
	finishPosition: number | null;
	/** 着順が無い理由（取消・除外・中止・失格）。無ければ null。 */
	finishStatus: FinishStatus | null;
	popularity: number | null;
	last3f: number | null;
	/** 走破タイム。`1:58.4` のような文字列のまま（取得元の表記）。 */
	finishTime: string | null;
	/** JRA の結果で「レコード」と書かれた1着の走り。NULL（まだ取っていない）は false。 */
	record: boolean;
	/** 通過順。`5-5-4-2` のような文字列のまま。コーナーの数だけ並ぶ。 */
	passing: string | null;
	margin: string | null;
	jockey: string | null;
	/** 前走との比べに使う。斤量（kg）とブリンカー（NULL = 不明）。 */
	weightCarried: number | null;
	blinker: boolean | null;
};

/**
 * 馬柱の材料。出走馬たちの**このレースより前**の出走歴をまとめて返す。
 *
 * **1クエリ。** 16頭 × 5走を1頭ずつ引くと N+1 になり、D1 の
 * 「1リクエストあたり50クエリ」（architecture.md 7-1）に近づく。
 * `horse_id IN (...)` と窓関数で馬ごとに絞る。全体の LIMIT では、出走の多い馬が
 * 上限を使い切り、別の馬の古い5走が取得できない。
 *
 * 並びは日付の降順。**着順が入っていない行も返す**（出走予定だけ登録して
 * 結果が未入力のレースもある）。表示側で「—」を出すか落とすかを決める。
 */
export async function listPastRuns(
	db: Db,
	horseIds: string[],
	beforeDate: string,
	perHorse = 5
): Promise<Map<string, PastRun[]>> {
	if (horseIds.length === 0) return new Map();
	return groupPastRuns(await pastRunsQuery(db, horseIds, beforeDate, perHorse), perHorse);
}

/**
 * 馬柱の材料に、**騎手×馬のコンビ成績の材料**（このレースより前の全走の騎手・着順・状態）を足して、**1往復**で返す（予想画面）。
 * 馬柱は直近5走だけだが、コンビは5走を超えて数えるので別の問い合わせが要る。往復は増やさず同じ `db.batch` に入れる。
 * 並びは日付の降順。`rides` に入るのは、取消・除外も含めた全走（数え方は `jockeyHorseRecord`）。
 */
export async function listPastRunsWithRides(
	db: Db,
	horseIds: string[],
	beforeDate: string,
	perHorse = 5
): Promise<{ pastRuns: Map<string, PastRun[]>; rides: Map<string, RideForRecord[]> }> {
	if (horseIds.length === 0) return { pastRuns: new Map(), rides: new Map() };
	const [rows, rideRows] = await db.batch([
		pastRunsQuery(db, horseIds, beforeDate, perHorse),
		db
			.select({
				horseId: raceEntry.horseId,
				jockey: raceEntry.jockey,
				finishPosition: raceEntry.finishPosition,
				finishStatus: raceEntry.finishStatus
			})
			.from(raceEntry)
			.innerJoin(race, eq(raceEntry.raceId, race.id))
			.where(and(inArray(raceEntry.horseId, horseIds), lt(race.date, beforeDate)))
			.orderBy(desc(race.date), desc(race.raceNumber), desc(raceEntry.id))
	]);
	const rides = new Map<string, RideForRecord[]>();
	for (const { horseId, ...ride } of rideRows) {
		const list = rides.get(horseId) ?? [];
		list.push(ride);
		rides.set(horseId, list);
	}
	return { pastRuns: groupPastRuns(rows, perHorse), rides };
}

function pastRunsQuery(db: Db, horseIds: string[], beforeDate: string, perHorse: number) {
	const ranked = db
		.select({
			entryId: sql<string>`${raceEntry.id}`.as('past_entry_id'),
			runOrder:
				sql<number>`row_number() over (partition by ${raceEntry.horseId} order by ${race.date} desc, ${race.raceNumber} desc, ${raceEntry.id} desc)`.as(
					'run_order'
				),
			horseId: raceEntry.horseId,
			raceId: sql<string>`${race.id}`.as('past_race_id'),
			date: race.date,
			course: race.course,
			raceNumber: race.raceNumber,
			raceName: race.name,
			grade: race.grade,
			className: race.className,
			surface: race.surface,
			distance: race.distance,
			trackCondition: race.trackCondition,
			fieldSize: race.fieldSize,
			winnerName: race.winnerName,
			runnerUpName: race.runnerUpName,
			timeDiff: raceEntry.timeDiff,
			bracket: raceEntry.bracket,
			horseNumber: raceEntry.horseNumber,
			finishPosition: raceEntry.finishPosition,
			finishStatus: raceEntry.finishStatus,
			popularity: raceEntry.popularity,
			last3f: raceEntry.last3f,
			finishTime: raceEntry.finishTime,
			record: raceEntry.record,
			passing: raceEntry.passing,
			margin: raceEntry.margin,
			jockey: raceEntry.jockey,
			weightCarried: raceEntry.weightCarried,
			blinker: raceEntry.blinker
		})
		.from(raceEntry)
		.innerJoin(race, eq(raceEntry.raceId, race.id))
		.where(and(inArray(raceEntry.horseId, horseIds), lt(race.date, beforeDate)))
		.as('ranked_runs');
	return db
		.select()
		.from(ranked)
		.where(sql`${ranked.runOrder} <= ${perHorse}`)
		.orderBy(sql`${ranked.runOrder}`);
}

function groupPastRuns(
	rows: Awaited<ReturnType<typeof pastRunsQuery>>,
	perHorse: number
): Map<string, PastRun[]> {
	const byHorse = new Map<string, PastRun[]>();
	// runOrder は絞り込みと並べ替えのための列。画面のデータには入れない。
	for (const { runOrder, record, ...r } of rows) {
		if (runOrder > perHorse) continue;
		const list = byHorse.get(r.horseId) ?? [];
		// レコードは1着の行だけ（着順を1着から変えた行には出さない）
		list.push({ ...r, record: (record ?? false) && r.finishPosition === 1 });
		byHorse.set(r.horseId, list);
	}
	return byHorse;
}

/** 馬タイムラインに並べる1走ぶん。メモが無くても出す（pages.md 第5章）。 */
export type HorseRun = {
	/** race_entry.id。同じ出走に対するメモと突き合わせる鍵。 */
	entryId: string;
	raceId: string;
	date: string;
	course: string;
	raceNumber: number | null;
	raceName: string | null;
	grade: string | null;
	className: string | null;
	finishPosition: number | null;
	/** 着順が無い理由（取消・除外・中止・失格）。無ければ null。 */
	finishStatus: FinishStatus | null;
	/** そのレースで着順の入った出走の数（この馬が取消でも、レースの結果が出ていれば 1 以上）。 */
	resultCount: number;
};

/**
 * 馬1頭の出走歴。**メモの有無を見ない。**
 *
 * タイムラインの骨組みになる。メモを書いた日だけが並ぶと、走ったのに何も書かなかった
 * レースがタイムラインから消え、「前走から間隔が空いた」のか「書き忘れた」のかが
 * 読めなくなる。走った事実は race_entry にあるので、それをそのまま骨にする。
 *
 * **未来の開催も落とさない。** 出馬表は開催前に入る（README「出走馬データ」）ので、
 * 次走が決まった時点でタイムラインの先頭に出る。これが馬を追う理由そのもの。
 *
 * 全ユーザー共通のマスタなので viewerId を取らない。ここで返すのは誰が見ても同じ
 * 「走った事実」で、メモは1行も混ざらない（混ぜるのは `mergeHorseTimeline`）。
 * 索引は entry_horse (horse_id) が効く。
 */
export async function listRunsForHorse(db: Db, horseId: string, limit = 200): Promise<HorseRun[]> {
	return db
		.select({
			entryId: raceEntry.id,
			raceId: race.id,
			date: race.date,
			course: race.course,
			raceNumber: race.raceNumber,
			raceName: race.name,
			grade: race.grade,
			className: race.className,
			finishPosition: raceEntry.finishPosition,
			finishStatus: raceEntry.finishStatus,
			resultCount: raceResultCount()
		})
		.from(raceEntry)
		.innerJoin(race, eq(raceEntry.raceId, race.id))
		.where(eq(raceEntry.horseId, horseId))
		.orderBy(desc(race.date), desc(race.raceNumber))
		.limit(limit);
}

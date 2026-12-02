/**
 * ダッシュボードの「次にやること」を組み立てる純ロジック。
 *
 * ダッシュボードは自分が書く場所の目次で、開いたときに知りたいのは
 * 「今週どの馬を狙うか」「どのレースの予想が済んでいて、どれのふりかえりが残っているか」。
 * 材料（出走・メモ・件数）はサービス層が引き、並べ方と言い方はここで決める。
 */

import type { NoteTag } from '#lib/schemas/note.ts';
import { isSettled, isUpcoming, weekContaining, type Week } from './date';

// ---------------------------------------------------------------------------
// 今週出走する注目馬
// ---------------------------------------------------------------------------

/** 次走の結論。`次走買い` / `次走消し` の札から読む。 */
export type WatchVerdict = 'buy' | 'drop';

/**
 * 注目馬の材料1行。**今週の出走1つ × 結論の札が付いた自分のメモ1件**。
 * 同じ出走に何件もメモがあれば、そのぶん行が並ぶ（新しいメモが先）。
 */
export type WatchSourceRow = {
	entryId: string;
	raceId: string;
	raceDate: string;
	/** そのレースの着順の入った出走の数。リンク先を決める（→ `isSettled`）。 */
	resultCount: number;
	course: string;
	raceNumber: number | null;
	raceName: string | null;
	grade: string | null;
	horseId: string;
	horseName: string;
	horseNumber: number | null;
	noteId: string;
	noteBody: string;
	noteTags: NoteTag[];
	noteOccurredAt: string;
};

export type WatchedRunner = Omit<WatchSourceRow, 'noteTags'> & {
	verdict: WatchVerdict;
	/** 結論を書いたメモに付いていた、結論以外の札（`不利` など）。理由として添える。 */
	reasons: NoteTag[];
};

/** 札から結論を読む。両方付いていたら買いを取る（`NOTE_TAGS` の並びと同じ優先）。 */
export function watchVerdict(tags: NoteTag[]): WatchVerdict | null {
	if (tags.includes('次走買い')) return 'buy';
	if (tags.includes('次走消し')) return 'drop';
	return null;
}

/**
 * 今週の出走ごとに、**いちばん新しい結論だけ**を採る。
 *
 * 一度「次走買い」を付けた馬でも、その後のメモで「次走消し」に変えたなら消しが正。
 * 古い札まで拾うと、見限った馬がいつまでも注目馬に出続ける。
 * `rows` は新しいメモが先に並んでいる前提（サービス層が `occurred_at` の降順で返す）。
 *
 * 並びは出走の早い順（日付 → R → 馬番）。今週の予定表として上から読めるように。
 */
export function pickWatchlist(rows: WatchSourceRow[]): WatchedRunner[] {
	const byEntry = new Map<string, WatchedRunner>();

	for (const { noteTags, ...row } of rows) {
		if (byEntry.has(row.entryId)) continue;
		const verdict = watchVerdict(noteTags);
		if (!verdict) continue;
		byEntry.set(row.entryId, {
			...row,
			verdict,
			reasons: noteTags.filter((t) => t !== '次走買い' && t !== '次走消し')
		});
	}

	return [...byEntry.values()].sort(
		(a, b) =>
			a.raceDate.localeCompare(b.raceDate) ||
			(a.raceNumber ?? 0) - (b.raceNumber ?? 0) ||
			(a.horseNumber ?? Infinity) - (b.horseNumber ?? Infinity)
	);
}

// ---------------------------------------------------------------------------
// 推しの出走予定
// ---------------------------------------------------------------------------

/** 推しの馬1頭。 */
export type FavoriteHorse = { horseId: string; horseName: string };

/** 推しの馬の、今日以降の出走1つ。 */
export type FavoriteRun = FavoriteHorse & {
	entryId: string;
	raceId: string;
	raceDate: string;
	/** そのレースの着順の入った出走の数。走り終えたか・リンク先を決める（→ `isSettled`）。 */
	resultCount: number;
	course: string;
	raceNumber: number | null;
	raceName: string | null;
	grade: string | null;
	/** 枠順が出る前（登録の段階）は NULL。 */
	horseNumber: number | null;
};

export type FavoriteSchedule = {
	runs: FavoriteRun[];
	/** 出走予定が1つも無い推し。名前は並べず、推しがいるか（ダッシュボードの「推しの馬をすべて見る」を出すか）の判定に使う。 */
	idle: FavoriteHorse[];
};

/**
 * 推しの出走予定。**まだ走り終えていない出走**を、早い順（日付 → R → 馬名）に並べる。
 *
 * `runs` はサービス層が今日以降で引いたもの。当日のレースは、結果が入るまでは予定に残し、
 * 入ったら外す（`isSettled`）。日付だけで切ると、朝に開いたとき今日の出走が出ない。
 * 出走予定の無い推しは `idle` に分けて返す。
 */
export function favoriteSchedule(
	horses: FavoriteHorse[],
	runs: FavoriteRun[],
	today: string
): FavoriteSchedule {
	const upcoming = runs
		.filter((r) => !isSettled({ date: r.raceDate, resultCount: r.resultCount }, today))
		.sort(
			(a, b) =>
				a.raceDate.localeCompare(b.raceDate) ||
				(a.raceNumber ?? 0) - (b.raceNumber ?? 0) ||
				a.horseName.localeCompare(b.horseName, 'ja')
		);
	const running = new Set(upcoming.map((r) => r.horseId));
	return { runs: upcoming, idle: horses.filter((h) => !running.has(h.horseId)) };
}

// ---------------------------------------------------------------------------
// レースの進み具合
// ---------------------------------------------------------------------------

/** レース1本ぶんの、自分のメモの件数（種類別）。 */
export type RaceProgressSource = {
	date: string;
	/** 着順の入った出走の数。結果が出たか（→ `isSettled`）。 */
	resultCount: number;
	/** 見立て（`race_preview`）。0 か 1。 */
	outlookCount: number;
	/** 印を付けた出走前メモの数。 */
	markCount: number;
	/** ふりかえり（`race` と `entry`）の数。 */
	reviewCount: number;
};

export type ProgressTone = 'done' | 'todo' | 'none';

export type ProgressLabel = { label: string; tone: ProgressTone };

/**
 * 一覧の行に添える進み具合。「メモ 3」では**何が済んでいて何が残っているか**が読めない。
 *
 * - 結果が出る前（開催前・当日の朝・結果の投入前）— 見立てと印。開催前でどちらも無ければ「未着手」
 * - 結果が出たあと — ふりかえりが済んだか。予想だけして書いていなければ「ふりかえり待ち」
 *
 * 境目は日付ではなく `isSettled`（結果が出たか）。レースのリンク先と同じ線引きにしないと、
 * 「ふりかえり待ち」と出ているのに押すと予想画面へ行く、という食い違いが出る。
 * 結果の前にふりかえりを書いていれば、それは「ふりかえり済」のまま出す。
 *
 * 予想していない開催後のレースには何も添えない。ダッシュボードは重賞以外も並べるので、
 * 予想していないレースにまで「未着手」を付けると、全部が宿題に見える。
 */
export function raceProgress(r: RaceProgressSource, today: string): ProgressLabel[] {
	if (r.reviewCount > 0) return [{ label: 'ふりかえり済', tone: 'done' }];

	if (isSettled(r, today)) {
		return predicted(r) ? [{ label: 'ふりかえり待ち', tone: 'todo' }] : [];
	}

	const labels: ProgressLabel[] = [];
	if (r.outlookCount > 0) labels.push({ label: '見立て済', tone: 'done' });
	if (r.markCount > 0) labels.push({ label: `印 ${r.markCount}頭`, tone: 'done' });
	if (labels.length > 0) return labels;
	return isUpcoming(r.date, today) ? [{ label: '未着手', tone: 'none' }] : [];
}

function predicted(r: RaceProgressSource): boolean {
	return r.outlookCount > 0 || r.markCount > 0;
}

/** 週ごとのふりかえり待ち。 */
export type AwaitingWeek<T> = { week: Week; races: T[] };

/**
 * ふりかえり待ちのレースを開催週に分ける。新しい週が先、週の中は日付の降順 → R の昇順。
 *
 * 週の切り方は `weekContaining`（連休の月・火曜は前の週）。`raceDates` は週の判定に要る開催日。
 * 同じレースが2つの週に出ることも、どの週にも入らないこともない。
 */
export function groupByWeek<T extends { date: string; raceNumber?: number | null }>(
	races: T[],
	raceDates: Iterable<string>
): AwaitingWeek<T>[] {
	const dates = new Set(raceDates);
	const byStart = new Map<string, AwaitingWeek<T>>();
	for (const r of races) {
		const week = weekContaining(r.date, dates);
		const group = byStart.get(week.start) ?? { week, races: [] };
		group.races.push(r);
		byStart.set(week.start, group);
	}
	for (const g of byStart.values()) {
		g.races.sort(
			(a, b) => b.date.localeCompare(a.date) || (a.raceNumber ?? 0) - (b.raceNumber ?? 0)
		);
	}
	return [...byStart.values()].sort((a, b) => b.week.start.localeCompare(a.week.start));
}

import { listFavoriteHorses, listFavoriteRuns } from '#lib/server/services/favorites.ts';
import { listRecentNotes, listWatchSources } from '#lib/server/services/notes.ts';
import { listAwaitingReview, listRacesBetween, resolveWeek } from '#lib/server/services/races.ts';
import { favoriteSchedule, pickWatchlist } from '#lib/utils/dashboard.ts';
import { addDays, todayJst, weeksBefore } from '#lib/utils/date.ts';
import { ctx } from '#lib/server/util.ts';
import type { PageServerLoad } from './$types';

/** 「過去のレース」をどこまで遡るか。3週間。 */
const PAST_WEEKS = 3;

/**
 * ダッシュボード: **次にやること**の画面。上から
 * ふりかえり待ち（今週・先週。古いものは `/awaiting-review`）→ 今週出走する注目馬 → 推しの出走予定
 * → 今週のレース → 過去のレース → 最近のメモ。
 *
 * 目的は「次のレースで勝つための積み上げ」なので、開いた瞬間に
 * 「今週どの馬を狙うか」「どのレースの答え合わせが残っているか」が見えることを優先する。
 * 注目馬は自分が付けた「次走買い／次走消し」の札から、ふりかえり待ちは
 * 予想したのにふりかえっていないレースから組む（→ `#lib/utils/dashboard`）。
 * 推しの出走予定は今週に限らない。推しを追う理由は「次どこに出るか」なので、先の登録まで出す。
 *
 * レースを「今週」と「過去」に割るのは、**この画面で知りたいことが2つある**から。
 * これから書くレース（今週の開催）と、書いたか確かめたいレース（終わったばかりの開催）で、
 * 1本の一覧に混ぜて日付順に並べると、先に登録しただけの先の重賞が上を埋めて
 * 今週が見えなくなる。重賞は開催のずっと前に枠だけ登録するので、これは普通に起きる。
 *
 * 「今週」は `/this-week` と同じ範囲（連休は火曜まで → services/races の `resolveWeek`）。
 * 画面の中で週の切り方が違うと、同じレースが今週に出たり出なかったりする。
 */
export const load: PageServerLoad = async ({ locals }) => {
	// 未ログインは紹介ページ（hooks が `/` だけを完全一致で通している）。
	// **DB に触らない。** ここで何か引くと、そのまま誰にでも見える。
	if (!locals.user) return { landing: true as const };

	const { db, user } = ctx(locals);

	// today はレースの行き先と進み具合を決めるのに要る（結果が出るまでは予想画面 → `isSettled`）。
	const today = todayJst();

	// D1 の往復は10以内（architecture.md 7-1）。hooks のセッション2 + 週の解決1 + 並行の読み6 + ふりかえり待ち1（batch）= 10。
	// 週の解決はほかの読みに依存しないので、残りは並行に投げる。
	const week = await resolveWeek(db, 0);
	const thisWeekRange = { from: week.start, to: week.end };

	const [notes, thisWeek, past, watchSources, favoriteHorses, favoriteRuns, awaitingWeeks] =
		await Promise.all([
			listRecentNotes(db, user.id, 20),
			listRacesBetween(db, user.id, thisWeekRange),
			listRacesBetween(db, user.id, weeksBefore(week, PAST_WEEKS), 'desc'),
			listWatchSources(db, user.id, thisWeekRange),
			listFavoriteHorses(db, user.id),
			listFavoriteRuns(db, user.id, today),
			listAwaitingReview(db, user.id, today)
		]);

	const older = awaitingWeeks.filter((w) => w.week.end < addDays(week.start, -1));

	return {
		landing: false as const,
		notes,
		week,
		thisWeek,
		past,
		pastWeeks: PAST_WEEKS,
		today,
		watchlist: pickWatchlist(watchSources),
		favorites: favoriteSchedule(favoriteHorses, favoriteRuns, today),
		// 今週・先週の分だけ出し、それより前は件数だけ返す（全件は `/awaiting-review`）。
		// 週は隙間なく続くので、前日を終わりにもつ週が先週。
		awaiting: {
			thisWeek: awaitingWeeks.find((w) => w.week.start === week.start) ?? null,
			lastWeek: awaitingWeeks.find((w) => w.week.end === addDays(week.start, -1)) ?? null,
			olderCount: older.reduce((n, w) => n + w.races.length, 0),
			// 先々週以前でいちばん新しい週（新しい週が先に並ぶ）。「それより前」を押して1回で開く先。
			olderWeekStart: older.at(0)?.week.start ?? null
		}
	};
};

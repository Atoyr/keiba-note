import { listAwaitingReview } from '#lib/server/services/races.ts';
import { todayJst } from '#lib/utils/date.ts';
import { ctx } from '#lib/server/util.ts';
import type { PageServerLoad } from './$types';

/**
 * ふりかえり待ちの一覧。ホームは今週・先週だけを出すので、溜まった古い宿題はここから開く。
 *
 * 週ごとのアコーディオンで、全部の週のレースを返す。`?week=YYYY-MM-DD`（週の開始日）で開く週を決める。
 * 無指定は最新の週。指定した週が無い（不正な値・もう書き終えた週）ときは `openWeek` が null（全部閉じる）で、
 * `requested` に値を返す。
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const { db, user } = ctx(locals);

	const groups = await listAwaitingReview(db, user.id, todayJst());
	const requested = url.searchParams.get('week');

	const openWeek =
		requested === null
			? (groups[0]?.week.start ?? null)
			: (groups.find((g) => g.week.start === requested)?.week.start ?? null);

	return {
		weeks: groups.map((g) => ({
			start: g.week.start,
			end: g.week.end,
			count: g.races.length,
			races: g.races
		})),
		openWeek,
		requested
	};
};

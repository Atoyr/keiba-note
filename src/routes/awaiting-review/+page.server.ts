import { listAwaitingReview } from '#lib/server/services/races.ts';
import { todayJst } from '#lib/utils/date.ts';
import { ctx } from '#lib/server/util.ts';
import type { PageServerLoad } from './$types';

/**
 * ふりかえり待ちの一覧。ホームは今週・先週だけを出すので、溜まった古い宿題はここから開く。
 *
 * 週ごとに分け、`?week=YYYY-MM-DD`（週の開始日）で1週を選ぶ。無指定は最新の週。
 * 指定した週が無い（不正な値・もう書き終えた週）ときは `selected` が null で、`requested` に値を返す。
 */
export const load: PageServerLoad = async ({ locals, url }) => {
	const { db, user } = ctx(locals);

	const groups = await listAwaitingReview(db, user.id, todayJst());
	const requested = url.searchParams.get('week');

	const selected =
		requested === null
			? (groups[0] ?? null)
			: (groups.find((g) => g.week.start === requested) ?? null);

	return {
		weeks: groups.map((g) => ({ start: g.week.start, end: g.week.end, count: g.races.length })),
		selected,
		requested
	};
};

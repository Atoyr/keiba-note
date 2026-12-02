import { describe, expect, it } from 'vitest';
import type { NoteTag } from '#lib/schemas/note.ts';
import {
	favoriteSchedule,
	groupByWeek,
	pickWatchlist,
	raceProgress,
	watchVerdict,
	type FavoriteRun,
	type WatchSourceRow
} from './dashboard';

const TODAY = '2026-09-26';

describe('watchVerdict', () => {
	it('次走買い → buy、次走消し → drop、どちらも無ければ null', () => {
		expect(watchVerdict(['次走買い', '不利'])).toBe('buy');
		expect(watchVerdict(['次走消し'])).toBe('drop');
		expect(watchVerdict(['不利', '好上がり'])).toBeNull();
	});

	it('両方付いていたら買いを取る', () => {
		expect(watchVerdict(['次走消し', '次走買い'])).toBe('buy');
	});
});

const src = (over: Partial<WatchSourceRow> & { noteTags: NoteTag[] }): WatchSourceRow => ({
	entryId: 'e1',
	raceId: 'r1',
	raceDate: '2026-09-27',
	resultCount: 0,
	course: '阪神',
	raceNumber: 11,
	raceName: '神戸新聞杯',
	grade: 'G2',
	horseId: 'h1',
	horseName: 'ホースA',
	horseNumber: 5,
	noteId: 'n1',
	noteBody: '',
	noteOccurredAt: '2026-08-20',
	...over
});

describe('pickWatchlist', () => {
	// 一度買いと書いた馬でも、あとで消しに変えたなら消しが正。
	it('出走ごとに一番新しい結論だけを採る', () => {
		const list = pickWatchlist([
			src({ noteId: 'new', noteTags: ['次走消し'], noteOccurredAt: '2026-09-01' }),
			src({ noteId: 'old', noteTags: ['次走買い'], noteOccurredAt: '2026-06-01' })
		]);

		expect(list).toHaveLength(1);
		expect(list[0]).toMatchObject({ noteId: 'new', verdict: 'drop' });
	});

	it('結論以外の札は理由として添える', () => {
		const [runner] = pickWatchlist([src({ noteTags: ['次走買い', '不利', '馬場向かず'] })]);

		expect(runner.verdict).toBe('buy');
		expect(runner.reasons).toEqual(['不利', '馬場向かず']);
	});

	it('結論の札が無い行は拾わない', () => {
		expect(pickWatchlist([src({ noteTags: ['好上がり'] })])).toEqual([]);
	});

	it('出走の早い順（日付 → R → 馬番）に並べる', () => {
		const list = pickWatchlist([
			src({ entryId: 'sun', raceDate: '2026-09-27', noteTags: ['次走買い'] }),
			src({ entryId: 'sat-11-8', raceDate: '2026-09-26', horseNumber: 8, noteTags: ['次走買い'] }),
			src({ entryId: 'sat-11-2', raceDate: '2026-09-26', horseNumber: 2, noteTags: ['次走消し'] }),
			src({ entryId: 'sat-10', raceDate: '2026-09-26', raceNumber: 10, noteTags: ['次走買い'] })
		]);

		expect(list.map((r) => r.entryId)).toEqual(['sat-10', 'sat-11-2', 'sat-11-8', 'sun']);
	});
});

const race = (over: Partial<Parameters<typeof raceProgress>[0]> = {}) => ({
	date: '2026-09-27',
	resultCount: 0,
	outlookCount: 0,
	markCount: 0,
	reviewCount: 0,
	...over
});

/** 結果が出たレース（着順が入っている）。 */
const settled = (over: Partial<Parameters<typeof raceProgress>[0]> = {}) =>
	race({ resultCount: 16, ...over });

describe('raceProgress', () => {
	it('開催前は見立てと印の済み具合を出す', () => {
		expect(raceProgress(race({ outlookCount: 1, markCount: 3 }), TODAY)).toEqual([
			{ label: '見立て済', tone: 'done' },
			{ label: '印 3頭', tone: 'done' }
		]);
	});

	it('開催前で何も書いていなければ「未着手」', () => {
		expect(raceProgress(race(), TODAY)).toEqual([{ label: '未着手', tone: 'none' }]);
	});

	// 当日でも着順が入るまでは予想の途中。リンク先（予想画面）と札を食い違わせない。
	it('当日でも結果が出るまでは見立てと印の済み具合を出す', () => {
		expect(raceProgress(race({ date: TODAY, markCount: 2 }), TODAY)).toEqual([
			{ label: '印 2頭', tone: 'done' }
		]);
	});

	it('当日に結果が出たら「ふりかえり待ち」', () => {
		expect(raceProgress(settled({ date: TODAY, markCount: 2 }), TODAY)).toEqual([
			{ label: 'ふりかえり待ち', tone: 'todo' }
		]);
	});

	it('ふりかえりがあれば「ふりかえり済」', () => {
		expect(
			raceProgress(settled({ date: '2026-09-20', markCount: 2, reviewCount: 1 }), TODAY)
		).toEqual([{ label: 'ふりかえり済', tone: 'done' }]);
	});

	// 結果の投入より先にふりかえりを書くことはある。書いたものは済として出す。
	it('結果の投入前でも、ふりかえりを書いていれば「ふりかえり済」', () => {
		expect(raceProgress(race({ date: '2026-09-20', reviewCount: 1 }), TODAY)).toEqual([
			{ label: 'ふりかえり済', tone: 'done' }
		]);
	});

	// 予想していないレースにまで宿題の札を付けると、全部が宿題に見える。
	it('結果が出たあと予想もふりかえりも無ければ何も添えない', () => {
		expect(raceProgress(settled({ date: '2026-09-20' }), TODAY)).toEqual([]);
	});

	// 走り終えたのに「未着手」は読めない。結果が入っていなくても開催後なら何も添えない。
	it('結果の投入前の開催後のレースで何も書いていなければ何も添えない', () => {
		expect(raceProgress(race({ date: '2026-09-20' }), TODAY)).toEqual([]);
	});
});

describe('groupByWeek', () => {
	// 9/26(土) 9/27(日) 9/28(月) が連休の開催
	const holiday = ['2026-09-26', '2026-09-27', '2026-09-28'];
	const r = (id: string, date: string, raceNumber = 11) => ({ id, date, raceNumber });

	it('新しい週が先、週の中は日付の降順 → R の昇順', () => {
		const groups = groupByWeek(
			[
				r('a', '2026-09-12'),
				r('b', '2026-09-27', 11),
				r('c', '2026-09-27', 9),
				r('d', '2026-09-26', 11)
			],
			holiday
		);
		expect(groups.map((g) => g.week.start)).toEqual(['2026-09-21', '2026-09-07']);
		expect(groups[0].races.map((x) => x.id)).toEqual(['c', 'b', 'd']);
	});

	it('連休の月曜は前の週に入る。重複も欠落もない', () => {
		const input = [r('sat', '2026-09-26'), r('mon', '2026-09-28'), r('next', '2026-10-03')];
		const groups = groupByWeek(input, [...holiday, '2026-10-03']);
		expect(groups.map((g) => g.races.map((x) => x.id))).toEqual([['next'], ['mon', 'sat']]);
		expect(groups.flatMap((g) => g.races)).toHaveLength(input.length);
	});

	it('空なら空', () => {
		expect(groupByWeek([], holiday)).toEqual([]);
	});
});

describe('favoriteSchedule', () => {
	const run = (over: Partial<FavoriteRun> & Pick<FavoriteRun, 'entryId'>): FavoriteRun => ({
		horseId: 'h1',
		horseName: 'イチバンボシ',
		raceId: `r-${over.entryId}`,
		raceDate: '2026-10-04',
		resultCount: 0,
		course: '東京',
		raceNumber: 11,
		raceName: null,
		grade: null,
		horseNumber: null,
		...over
	});

	it('当日のレースは結果が入るまで予定に残し、入ったら外す', () => {
		const runs = [
			run({ entryId: 'today-done', raceDate: TODAY, resultCount: 16 }),
			run({ entryId: 'today', raceDate: TODAY, raceNumber: 12 })
		];
		expect(favoriteSchedule([], runs, TODAY).runs.map((r) => r.entryId)).toEqual(['today']);
	});

	it('日付 → R → 馬名の順に並べる', () => {
		const runs = [
			run({ entryId: 'late', raceDate: '2026-10-11' }),
			run({ entryId: 'r11-b', horseId: 'h2', horseName: 'ニバンテ' }),
			run({ entryId: 'r10', raceNumber: 10 }),
			run({ entryId: 'r11-a' })
		];
		expect(favoriteSchedule([], runs, TODAY).runs.map((r) => r.entryId)).toEqual([
			'r10',
			'r11-a',
			'r11-b',
			'late'
		]);
	});

	it('出走予定の無い推しを分けて返す（走り終えた当日の馬も予定なしに入る）', () => {
		const horses = [
			{ horseId: 'h1', horseName: 'イチバンボシ' },
			{ horseId: 'h2', horseName: 'ニバンテ' },
			{ horseId: 'h3', horseName: 'サンバンメ' }
		];
		const runs = [
			run({ entryId: 'e1' }),
			run({ entryId: 'e3', horseId: 'h3', raceDate: TODAY, resultCount: 1 })
		];
		expect(favoriteSchedule(horses, runs, TODAY).idle.map((h) => h.horseId)).toEqual(['h2', 'h3']);
	});
});

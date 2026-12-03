import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import { listAwaitingReview } from './races';

/**
 * ふりかえり待ち（予想したのに、結果が出たあとに何も書いていないレース）を週ごとに読むところ。
 * 2026-09-26(土) 27(日) 28(月) は連休の開催として重賞を置く。
 */
let state: ReturnType<typeof createTestDb>;
beforeEach(() => {
	state = createTestDb();
	state.sqlite.exec(`
		INSERT INTO user (id, google_sub, email, display_name) VALUES ('a','ga','a@example.invalid','A'), ('b','gb','b@example.invalid','B');
		INSERT INTO horse (id,name) VALUES ('h1','イチバンボシ');
	`);
});
afterEach(() => state.sqlite.close());

const TODAY = '2026-10-05';

/** 結果の入ったレース1本。 */
function addRace(
	id: string,
	date: string,
	over: { grade?: string | null; surface?: string; settled?: boolean } = {}
) {
	const grade = over.grade === undefined ? 'G2' : over.grade;
	state.sqlite
		.prepare(
			`INSERT INTO race (id,date,course,race_number,name,grade,surface) VALUES (?,?,?,?,?,?,?)`
		)
		.run(id, date, '中山', 11, `名前-${id}`, grade, over.surface ?? '芝');
	state.sqlite
		.prepare(
			`INSERT INTO race_entry (id,race_id,horse_id,horse_number,finish_position) VALUES (?,?,?,?,?)`
		)
		.run(`e-${id}`, id, 'h1', 1, over.settled === false ? null : 1);
}

function addNote(
	id: string,
	author: string,
	kind: string,
	raceId: string,
	mark: string | null = null
) {
	state.sqlite
		.prepare(
			`INSERT INTO note (id,author_id,kind,race_id,horse_id,race_entry_id,body,tags,mark,occurred_at) VALUES (?,?,?,?,?,?,?,?,?,?)`
		)
		.run(
			id,
			author,
			kind,
			raceId,
			kind === 'race' || kind === 'race_preview' ? null : 'h1',
			kind === 'race' || kind === 'race_preview' ? null : `e-${raceId}`,
			'本文',
			'[]',
			mark,
			'2026-09-20'
		);
}

const ids = async (viewer = 'a', today = TODAY) =>
	(await listAwaitingReview(state.db, viewer, today)).flatMap((w) => w.races.map((r) => r.id));

describe('listAwaitingReview', () => {
	it('見立てか印を付けて、ふりかえっていないレースが対象', async () => {
		addRace('r1', '2026-09-20');
		addRace('r2', '2026-09-13');
		addNote('n1', 'a', 'race_preview', 'r1');
		addNote('n2', 'a', 'preview', 'r2', '◎');
		expect(await ids()).toEqual(['r1', 'r2']);
	});

	it('候補の ✓ だけは対象外', async () => {
		addRace('r1', '2026-09-20');
		addNote('n1', 'a', 'preview', 'r1', '✓');
		expect(await ids()).toEqual([]);
	});

	it('結果が未投入のレースは対象外', async () => {
		addRace('r1', '2026-09-20', { settled: false });
		addNote('n1', 'a', 'race_preview', 'r1');
		expect(await ids()).toEqual([]);
	});

	it('ふりかえり済み（race・entry どちらでも）は対象外', async () => {
		addRace('r1', '2026-09-20');
		addRace('r2', '2026-09-13');
		addNote('n1', 'a', 'race_preview', 'r1');
		addNote('n2', 'a', 'race', 'r1');
		addNote('n3', 'a', 'race_preview', 'r2');
		addNote('n4', 'a', 'entry', 'r2');
		expect(await ids()).toEqual([]);
	});

	it('他人の見立て・印は対象外。他人のふりかえりは自分の宿題を消さない', async () => {
		addRace('r1', '2026-09-20');
		addRace('r2', '2026-09-13');
		addNote('n1', 'b', 'race_preview', 'r1');
		addNote('n2', 'b', 'preview', 'r1', '◎');
		addNote('n3', 'a', 'race_preview', 'r2');
		addNote('n4', 'b', 'race', 'r2');
		expect(await ids('a')).toEqual(['r2']);
		expect(await ids('b')).toEqual(['r1']);
	});

	it('未来の日付は対象外。当日は着順が入っていれば対象', async () => {
		addRace('today', TODAY);
		addRace('future', '2026-10-06');
		addNote('n1', 'a', 'race_preview', 'today');
		addNote('n2', 'a', 'race_preview', 'future');
		expect(await ids()).toEqual(['today']);
	});

	it('100件を超えても全部返る', async () => {
		state.sqlite.exec(`
			WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 130)
			INSERT INTO race (id,date,course,race_number,name,grade,surface)
			SELECT printf('m%03d', i), date('2020-01-01', '+' || i || ' days'), '中山', 11, 'レース' || i, NULL, '芝' FROM s;
			INSERT INTO race_entry (id,race_id,horse_id,horse_number,finish_position)
			SELECT 'e-' || id, id, 'h1', 1, 1 FROM race WHERE id LIKE 'm%';
			INSERT INTO note (id,author_id,kind,race_id,body,tags,occurred_at)
			SELECT 'n-' || id, 'a', 'race_preview', id, '本文', '[]', date FROM race WHERE id LIKE 'm%';
		`);
		expect((await ids()).length).toBe(130);
	});

	it('連休の月曜は前の週に入る。新しい週が先', async () => {
		addRace('sat', '2026-09-26');
		addRace('mon', '2026-09-28');
		addRace('old', '2026-09-12');
		for (const id of ['sat', 'mon', 'old']) addNote(`n-${id}`, 'a', 'race_preview', id);
		const weeks = await listAwaitingReview(state.db, 'a', TODAY);
		expect(weeks.map((w) => [w.week.start, w.races.map((r) => r.id)])).toEqual([
			['2026-09-21', ['mon', 'sat']],
			['2026-09-07', ['old']]
		]);
	});

	// 週の判定に使う開催日は今週の重賞と同じ条件（芝の重賞とダートの G1）。ダートの G3 だけの月曜では週を伸ばさない。
	it('連休の月曜がダートの G1 なら前の週に入り、ダートの G3 なら入らない', async () => {
		addRace('sat', '2026-09-26');
		addRace('mon', '2026-09-28', { grade: 'G1', surface: 'ダート' });
		for (const id of ['sat', 'mon']) addNote(`n-${id}`, 'a', 'race_preview', id);
		const starts = async () =>
			(await listAwaitingReview(state.db, 'a', TODAY)).map((w) => w.week.start);
		expect(await starts()).toEqual(['2026-09-21']);

		state.sqlite.exec(`UPDATE race SET grade = 'G3' WHERE id = 'mon'`);
		expect(await starts()).toEqual(['2026-09-28', '2026-09-21']);
	});

	it('1件も無ければ空', async () => {
		expect(await listAwaitingReview(state.db, 'a', TODAY)).toEqual([]);
	});
});

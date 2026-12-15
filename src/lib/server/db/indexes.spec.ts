import { describe, expect, it } from 'vitest';
import { createTestDb } from './test-d1';

/**
 * user を消すときの外部キーの検査（未使用 Muse の掃除。auth/muse.ts）が、race・horse を全表走査しないこと。
 * `created_by` に索引が無いと、user を1行消すたびに両表を舐める。
 */
describe('created_by の索引', () => {
	const plan = (table: string) => {
		const { sqlite } = createTestDb();
		const rows = sqlite
			.prepare(`EXPLAIN QUERY PLAN SELECT 1 FROM ${table} WHERE created_by = ?`)
			.all('x') as { detail: string }[];
		return rows.map((r) => r.detail).join(' / ');
	};

	it('user の一覧の並び（created_at DESC, id DESC）は一時的な並べ替えを使わない', () => {
		const { sqlite } = createTestDb();
		const detail = (
			sqlite
				.prepare(
					`EXPLAIN QUERY PLAN SELECT id FROM user WHERE account_type = 'muse' ORDER BY created_at DESC, id DESC LIMIT 201`
				)
				.all() as { detail: string }[]
		)
			.map((r) => r.detail)
			.join(' / ');
		expect(detail).toContain('user_created_id');
		expect(detail).not.toContain('TEMP B-TREE');
	});

	it.each([
		['race', 'race_created_by'],
		['horse', 'horse_created_by']
	])('%s は created_by を索引で引く', (table, index) => {
		const detail = plan(table);
		expect(detail).toContain(`SEARCH ${table} USING COVERING INDEX ${index}`);
	});
});

import { describe, expect, it } from 'vitest';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import { ensureMockUser } from './mock';
import { createMuseUser, isReservedMuseIdentity, MUSE_DEFAULT_NAME } from './muse';

describe('createMuseUser', () => {
	it('一般権限・種別 muse・名前は「匿名のmuse」で、google_sub と email は予約値', async () => {
		const { db, sqlite } = createTestDb();
		const muse = await createMuseUser(db);
		const row = sqlite
			.prepare(
				`SELECT google_sub, email, display_name, public_name, role, account_type, deleted_at FROM user WHERE id = ?`
			)
			.get(muse.id);
		expect(row).toEqual({
			google_sub: `muse:${muse.id}`,
			email: `muse-${muse.id}@users.invalid`,
			display_name: MUSE_DEFAULT_NAME,
			public_name: MUSE_DEFAULT_NAME,
			role: 'user',
			account_type: 'muse',
			deleted_at: null
		});
		expect(MUSE_DEFAULT_NAME).toBe('匿名のmuse');
		// 行だけを作る。セッション・連携は作らない。
		expect(sqlite.prepare('SELECT COUNT(*) AS n FROM session').get()).toEqual({ n: 0 });
		expect(sqlite.prepare('SELECT COUNT(*) AS n FROM oauth_grant').get()).toEqual({ n: 0 });
	});

	it('呼ぶたびに別の行で、予約値もぶつからない（複数の Muse は独立）', async () => {
		const { db, sqlite } = createTestDb();
		const a = await createMuseUser(db);
		const b = await createMuseUser(db);
		expect(a.id).not.toBe(b.id);
		expect(a.googleSub).not.toBe(b.googleSub);
		expect(a.email).not.toBe(b.email);
		expect(
			sqlite.prepare(`SELECT COUNT(*) AS n FROM user WHERE account_type = 'muse'`).get()
		).toEqual({ n: 2 });
	});

	it('既存の行と、種別を渡さない作成は human', async () => {
		const { sqlite } = createTestDb();
		sqlite.exec(
			`INSERT INTO user (id, google_sub, email, display_name) VALUES ('H', 'gh', 'h@example.invalid', 'H')`
		);
		expect(sqlite.prepare(`SELECT account_type FROM user WHERE id = 'H'`).get()).toEqual({
			account_type: 'human'
		});
	});
});

describe('isReservedMuseIdentity', () => {
	it('muse: で始まる sub と users.invalid の email（大文字小文字を問わない）を予約値とみなす', () => {
		expect(isReservedMuseIdentity({ googleSub: 'muse:X', email: 'a@example.com' })).toBe(true);
		expect(isReservedMuseIdentity({ googleSub: '123', email: 'muse-x@Users.Invalid' })).toBe(true);
		expect(isReservedMuseIdentity({ googleSub: '123', email: 'a@example.com' })).toBe(false);
		expect(
			isReservedMuseIdentity({ googleSub: '123muse:', email: 'users.invalid@example.com' })
		).toBe(false);
	});
});

describe('モック認証', () => {
	it('モックの sub と同じ値の Muse の行があっても、その行では入らない', async () => {
		const { db, sqlite } = createTestDb();
		sqlite.exec(`INSERT INTO user (id, google_sub, email, display_name, account_type)
			VALUES ('M', 'mock|user', 'muse-M@users.invalid', '匿名のmuse', 'muse')`);
		// 人の行が無いので作ろうとして UNIQUE に当たる（開発サーバーだけの経路。Muse の行は返さない）。
		await expect(ensureMockUser(db, 'user')).rejects.toThrow();
	});

	it('人のモックユーザーは種別 human で作られる', async () => {
		const { db, sqlite } = createTestDb();
		const u = await ensureMockUser(db, 'user');
		expect(sqlite.prepare('SELECT account_type FROM user WHERE id = ?').get(u.id)).toEqual({
			account_type: 'human'
		});
	});
});

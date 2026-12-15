import { describe, expect, it } from 'vitest';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import { ensureMockUser } from './mock';
import {
	createMuseUser,
	isReservedMuseIdentity,
	issueMuseToken,
	MUSE_DEFAULT_NAME,
	MUSE_ISSUE_LIMIT,
	MUSE_ISSUE_WINDOW_SEC,
	MUSE_LAST_USED_INTERVAL_SEC,
	MUSE_TOKEN_PREFIX,
	MUSE_UNUSED_TTL_SEC,
	MuseIssueLimitError,
	revokeMuseToken,
	validateMuseToken
} from './muse';
import { hashSessionToken } from './session';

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

const T0 = new Date('2030-01-01T00:00:00Z');
const later = (sec: number) => new Date(T0.getTime() + sec * 1000);
const count = (sqlite: ReturnType<typeof createTestDb>['sqlite'], table: string) =>
	(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

describe('issueMuseToken', () => {
	it('user と token を1組作り、DB にはハッシュだけを入れる', async () => {
		const { db, sqlite } = createTestDb();
		const { token, userId } = await issueMuseToken(db, T0);
		expect(token.startsWith(MUSE_TOKEN_PREFIX)).toBe(true);
		const rows = sqlite.prepare('SELECT * FROM muse_token').all();
		expect(rows).toEqual([
			{
				id: hashSessionToken(token),
				user_id: userId,
				created_at: T0.getTime() / 1000,
				last_used_at: null,
				revoked_at: null
			}
		]);
		// 生トークンはどの表にも入らない。
		for (const t of ['muse_token', 'user']) {
			expect(JSON.stringify(sqlite.prepare(`SELECT * FROM ${t}`).all())).not.toContain(token);
		}
		expect(
			sqlite
				.prepare('SELECT account_type, role, public_name, deleted_at FROM user WHERE id = ?')
				.get(userId)
		).toEqual({
			account_type: 'muse',
			role: 'user',
			public_name: MUSE_DEFAULT_NAME,
			deleted_at: null
		});
	});

	it('発行のたびに別のトークンと別のユーザー', async () => {
		const { db, sqlite } = createTestDb();
		const a = await issueMuseToken(db, T0);
		const b = await issueMuseToken(db, T0);
		expect(a.token).not.toBe(b.token);
		expect(a.userId).not.toBe(b.userId);
		expect(count(sqlite, 'muse_token')).toBe(2);
	});

	it('窓の中の発行が上限に届いたら断り、user も token も作らない。窓が過ぎたら発行できる', async () => {
		const { db, sqlite } = createTestDb();
		for (let i = 0; i < MUSE_ISSUE_LIMIT; i++) await issueMuseToken(db, T0);
		await expect(issueMuseToken(db, later(10))).rejects.toBeInstanceOf(MuseIssueLimitError);
		expect(count(sqlite, 'muse_token')).toBe(MUSE_ISSUE_LIMIT);
		expect(count(sqlite, 'user')).toBe(MUSE_ISSUE_LIMIT);
		await expect(issueMuseToken(db, later(MUSE_ISSUE_WINDOW_SEC + 1))).resolves.toBeTruthy();
	});

	it('24時間より古い未使用の Muse だけ掃除する（使用済み・失効済み・人は残す）', async () => {
		const { db, sqlite } = createTestDb();
		sqlite.exec(
			`INSERT INTO user (id, google_sub, email, display_name) VALUES ('H', 'gh', 'h@example.invalid', 'H')`
		);
		const unused = await issueMuseToken(db, T0);
		const used = await issueMuseToken(db, T0);
		const revoked = await issueMuseToken(db, T0);
		const fresh = await issueMuseToken(db, later(MUSE_UNUSED_TTL_SEC - 10));
		await validateMuseToken(db, used.token, later(5));
		await revokeMuseToken(db, revoked.token, later(5));
		await issueMuseToken(db, later(MUSE_UNUSED_TTL_SEC + 1));
		const ids = (sqlite.prepare('SELECT id FROM user').all() as { id: string }[]).map((r) => r.id);
		expect(ids).not.toContain(unused.userId);
		expect(ids).toEqual(expect.arrayContaining(['H', used.userId, revoked.userId, fresh.userId]));
		// cascade で token も消える。
		expect(
			sqlite.prepare('SELECT COUNT(*) AS n FROM muse_token WHERE user_id = ?').get(unused.userId)
		).toEqual({ n: 0 });
	});
});

describe('掃除とメモ', () => {
	it('メモを持つ未使用の古い Muse は残り、発行は成功する', async () => {
		const { db, sqlite } = createTestDb();
		const withNote = await issueMuseToken(db, T0);
		const without = await issueMuseToken(db, T0);
		sqlite.exec(`INSERT INTO race (id, date, course, race_number, name, surface, distance)
			VALUES ('R', '2099-10-04', '東京', 11, 'テスト賞', '芝', 2000);
			INSERT INTO note (id, author_id, kind, race_id, body, occurred_at, visibility)
			VALUES ('N', '${withNote.userId}', 'race_preview', 'R', 'メモ', '2099-10-04', 'private')`);
		await expect(issueMuseToken(db, later(MUSE_UNUSED_TTL_SEC + 1))).resolves.toBeTruthy();
		const ids = (sqlite.prepare('SELECT id FROM user').all() as { id: string }[]).map((r) => r.id);
		expect(ids).toContain(withNote.userId);
		expect(ids).not.toContain(without.userId);
	});
});

describe('validateMuseToken', () => {
	it('有効なトークンなら Muse の行を返し、初めて使うときに last_used_at を書く', async () => {
		const { db, sqlite } = createTestDb();
		const { token, userId } = await issueMuseToken(db, T0);
		const u = await validateMuseToken(db, token, later(5));
		expect(u).toMatchObject({ id: userId, role: 'user', displayName: MUSE_DEFAULT_NAME });
		expect(u).not.toHaveProperty('lastUsedAt');
		expect(sqlite.prepare('SELECT last_used_at FROM muse_token').get()).toEqual({
			last_used_at: T0.getTime() / 1000 + 5
		});
	});

	it('last_used_at は1時間に1回までしか書き直さない', async () => {
		const { db, sqlite } = createTestDb();
		const { token } = await issueMuseToken(db, T0);
		await validateMuseToken(db, token, later(5));
		await validateMuseToken(db, token, later(100));
		expect(sqlite.prepare('SELECT last_used_at FROM muse_token').get()).toEqual({
			last_used_at: T0.getTime() / 1000 + 5
		});
		await validateMuseToken(db, token, later(5 + MUSE_LAST_USED_INTERVAL_SEC));
		expect(sqlite.prepare('SELECT last_used_at FROM muse_token').get()).toEqual({
			last_used_at: T0.getTime() / 1000 + 5 + MUSE_LAST_USED_INTERVAL_SEC
		});
	});

	it('一度も使わずに発行から24時間たったトークンは null。それまでに使っていれば24時間後も通る', async () => {
		const { db } = createTestDb();
		const unused = await issueMuseToken(db, T0);
		const used = await issueMuseToken(db, T0);
		expect(await validateMuseToken(db, used.token, later(10))).not.toBeNull();
		expect(
			await validateMuseToken(db, unused.token, later(MUSE_UNUSED_TTL_SEC - 1))
		).not.toBeNull();
		const fresh = await issueMuseToken(db, T0);
		expect(await validateMuseToken(db, fresh.token, later(MUSE_UNUSED_TTL_SEC))).toBeNull();
		expect(await validateMuseToken(db, used.token, later(MUSE_UNUSED_TTL_SEC + 10))).not.toBeNull();
	});

	it('prefix が違う・知らない・失効・凍結・人の行は null', async () => {
		const { db, sqlite } = createTestDb();
		const a = await issueMuseToken(db, T0);
		expect(await validateMuseToken(db, 'uma_at_xxxx', T0)).toBeNull();
		expect(await validateMuseToken(db, `${MUSE_TOKEN_PREFIX}unknown`, T0)).toBeNull();
		expect(await validateMuseToken(db, a.token, T0)).not.toBeNull();

		// 凍結
		sqlite.prepare('UPDATE user SET deleted_at = 1 WHERE id = ?').run(a.userId);
		expect(await validateMuseToken(db, a.token, T0)).toBeNull();
		sqlite.prepare('UPDATE user SET deleted_at = NULL WHERE id = ?').run(a.userId);
		expect(await validateMuseToken(db, a.token, T0)).not.toBeNull();
		// 失効
		sqlite.prepare('UPDATE muse_token SET revoked_at = 1').run();
		expect(await validateMuseToken(db, a.token, T0)).toBeNull();
		sqlite.prepare('UPDATE muse_token SET revoked_at = NULL').run();
		// 種別が human・権限が admin の行に token を付けても通さない
		sqlite.prepare(`UPDATE user SET account_type = 'human' WHERE id = ?`).run(a.userId);
		expect(await validateMuseToken(db, a.token, T0)).toBeNull();
		sqlite
			.prepare(`UPDATE user SET account_type = 'muse', role = 'admin' WHERE id = ?`)
			.run(a.userId);
		expect(await validateMuseToken(db, a.token, T0)).toBeNull();
	});
});

describe('revokeMuseToken', () => {
	it('失効の印とユーザーの凍結を一緒に行い、以後は通らない。二度目は false', async () => {
		const { db, sqlite } = createTestDb();
		const a = await issueMuseToken(db, T0);
		expect(await revokeMuseToken(db, a.token, later(10))).toBe(true);
		expect(sqlite.prepare('SELECT revoked_at FROM muse_token').get()).toEqual({
			revoked_at: T0.getTime() / 1000 + 10
		});
		expect(sqlite.prepare('SELECT deleted_at FROM user WHERE id = ?').get(a.userId)).toEqual({
			deleted_at: T0.getTime() / 1000 + 10
		});
		expect(await validateMuseToken(db, a.token, later(20))).toBeNull();
		expect(await revokeMuseToken(db, a.token, later(30))).toBe(false);
		// 二度目で凍結の時刻は動かない。
		expect(sqlite.prepare('SELECT deleted_at FROM user WHERE id = ?').get(a.userId)).toEqual({
			deleted_at: T0.getTime() / 1000 + 10
		});
	});

	it('知らない・形が違うトークンは false で、ほかの Muse には影響しない', async () => {
		const { db, sqlite } = createTestDb();
		const a = await issueMuseToken(db, T0);
		const b = await issueMuseToken(db, T0);
		expect(await revokeMuseToken(db, 'nope', T0)).toBe(false);
		expect(await revokeMuseToken(db, `${MUSE_TOKEN_PREFIX}unknown`, T0)).toBe(false);
		expect(await revokeMuseToken(db, a.token, T0)).toBe(true);
		expect(await validateMuseToken(db, b.token, T0)).not.toBeNull();
		expect(sqlite.prepare('SELECT deleted_at FROM user WHERE id = ?').get(b.userId)).toEqual({
			deleted_at: null
		});
	});
});

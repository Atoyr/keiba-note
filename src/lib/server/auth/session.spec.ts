import { describe, expect, it } from 'vitest';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import type { DatabaseSync } from 'node:sqlite';
import { createMuseUser } from './muse';
import {
	createSession,
	createUser,
	generateSessionToken,
	hashSessionToken,
	resolveGoogleLogin,
	validateSession,
	type CreateUserInput
} from './session';

describe('セッショントークン', () => {
	it('32バイト分の長さがある', () => {
		// base32 は 5bit/文字。32バイト = 256bit → 52文字（パディングなし）。
		expect(generateSessionToken()).toHaveLength(52);
	});

	it('ハッシュは SHA-256 の既知ベクタと一致する', () => {
		// echo -n "abc" | sha256sum
		// ここが変わると既存のセッションと e2e/seed.sql の行がすべて引けなくなる。
		expect(hashSessionToken('abc')).toBe(
			'ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad'
		);
	});
});

describe('resolveGoogleLogin', () => {
	const input = (over: Partial<CreateUserInput> = {}): CreateUserInput => ({
		googleSub: 'g1',
		email: 'one@example.invalid',
		displayName: 'One',
		avatarUrl: null,
		role: 'user',
		...over
	});
	const count = (sqlite: DatabaseSync, table: string) =>
		(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

	it('新規なら行を作り、渡した role で作る', async () => {
		const { db, sqlite } = createTestDb();
		const out = await resolveGoogleLogin(db, input({ role: 'admin' }));
		expect(out.kind).toBe('active');
		expect(sqlite.prepare(`SELECT role FROM user WHERE google_sub = 'g1'`).get()).toEqual({
			role: 'admin'
		});
		// セッションは作らない（callback が作る）。
		expect(count(sqlite, 'session')).toBe(0);
	});

	it('既にいる人は作り直さず active で返す', async () => {
		const { db, sqlite } = createTestDb();
		const first = await resolveGoogleLogin(db, input());
		const second = await resolveGoogleLogin(db, input({ role: 'admin' }));
		expect(second).toMatchObject({
			kind: 'active',
			user: { id: (first as { user: { id: string } }).user.id, role: 'user' }
		});
		expect(count(sqlite, 'user')).toBe(1);
	});

	it('凍結済みなら suspended で、行もセッションも増えない', async () => {
		const { db, sqlite } = createTestDb();
		await resolveGoogleLogin(db, input());
		sqlite.exec(`UPDATE user SET deleted_at = 1 WHERE google_sub = 'g1'`);
		expect(await resolveGoogleLogin(db, input())).toEqual({ kind: 'suspended' });
		expect(count(sqlite, 'user')).toBe(1);
		expect(count(sqlite, 'session')).toBe(0);
	});

	it('作るときに google_sub の UNIQUE に当たったら（同時のコールバック）、引き直して active', async () => {
		const { db, sqlite } = createTestDb();
		// 引いた時点では無く、作る直前にもう片方が作った、という順を作る。
		const racing: typeof createUser = async (d, i) => {
			await createUser(d, i);
			return createUser(d, { ...i, email: 'other@example.invalid' });
		};
		const out = await resolveGoogleLogin(db, input(), racing);
		expect(out.kind).toBe('active');
		expect(count(sqlite, 'user')).toBe(1);
	});

	it('UNIQUE に当たった相手が凍結済みなら suspended', async () => {
		const { db, sqlite } = createTestDb();
		const racing: typeof createUser = async (d, i) => {
			await createUser(d, i);
			sqlite.exec(`UPDATE user SET deleted_at = 1 WHERE google_sub = 'g1'`);
			return createUser(d, { ...i, email: 'other@example.invalid' });
		};
		expect(await resolveGoogleLogin(db, input(), racing)).toEqual({ kind: 'suspended' });
	});

	it('別の Google アカウントが同じ email なら email_conflict で、行は増えない', async () => {
		const { db, sqlite } = createTestDb();
		await resolveGoogleLogin(db, input());
		const out = await resolveGoogleLogin(db, input({ googleSub: 'g2' }));
		expect(out).toEqual({ kind: 'email_conflict' });
		expect(count(sqlite, 'user')).toBe(1);
	});

	it('UNIQUE 以外の例外は投げる', async () => {
		const { db } = createTestDb();
		const broken: typeof createUser = async () => {
			throw new Error('boom');
		};
		await expect(resolveGoogleLogin(db, input(), broken)).rejects.toThrow('boom');
	});
});

describe('Muse の行は Cookie のセッションで入れない', () => {
	const NOW = new Date('2026-12-15T00:00:00Z');
	const human = (sqlite: DatabaseSync) =>
		sqlite.exec(
			`INSERT INTO user (id, google_sub, email, display_name) VALUES ('H', 'gh', 'h@example.invalid', 'H')`
		);
	const count = (sqlite: DatabaseSync, table: string) =>
		(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

	it('人にはこれまでどおり出し、検証すると人として返る', async () => {
		const { db, sqlite } = createTestDb();
		human(sqlite);
		const token = await createSession(db, 'H', NOW);
		const out = await validateSession(db, token, NOW);
		expect(out?.user).toMatchObject({ id: 'H', role: 'user' });
		expect(sqlite.prepare('SELECT expires_at FROM session').get()).toEqual({
			expires_at: Math.floor(NOW.getTime() / 1000) + 30 * 24 * 60 * 60
		});
	});

	it('Muse の ID を渡しても出さず、行も増えない', async () => {
		const { db, sqlite } = createTestDb();
		const muse = await createMuseUser(db);
		await expect(createSession(db, muse.id, NOW)).rejects.toThrow();
		await expect(createSession(db, 'missing', NOW)).rejects.toThrow();
		expect(count(sqlite, 'session')).toBe(0);
	});

	it('DB に直接入れた Muse のセッションは通さず、消す', async () => {
		const { db, sqlite } = createTestDb();
		const muse = await createMuseUser(db);
		const token = generateSessionToken();
		sqlite
			.prepare('INSERT INTO session (id, user_id, expires_at) VALUES (?, ?, ?)')
			.run(hashSessionToken(token), muse.id, 4102444800);
		expect(await validateSession(db, token, NOW)).toBeNull();
		expect(count(sqlite, 'session')).toBe(0);
	});

	it('Google のログインは Muse の予約値と一致しても Muse の行を返さず、作りもしない', async () => {
		const { db, sqlite } = createTestDb();
		const muse = await createMuseUser(db);
		const base = { displayName: 'X', avatarUrl: null, role: 'user' as const };
		// sub・email が Muse の行と同じ
		expect(
			await resolveGoogleLogin(db, { ...base, googleSub: muse.googleSub, email: muse.email })
		).toEqual({ kind: 'email_conflict' });
		// sub だけ予約の形（まだ無い Muse の値）
		expect(
			await resolveGoogleLogin(db, { ...base, googleSub: 'muse:NEW', email: 'x@example.com' })
		).toEqual({ kind: 'email_conflict' });
		// email だけ予約の形
		expect(
			await resolveGoogleLogin(db, { ...base, googleSub: 'g9', email: 'MUSE-a@users.invalid' })
		).toEqual({ kind: 'email_conflict' });
		expect(count(sqlite, 'user')).toBe(1);
		expect(count(sqlite, 'session')).toBe(0);
	});

	it('Muse の行と sub が同じで予約の形でない値（DB に直接入れた行）でも、Muse の行は返さない', async () => {
		const { db, sqlite } = createTestDb();
		sqlite.exec(`INSERT INTO user (id, google_sub, email, display_name, account_type)
			VALUES ('M', 'g1', 'muse-M@users.invalid', '匿名のmuse', 'muse')`);
		const out = await resolveGoogleLogin(db, {
			googleSub: 'g1',
			email: 'one@example.invalid',
			displayName: 'One',
			avatarUrl: null,
			role: 'user'
		});
		expect(out).toEqual({ kind: 'email_conflict' });
		expect(count(sqlite, 'user')).toBe(1);
	});

	it('Google で作る人の行は human', async () => {
		const { db, sqlite } = createTestDb();
		const out = await resolveGoogleLogin(db, {
			googleSub: 'g1',
			email: 'one@example.invalid',
			displayName: 'One',
			avatarUrl: null,
			role: 'user'
		});
		expect(out.kind).toBe('active');
		expect(sqlite.prepare(`SELECT account_type FROM user WHERE google_sub = 'g1'`).get()).toEqual({
			account_type: 'human'
		});
	});
});

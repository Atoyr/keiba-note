import { beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import type { Db } from '#lib/server/db/index.ts';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import { freezeUser, listUsersForAdmin } from './users';

let db: Db;
let sqlite: DatabaseSync;

const NOW = new Date('2026-10-04T10:00:00+09:00');
const SEC = Math.floor(NOW.getTime() / 1000);

beforeEach(() => {
	({ db, sqlite } = createTestDb());
});

describe('listUsersForAdmin', () => {
	beforeEach(() => {
		sqlite.exec(`INSERT INTO user (id, google_sub, email, display_name, created_at) VALUES
			('A', 'ga', 'a@example.invalid', 'A', 100),
			('B', 'gb', 'b@example.invalid', 'B', 300),
			('C', 'gc', 'c@example.invalid', 'C', 200);`);
	});

	it('作成の新しい順に、素性の列だけ返す', async () => {
		const { users, next } = await listUsersForAdmin(db);
		expect(users.map((r) => r.id)).toEqual(['B', 'C', 'A']);
		expect(next).toBeNull();
		expect(Object.keys(users[0]).sort()).toEqual(
			['accountType', 'createdAt', 'deletedAt', 'displayName', 'email', 'id', 'role'].sort()
		);
	});

	it('上限が効き、続きがあれば next に最後の行の位置が入る', async () => {
		const { users, next } = await listUsersForAdmin(db, { limit: 2 });
		expect(users.map((r) => r.id)).toEqual(['B', 'C']);
		expect(next).toEqual({ createdAt: 200, id: 'C' });
		const rest = await listUsersForAdmin(db, { limit: 2, before: next });
		expect(rest.users.map((r) => r.id)).toEqual(['A']);
		expect(rest.next).toBeNull();
	});
});

describe('listUsersForAdmin: Muse が増えても人に届く', () => {
	const NEW = 10_000;
	beforeEach(() => {
		// 人は古い時刻、Muse は新しい時刻。Muse の 250 件は、同じ時刻を多数含む（境目が同時刻の中に来る）。
		sqlite.exec('BEGIN');
		const human = sqlite.prepare(
			`INSERT INTO user (id, google_sub, email, display_name, created_at, account_type) VALUES (?, ?, ?, ?, ?, 'human')`
		);
		for (let i = 0; i < 30; i++) {
			human.run(
				`H${String(i).padStart(3, '0')}`,
				`gh${i}`,
				`h${i}@example.invalid`,
				`人${i}`,
				100 + (i % 5)
			);
		}
		const muse = sqlite.prepare(
			`INSERT INTO user (id, google_sub, email, display_name, created_at, account_type) VALUES (?, ?, ?, ?, ?, 'muse')`
		);
		for (let i = 0; i < 250; i++) {
			muse.run(
				`M${String(i).padStart(3, '0')}`,
				`muse:${i}`,
				`m${i}@users.invalid`,
				'muse',
				NEW + (i % 3)
			);
		}
		sqlite.exec('COMMIT');
	});

	it('人の絞り込みは、Muse が200件を超えても古い人から出し、人だけ返す', async () => {
		const { users } = await listUsersForAdmin(db, { type: 'human' });
		expect(users).toHaveLength(30);
		expect(users.every((u) => u.accountType === 'human')).toBe(true);
		expect(users.some((u) => u.id === 'H000')).toBe(true);
	});

	it('Muse の絞り込みは Muse だけ返す', async () => {
		const { users, next } = await listUsersForAdmin(db, { type: 'muse', limit: 1000 });
		expect(users).toHaveLength(250);
		expect(users.every((u) => u.accountType === 'muse')).toBe(true);
		expect(next).toBeNull();
	});

	it('すべてを次へたどると、重複も抜けも無く全件に届き、古い人に届く', async () => {
		const seen: string[] = [];
		let before: { createdAt: number; id: string } | null = null;
		let pages = 0;
		do {
			// 7 件ずつ。同時刻の行の途中で切れるページが何度も出る。
			const page = await listUsersForAdmin(db, { limit: 7, before });
			seen.push(...page.users.map((u) => u.id));
			before = page.next;
			pages++;
		} while (before && pages < 1000);
		const total = (sqlite.prepare('SELECT COUNT(*) AS n FROM user').get() as { n: number }).n;
		expect(seen).toHaveLength(total);
		expect(new Set(seen).size).toBe(total);
		expect(seen).toContain('H000');
		// 並びは作成の新しい順、同時刻は ID の降順。
		const rows = sqlite.prepare('SELECT id FROM user ORDER BY created_at DESC, id DESC').all() as {
			id: string;
		}[];
		expect(seen).toEqual(rows.map((r) => r.id));
	});

	it('既定の200件を超えても、next をたどって古い人を ID で凍結できる', async () => {
		const first = await listUsersForAdmin(db);
		expect(first.users).toHaveLength(200);
		expect(first.next).not.toBeNull();
		const second = await listUsersForAdmin(db, { before: first.next });
		const target = second.users.find((u) => u.id === 'H000');
		expect(target).toBeDefined();
		await freezeUser(db, 'H000', NOW);
		expect(sqlite.prepare(`SELECT deleted_at FROM user WHERE id = 'H000'`).get()).toEqual({
			deleted_at: SEC
		});
	});
});

describe('freezeUser', () => {
	const count = (table: string, where: string) =>
		(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table} WHERE ${where}`).get() as { n: number }).n;

	beforeEach(() => {
		sqlite.exec(`INSERT INTO user (id, google_sub, email, display_name) VALUES
			('T', 'gt', 't@example.invalid', 'T'), ('O', 'go', 'o@example.invalid', 'O');
			INSERT INTO session (id, user_id, expires_at) VALUES ('s-t', 'T', 9999999999), ('s-o', 'O', 9999999999);
			INSERT INTO oauth_client (id, name, redirect_uris) VALUES ('c', 'client', '[]');
			INSERT INTO oauth_grant (id, user_id, client_id, scopes) VALUES
				('g-t', 'T', 'c', 'notes:read'), ('g-o', 'O', 'c', 'notes:read');
			INSERT INTO oauth_code (id, grant_id, scopes, redirect_uri, code_challenge, expires_at) VALUES
				('code-t', 'g-t', 'notes:read', 'https://x.invalid/cb', 'x', 9999999999);
			INSERT INTO oauth_token (id, grant_id, kind, scopes, expires_at) VALUES
				('tok-t', 'g-t', 'access', 'notes:read', 9999999999), ('tok-o', 'g-o', 'access', 'notes:read', 9999999999);
			INSERT INTO horse (id, name) VALUES ('h', 'ウマ');
			INSERT INTO note (id, author_id, kind, horse_id, body, occurred_at, visibility) VALUES
				('n-t-unl', 'T', 'horse', 'h', 'x', '2026-01-01', 'unlisted'),
				('n-t-priv', 'T', 'horse', 'h', 'x', '2026-01-01', 'private'),
				('n-o-unl', 'O', 'horse', 'h', 'x', '2026-01-01', 'unlisted');`);
	});

	it('対象の凍結印・セッション・連携が消える', async () => {
		await freezeUser(db, 'T', NOW);
		const t = sqlite.prepare('SELECT deleted_at, updated_at FROM user WHERE id = ?').get('T') as {
			deleted_at: number;
			updated_at: number;
		};
		expect(t).toEqual({ deleted_at: SEC, updated_at: SEC });
		expect(count('session', "user_id = 'T'")).toBe(0);
		expect(count('oauth_grant', "user_id = 'T'")).toBe(0);
		// 子のコード・トークンも CASCADE で消える
		expect(count('oauth_code', "grant_id = 'g-t'")).toBe(0);
		expect(count('oauth_token', "grant_id = 'g-t'")).toBe(0);
	});

	it('対象の unlisted のメモだけ private になる', async () => {
		await freezeUser(db, 'T', NOW);
		const vis = (id: string) =>
			(sqlite.prepare('SELECT visibility FROM note WHERE id = ?').get(id) as { visibility: string })
				.visibility;
		expect(vis('n-t-unl')).toBe('private');
		expect(vis('n-t-priv')).toBe('private');
		expect(vis('n-o-unl')).toBe('unlisted');
	});

	it('他のユーザーの行には触れない', async () => {
		await freezeUser(db, 'T', NOW);
		const o = sqlite.prepare('SELECT deleted_at FROM user WHERE id = ?').get('O') as {
			deleted_at: number | null;
		};
		expect(o.deleted_at).toBeNull();
		expect(count('session', "user_id = 'O'")).toBe(1);
		expect(count('oauth_grant', "user_id = 'O'")).toBe(1);
		expect(count('oauth_token', "grant_id = 'g-o'")).toBe(1);
	});

	it('行が無い userId でも成功する', async () => {
		await expect(freezeUser(db, 'nobody', NOW)).resolves.toBeUndefined();
	});
});

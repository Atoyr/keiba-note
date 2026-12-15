import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { issueMuseToken, validateMuseToken } from '#lib/server/auth/muse.ts';
import type { Db } from '#lib/server/db/index.ts';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import { actions } from './+page.server';

/** /muse/join の action を直接呼ぶ。失効の確認（confirm）は厳密な `on` だけを受け付ける。 */

let db: Db;
let sqlite: DatabaseSync;

const env: { secret: string | undefined } = { secret: undefined };
vi.mock('$app/env', () => ({ dev: false }));
vi.mock('#lib/server/platform.ts', () => ({
	appEnv: () => ({ DB: {}, GOOGLE_CLIENT_SECRET: env.secret })
}));
vi.mock('#lib/server/db/index.ts', () => ({ createDb: () => db }));

const revoke = (fields: Record<string, string | File>) => {
	const form = new FormData();
	for (const [k, v] of Object.entries(fields)) form.set(k, v);
	return actions.revoke!({
		request: new Request('https://uma-memo.test/muse/join?/revoke', { method: 'POST', body: form }),
		locals: { monitor: { onQuery: undefined } },
		setHeaders: () => {}
	} as unknown as Parameters<NonNullable<typeof actions.revoke>>[0]) as Promise<
		{ status: number; data: { revokeError?: string } } | { revoked: true }
	>;
};

const monitorLog = vi.fn();
const issue = () =>
	actions.issue!({
		request: new Request('https://uma-memo.test/muse/join?/issue', { method: 'POST' }),
		locals: { monitor: { onQuery: undefined, log: monitorLog } },
		setHeaders: () => {},
		getClientAddress: () => '198.51.100.7'
	} as unknown as Parameters<NonNullable<typeof actions.issue>>[0]) as Promise<
		{ status: number; data: { issueError?: string } } | { issued: true; token: string }
	>;

let token: string;
beforeEach(async () => {
	env.secret = 'test-secret';
	monitorLog.mockClear();
	({ db, sqlite } = createTestDb());
	({ token } = await issueMuseToken(db, { sourceKey: 't' }));
});

describe('失効の confirm', () => {
	it.each([
		['false', 'false'],
		['0', '0'],
		['空', ''],
		['大文字', 'ON'],
		['true', 'true'],
		['ファイル', new File(['on'], 'on.txt')]
	])('%s は 400 で、失効しない', async (_, confirm) => {
		const res = await revoke({ token, confirm });
		expect(res).toMatchObject({ status: 400 });
		expect((res as { data: { revokeError: string } }).data.revokeError).toBe(
			'失効するには、確認のチェックを入れてください。'
		);
		expect(await validateMuseToken(db, token)).not.toBeNull();
	});

	it('未指定も 400 で、失効しない', async () => {
		expect(await revoke({ token })).toMatchObject({ status: 400 });
		expect(await validateMuseToken(db, token)).not.toBeNull();
	});

	it('on なら失効する', async () => {
		expect(await revoke({ token, confirm: 'on' })).toEqual({ revoked: true });
		expect(await validateMuseToken(db, token)).toBeNull();
	});
});

describe('発行元の鍵', () => {
	const count = (table: string) =>
		(sqlite.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get() as { n: number }).n;

	it('鍵があれば発行できる', async () => {
		expect(await issue()).toMatchObject({ issued: true });
		expect(count('muse_issue_source')).toBe(2); // beforeEach の発行と、いまの発行
	});

	it('ビルド済みで鍵（GOOGLE_CLIENT_SECRET）が空なら、503 で発行せず、monitor に error を残す。IP・ハッシュは載せない', async () => {
		env.secret = '';
		const before = [count('user'), count('muse_token'), count('muse_issue_source')];
		const res = await issue();
		expect(res).toMatchObject({
			status: 503,
			data: { issueError: 'いまは発行できません。時間をおいてもう一度試してください。' }
		});
		expect([count('user'), count('muse_token'), count('muse_issue_source')]).toEqual(before);
		expect(monitorLog).toHaveBeenCalledTimes(1);
		const entry = monitorLog.mock.calls[0][0];
		expect(entry).toMatchObject({ level: 'error', event: 'muse.issue.misconfigured' });
		expect(JSON.stringify(entry)).not.toContain('198.51.100.7');
	});
});

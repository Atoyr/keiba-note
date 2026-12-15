import { beforeEach, describe, expect, it, vi } from 'vitest';
import { issueMuseToken } from '#lib/server/auth/muse.ts';
import type { DatabaseSync } from 'node:sqlite';
import type { Db } from '#lib/server/db/index.ts';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import { MUSE_TOOLS } from '#lib/server/mcp/muse-tools.ts';
import { POST } from './+server';

/** Muse の参加トークンで入った /mcp（hooks が locals.museMcp を立てたあと）の文脈と tools。 */

let db: Db;
let sqlite: DatabaseSync;
let museId: string;
const current = { user: { id: '' } };

vi.mock('#lib/server/util.ts', () => ({
	ctx: () => ({ db, user: current.user })
}));

const call = (locals: Record<string, unknown>, method = 'tools/list') =>
	POST({
		request: new Request('https://uma-memo.test/mcp', {
			method: 'POST',
			body: JSON.stringify({ jsonrpc: '2.0', id: 1, method })
		}),
		url: new URL('https://uma-memo.test/mcp'),
		locals
	} as unknown as Parameters<typeof POST>[0]);

beforeEach(async () => {
	({ db, sqlite } = createTestDb());
	museId = (await issueMuseToken(db, { sourceKey: 't' })).userId;
	current.user = { id: museId };
});

describe('/mcp の Muse の経路', () => {
	it('Muse の文脈で、Muse 専用の tool が tools/list に出る', async () => {
		const res = await call({ museMcp: true, oauthScopes: null });
		expect(res.status).toBe(200);
		const names = (
			(await res.json()) as { result: { tools: { name: string }[] } }
		).result.tools.map((t) => t.name);
		for (const t of MUSE_TOOLS) expect(names).toContain(t.name);
	});

	it('人の連携（OAuth）には Muse 専用の tool が出ない', async () => {
		const res = await call({ museMcp: false, oauthScopes: ['races:read', 'profile:read'] });
		const names = (
			(await res.json()) as { result: { tools: { name: string }[] } }
		).result.tools.map((t) => t.name);
		expect(names.length).toBeGreaterThan(0);
		for (const t of MUSE_TOOLS) expect(names).not.toContain(t.name);
	});

	it('どちらでもない（Cookie で来た）要求は 401', async () => {
		await expect(call({ museMcp: false, oauthScopes: null })).rejects.toMatchObject({
			status: 401
		});
	});

	it('Muse の行が凍結されていれば 401', async () => {
		sqlite.prepare('UPDATE user SET deleted_at = 1 WHERE id = ?').run(museId);
		await expect(call({ museMcp: true, oauthScopes: null })).rejects.toMatchObject({
			status: 401
		});
	});
});

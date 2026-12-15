import { beforeEach, describe, expect, it } from 'vitest';
import type { DatabaseSync } from 'node:sqlite';
import { OAUTH_SCOPES, type OAuthScope } from '#lib/schemas/oauth.ts';
import { createMuseUser, MUSE_DEFAULT_NAME } from '#lib/server/auth/muse.ts';
import type { Db } from '#lib/server/db/index.ts';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import { getSharedRaceSummary } from '#lib/server/services/race-shares.ts';
import { MCP_WEEKLY_LIMITS, mcpWeekStart } from '#lib/utils/mcp-quota.ts';
import { createMuseMcpContext, MUSE_SCOPES, type MuseMcpContext } from './context';
import { MUSE_TOOLS } from './muse-tools';
import { handleMcpMessage, type McpReply } from './protocol';
import { TOOLS } from './tools';

/**
 * Muse の専用アカウントの MCP（Issue #340 T4）。HTTP の口はまだ無いので、`handleMcpMessage` に
 * `createMuseMcpContext` が作った文脈を渡して確かめる。
 */

let db: Db;
let sqlite: DatabaseSync;
let museA: string;
let museB: string;

const ORIGIN = 'https://uma.example';
const ALL_MUSE = [...OAUTH_SCOPES, ...MUSE_SCOPES];
const MUSE_NAMES = MUSE_TOOLS.map((t) => t.name);

beforeEach(async () => {
	({ db, sqlite } = createTestDb());
	sqlite.exec(`
		INSERT INTO user (id, google_sub, email, display_name, public_name) VALUES
			('H1', 'gh', 'h@example.invalid', '人の本名', '人の公開名');
		INSERT INTO race (id, date, course, race_number, name, grade, surface, distance) VALUES
			('R', '2099-10-04', '東京', 11, 'テスト賞', 'G1', '芝', 2000),
			('P', '2020-10-04', '京都', 11, '済んだ賞', 'G2', '芝', 2200);
		INSERT INTO horse (id, name) VALUES ('H', 'テストホース'), ('H2', 'ニバンメ');
		INSERT INTO race_entry (id, race_id, horse_id, horse_number, jockey) VALUES
			('E', 'R', 'H', 1, 'テスト騎手'), ('E2', 'R', 'H2', 2, 'テスト騎手'), ('PE', 'P', 'H', 1, 'テスト騎手');
		INSERT INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, mark, occurred_at, visibility) VALUES
			('NH', 'H1', 'race_preview', 'R', NULL, NULL, '人の見立て', NULL, '2099-10-04', 'private');
	`);
	museA = (await createMuseUser(db)).id;
	museB = (await createMuseUser(db)).id;
});

async function museCtx(userId = museA, scopes: readonly string[] = ALL_MUSE) {
	const ctx = await createMuseMcpContext(db, { userId, scopes, publicOrigin: ORIGIN });
	if (!ctx) throw new Error('Muse の文脈を作れない');
	return ctx;
}

const rpc = (method: string, params?: Record<string, unknown>) => ({
	jsonrpc: '2.0',
	id: 1,
	method,
	...(params ? { params } : {})
});

const callAs = (ctx: Parameters<typeof handleMcpMessage>[1], name: string, args = {}) =>
	handleMcpMessage(rpc('tools/call', { name, arguments: args }), ctx);

function body(reply: McpReply) {
	if (reply.kind !== 'json') throw new Error(`json ではない: ${reply.kind}`);
	return reply.body as {
		result?: { content: { text: string }[]; isError?: boolean; tools?: { name: string }[] };
		error?: { code: number; message: string };
	};
}
const data = (reply: McpReply) => {
	const r = body(reply).result!;
	expect(r.isError).toBeUndefined();
	return JSON.parse(r.content[0].text);
};
const toolError = (reply: McpReply) => {
	const r = body(reply).result!;
	expect(r.isError).toBe(true);
	return r.content[0].text;
};
const listNames = async (ctx: Parameters<typeof handleMcpMessage>[1]) =>
	body(await handleMcpMessage(rpc('tools/list'), ctx)).result!.tools!.map((t) => t.name);

const savePreview = (ctx: MuseMcpContext, text: string) =>
	callAs(ctx, 'save_my_race_preview', {
		raceId: 'R',
		raceNote: { body: text },
		entries: [{ entryId: 'E', body: `${text}の馬`, mark: '◎' }]
	});

const usage = (userId: string) =>
	sqlite.prepare('SELECT reads, writes FROM mcp_usage WHERE user_id = ?').get(userId) as
		{ reads: number; writes: number } | undefined;

describe('Muse の文脈を作る', () => {
	it('一般権限で凍結していない Muse の行だけ。人・凍結・存在しない・admin の Muse は作らない', async () => {
		const make = (userId: string) =>
			createMuseMcpContext(db, { userId, scopes: ALL_MUSE, publicOrigin: ORIGIN });
		expect(await make(museA)).not.toBeNull();
		expect(await make('H1')).toBeNull();
		expect(await make('missing')).toBeNull();
		sqlite.prepare('UPDATE user SET deleted_at = 1 WHERE id = ?').run(museB);
		expect(await make(museB)).toBeNull();
		const admin = (await createMuseUser(db)).id;
		sqlite.prepare(`UPDATE user SET role = 'admin' WHERE id = ?`).run(admin);
		expect(await make(admin)).toBeNull();
	});

	it('公開オリジンは https のオリジンだけ（パス・クエリ・認証情報・http は受けない）', async () => {
		for (const publicOrigin of [
			'https://uma.example/',
			'https://uma.example/x',
			'https://a:b@uma.example',
			'http://uma.example',
			'javascript:alert(1)',
			''
		]) {
			expect(
				await createMuseMcpContext(db, { userId: museA, scopes: ALL_MUSE, publicOrigin })
			).toBeNull();
		}
	});

	it('知らない権限は捨て、作った文脈は書き換えられない', async () => {
		const ctx = await museCtx(museA, ['profile:read', 'admin', 'notes:write']);
		expect(ctx.scopes).toEqual(['profile:read', 'notes:write']);
		expect(Object.isFrozen(ctx)).toBe(true);
		expect(() => {
			(ctx as { viewerId: string }).viewerId = museB;
		}).toThrow();
	});
});

describe('人の連携は変わらない', () => {
	it('tools/list は今までの tool だけで、Muse の tool は出ない', async () => {
		const names = await listNames({ db, viewerId: 'H1', scopes: [...OAUTH_SCOPES] });
		expect(names).toEqual(TOOLS.map((t) => t.name));
		for (const n of MUSE_NAMES) expect(names).not.toContain(n);
	});

	it.each(MUSE_NAMES)(
		'人の連携で %s を呼んでも「知らない tool」で、何も動かさない',
		async (name) => {
			const reply = await callAs({ db, viewerId: 'H1', scopes: [...OAUTH_SCOPES] }, name, {
				raceId: 'R',
				publicName: 'x'
			});
			expect(body(reply).error).toMatchObject({
				code: -32602,
				message: `知らない tool です: ${name}`
			});
			expect(usage('H1')).toBeUndefined();
		}
	);

	it('Muse の文脈と同じ形のオブジェクトを外で組んでも、Muse の tool は使えない', async () => {
		const forged = {
			db,
			viewerId: museA,
			scopes: ALL_MUSE as unknown as OAuthScope[],
			publicOrigin: ORIGIN
		};
		expect(await listNames(forged)).not.toContain('get_my_profile');
		expect(body(await callAs(forged, 'share_my_race_summary', { raceId: 'R' })).error?.code).toBe(
			-32602
		);
	});

	it('initialize の案内は今までのまま（共有できないと書いてある）', async () => {
		const human = body(
			await handleMcpMessage(rpc('initialize'), { db, viewerId: 'H1', scopes: ['races:read'] })
		).result as unknown as { instructions: string };
		expect(human.instructions).toContain('共有、ほかのメモの削除はできません');
		const muse = body(await handleMcpMessage(rpc('initialize'), await museCtx()))
			.result as unknown as {
			instructions: string;
		};
		expect(muse.instructions).toContain('share_my_race_summary');
		expect(muse.instructions).toContain('保存し直しても消しても');
		expect(muse.instructions).toContain('公開名は、いつも今の名前');
		expect(muse.instructions).toContain('上限に達していてもできます');
	});
});

describe('Muse の tool の一覧と権限', () => {
	it('全部の権限なら、今までの tool と Muse の tool が並ぶ', async () => {
		expect(await listNames(await museCtx())).toEqual([...TOOLS, ...MUSE_TOOLS].map((t) => t.name));
	});

	it('足りない権限の tool は出ず、呼ぶと動かさずに insufficientScope', async () => {
		const ctx = await museCtx(museA, ['races:read', 'profile:read', 'shares:read']);
		const names = await listNames(ctx);
		expect(names).toEqual([
			'search_races',
			'get_race',
			'get_horse',
			'get_my_profile',
			'list_my_race_shares'
		]);
		expect(await callAs(ctx, 'update_my_public_name', { publicName: 'x' })).toMatchObject({
			kind: 'insufficientScope',
			scope: 'profile:write'
		});
		expect(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' })).toMatchObject({
			kind: 'insufficientScope',
			scope: 'shares:write'
		});
		expect(
			await callAs(ctx, 'save_my_race_preview', { raceId: 'R', raceNote: { body: 'x' } })
		).toMatchObject({
			kind: 'insufficientScope',
			scope: 'notes:write'
		});
		expect(sqlite.prepare('SELECT public_name FROM user WHERE id = ?').get(museA)).toEqual({
			public_name: MUSE_DEFAULT_NAME
		});
		expect(sqlite.prepare('SELECT COUNT(*) AS n FROM race_share').get()).toEqual({ n: 0 });
	});

	it.each([
		['get_my_profile', { userId: 'H1' }],
		['update_my_public_name', { publicName: 'x', viewerId: museB }],
		['share_my_race_summary', { raceId: 'R', authorId: museB }],
		['list_my_race_shares', { origin: 'https://evil.example' }],
		['revoke_my_race_share', { raceId: 'R', userId: museB }]
	])('%s に本人・オリジンを足すと、要求ごと断る', async (name, args) => {
		expect(toolError(await callAs(await museCtx(), name, args))).toMatch(/^入力が不正です/);
		expect(usage(museA)).toBeUndefined();
	});
});

describe('公開名', () => {
	it('初期値は「匿名のmuse」で、種別と一緒に返す（ほかの項目は返さない）', async () => {
		expect(data(await callAs(await museCtx(), 'get_my_profile'))).toEqual({
			publicName: '匿名のmuse',
			accountType: 'muse'
		});
	});

	it('前後の空白を除いて変え、空欄で初期値に戻す。31文字は断る', async () => {
		const ctx = await museCtx();
		expect(
			data(await callAs(ctx, 'update_my_public_name', { publicName: '  うまミューズ　' }))
		).toEqual({
			publicName: 'うまミューズ'
		});
		expect(data(await callAs(ctx, 'get_my_profile')).publicName).toBe('うまミューズ');

		expect(
			toolError(await callAs(ctx, 'update_my_public_name', { publicName: 'あ'.repeat(31) }))
		).toContain('30文字以内');
		expect(data(await callAs(ctx, 'get_my_profile')).publicName).toBe('うまミューズ');

		expect(data(await callAs(ctx, 'update_my_public_name', { publicName: '　 ' }))).toEqual({
			publicName: MUSE_DEFAULT_NAME
		});
		expect(sqlite.prepare('SELECT public_name FROM user WHERE id = ?').get(museA)).toEqual({
			public_name: MUSE_DEFAULT_NAME
		});
	});

	it('変えた名前は、すでに共有している予想まとめにも出る。ほかの Muse の名前は変わらない', async () => {
		const ctx = await museCtx();
		await savePreview(ctx, '見立て');
		const { url } = data(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' }));
		const shareId = url.split('/').at(-1);
		expect((await getSharedRaceSummary(db, shareId))?.authorName).toBe(MUSE_DEFAULT_NAME);

		await callAs(ctx, 'update_my_public_name', { publicName: '新しい名前' });
		expect((await getSharedRaceSummary(db, shareId))?.authorName).toBe('新しい名前');
		expect(data(await callAs(await museCtx(museB), 'get_my_profile')).publicName).toBe(
			MUSE_DEFAULT_NAME
		);
	});
});

describe('予想まとめの共有', () => {
	it('予想が無い・レースが無いときは共有せず、理由だけを返す', async () => {
		const ctx = await museCtx();
		expect(toolError(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' }))).toContain(
			'共有する予想がありません'
		);
		expect(toolError(await callAs(ctx, 'share_my_race_summary', { raceId: 'NOPE' }))).toBe(
			'レースが見つかりません'
		);
		expect(sqlite.prepare('SELECT COUNT(*) AS n FROM race_share').get()).toEqual({ n: 0 });
	});

	it('人の予想があっても、Muse の共有には入らない', async () => {
		const ctx = await museCtx();
		expect(toolError(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' }))).toContain(
			'共有する予想がありません'
		);
	});

	it('共有すると絶対 URL を返す。予想を保存し直しても消しても共有ページは変わらず、共有し直すと同じ URL で新しくなる', async () => {
		const ctx = await museCtx();
		await savePreview(ctx, '最初の見立て');
		const first = data(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' }));
		expect(first.raceId).toBe('R');
		expect(first.url).toMatch(/^https:\/\/uma\.example\/shared\/races\/[0-9A-Z]{26}$/);
		const shareId = first.url.split('/').at(-1);

		await savePreview(ctx, '直した見立て');
		expect((await getSharedRaceSummary(db, shareId))?.content.body).toBe('最初の見立て');
		// 予想を消しても、共有のコピーは残る。
		await callAs(ctx, 'save_my_race_preview', {
			raceId: 'R',
			raceNote: { body: '' },
			entries: [{ entryId: 'E', body: '', mark: null, tags: [] }]
		});
		expect((await getSharedRaceSummary(db, shareId))?.content.body).toBe('最初の見立て');
		await savePreview(ctx, '直した見立て');

		const again = data(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' }));
		expect(again.url).toBe(first.url);
		const shared = await getSharedRaceSummary(db, shareId);
		expect(shared?.content.body).toBe('直した見立て');
		// 共有のコピーにアカウントの情報は入らない。
		expect(JSON.stringify(shared)).not.toContain(museA);
	});

	it('一覧は自分の共有中のものだけで、レースの識別と URL だけを返す', async () => {
		const a = await museCtx();
		const b = await museCtx(museB);
		expect(data(await callAs(a, 'list_my_race_shares'))).toEqual({ shares: [] });
		await savePreview(a, 'Aの見立て');
		await savePreview(b, 'Bの見立て');
		const { url } = data(await callAs(a, 'share_my_race_summary', { raceId: 'R' }));
		await callAs(b, 'share_my_race_summary', { raceId: 'R' });

		const list = data(await callAs(a, 'list_my_race_shares'));
		expect(list).toEqual({
			shares: [{ raceId: 'R', raceName: 'テスト賞', meeting: expect.any(String), url }]
		});
		expect(JSON.stringify(list)).not.toContain('Bの見立て');
		expect(JSON.stringify(list)).not.toContain('Aの見立て');
	});

	it('共有をやめると URL は開けず、一覧からも消える。共有していなければ誤り', async () => {
		const ctx = await museCtx();
		expect(toolError(await callAs(ctx, 'revoke_my_race_share', { raceId: 'R' }))).toBe(
			'このレースの予想まとめは共有していません'
		);
		await savePreview(ctx, '見立て');
		const { url } = data(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' }));
		expect(data(await callAs(ctx, 'revoke_my_race_share', { raceId: 'R' }))).toEqual({
			raceId: 'R',
			revoked: true
		});
		expect(await getSharedRaceSummary(db, url.split('/').at(-1))).toBeNull();
		expect(data(await callAs(ctx, 'list_my_race_shares'))).toEqual({ shares: [] });
		// 予想そのものは残る。
		expect(
			data(await callAs(ctx, 'get_my_race_notes', { raceId: 'R' })).notes.length
		).toBeGreaterThan(0);
	});

	it('ほかの Muse の共有は取り消せない', async () => {
		const a = await museCtx();
		await savePreview(a, 'Aの見立て');
		const { url } = data(await callAs(a, 'share_my_race_summary', { raceId: 'R' }));
		expect(
			toolError(await callAs(await museCtx(museB), 'revoke_my_race_share', { raceId: 'R' }))
		).toBe('このレースの予想まとめは共有していません');
		expect(await getSharedRaceSummary(db, url.split('/').at(-1))).not.toBeNull();
	});
});

describe('共有の取り消しは週の書き込みの上限の外', () => {
	const setWrites = (userId: string, writes: number) =>
		sqlite
			.prepare(
				'INSERT OR REPLACE INTO mcp_usage (user_id, week_start, reads, writes, updated_at) VALUES (?, ?, 0, ?, 0)'
			)
			.run(userId, mcpWeekStart(new Date()), writes);

	it('書き込みが上限でも、共有の取り消しは通り、回数は増えない。共有は上限で止まる', async () => {
		const ctx = await museCtx();
		await savePreview(ctx, '見立て');
		const { url } = data(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' }));
		setWrites(museA, MCP_WEEKLY_LIMITS.write);
		const before = usage(museA);

		expect(toolError(await callAs(ctx, 'share_my_race_summary', { raceId: 'R' }))).toContain(
			`今週の書き込みの上限（${MCP_WEEKLY_LIMITS.write}回）に達しました`
		);
		expect(data(await callAs(ctx, 'revoke_my_race_share', { raceId: 'R' }))).toEqual({
			raceId: 'R',
			revoked: true
		});
		expect(await getSharedRaceSummary(db, url.split('/').at(-1))).toBeNull();
		expect(usage(museA)).toEqual(before);
	});

	it('ほかの Muse の共有や使用量には影響しない', async () => {
		const a = await museCtx();
		const b = await museCtx(museB);
		await savePreview(b, 'Bの見立て');
		const { url } = data(await callAs(b, 'share_my_race_summary', { raceId: 'R' }));
		const bUsage = usage(museB);
		setWrites(museA, MCP_WEEKLY_LIMITS.write);

		// A は自分の共有が無いので誤り。B の共有は残り、B の使用量も変わらない。
		expect(toolError(await callAs(a, 'revoke_my_race_share', { raceId: 'R' }))).toBe(
			'このレースの予想まとめは共有していません'
		);
		expect(await getSharedRaceSummary(db, url.split('/').at(-1))).not.toBeNull();
		expect(usage(museB)).toEqual(bUsage);
	});

	it('ほかの書く tool は上限で止まり、tools/list の readOnlyHint は false のまま', async () => {
		const ctx = await museCtx();
		setWrites(museA, MCP_WEEKLY_LIMITS.write);
		expect(toolError(await savePreview(ctx, 'x'))).toContain('書き込みの上限');
		const list = body(await handleMcpMessage(rpc('tools/list'), ctx)).result!.tools as unknown as {
			name: string;
			annotations: { readOnlyHint: boolean };
		}[];
		expect(list.find((t) => t.name === 'revoke_my_race_share')?.annotations.readOnlyHint).toBe(
			false
		);
	});
});

describe('予想・展開・ふりかえり（今までの tool を Muse 本人として）', () => {
	it('自分の予想・展開・ふりかえりを書いて読め、人とほかの Muse のメモは見えない', async () => {
		const a = await museCtx();
		await savePreview(a, 'Aの見立て');
		expect(
			data(
				await callAs(a, 'save_my_race_flow', {
					raceId: 'R',
					pace: 'ミドル',
					start: { spots: [{ entryId: 'E', x: 0, y: 0 }] }
				})
			)
		).toMatchObject({ flow: 'saved' });
		expect(
			data(
				await callAs(a, 'save_my_race_review', { raceId: 'P', raceNote: { body: 'Aのふりかえり' } })
			)
		).toMatchObject({ raceNote: 'saved' });

		const notes = data(await callAs(a, 'get_my_race_notes', { raceId: 'R' }));
		const text = JSON.stringify(notes);
		expect(text).toContain('Aの見立て');
		expect(text).toContain('ミドル');
		expect(text).not.toContain('人の見立て');
		expect(JSON.stringify(data(await callAs(a, 'get_my_race_notes', { raceId: 'P' })))).toContain(
			'Aのふりかえり'
		);

		const b = await museCtx(museB);
		const other = JSON.stringify(data(await callAs(b, 'get_my_race_notes', { raceId: 'R' })));
		expect(other).not.toContain('Aの見立て');
		expect(other).not.toContain('人の見立て');
		// 人の見立ては残っている。
		expect(sqlite.prepare(`SELECT body FROM note WHERE id = 'NH'`).get()).toEqual({
			body: '人の見立て'
		});
	});

	it('書き込みと読み取りは Muse ごとの週の枠で数える', async () => {
		const a = await museCtx();
		await callAs(a, 'get_my_profile');
		await callAs(a, 'update_my_public_name', { publicName: 'x' });
		await callAs(a, 'list_my_race_shares');
		expect(usage(museA)).toEqual({ reads: 2, writes: 1 });
		expect(usage(museB)).toBeUndefined();
	});
});

describe('凍結', () => {
	it('文脈を作ったあとで凍結されたら、どの要求も動かさない', async () => {
		const ctx = await museCtx();
		sqlite.prepare('UPDATE user SET deleted_at = 1 WHERE id = ?').run(museA);
		for (const reply of [
			await handleMcpMessage(rpc('tools/list'), ctx),
			await callAs(ctx, 'get_my_profile'),
			await callAs(ctx, 'update_my_public_name', { publicName: 'x' })
		]) {
			expect(body(reply).error).toEqual({ code: -32001, message: 'このアカウントでは使えません' });
		}
		expect(usage(museA)).toBeUndefined();
		expect(sqlite.prepare('SELECT public_name FROM user WHERE id = ?').get(museA)).toEqual({
			public_name: MUSE_DEFAULT_NAME
		});
	});
});

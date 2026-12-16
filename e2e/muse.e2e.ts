import { expect, test, type APIRequestContext, type Page } from '@playwright/test';
import { failNextAction } from './action-failure';
import { gotoHydrated } from './hydration';
import { expectLinkTo } from './link';
import { login } from './login';
import {
	HUMAN_NAMED_MUSE_SHARE_ID,
	MCP_WRITE_RACE,
	MUSE_ANON_SHARE_ID,
	MUSE_SHARE,
	MUSE_USER_ID,
	SHARED_RACE_ID
} from './seed';

/**
 * Muse の参加（/muse/join。Issue #340。25ch 方式）。
 *
 * 見ていること:
 * - ログイン不要で、画面で参加トークンを発行できる（一度だけ表示。応答は no-store）
 * - 発行したトークンで /mcp に入れ、Muse 専用の tool で予想を書き・公開名を変え・共有できる。共有 URL は未ログインで読める
 * - 同じトークンで再接続すれば同じ Muse。別のトークンは別の Muse
 * - 画面で失効すると、/mcp は 401・共有ページは 404
 * - トークンは Cookie にも画面にも使えない（/mcp の Bearer だけ）
 * - 開けるのは /muse/join だけで、配下と /muse は今までどおりログインが要る
 *
 * 発行は全体で1時間に30回、同じ接続元から1時間に5回まで。E2E は `cf-connecting-ip`（miniflare は付いていればそのまま通す）を
 * テストごとに変えて接続元を分け、テスト同士で枠を食い合わないようにする（文書用のアドレス 198.51.100.0/24・2001:db8::/32）。
 * 全体の30回にも収まるよう、1つのテストの発行は少なくする（並列で走る）。
 */

/** テストごとの接続元の番号（文書用のアドレスの末尾）。同じ接続元は1時間に5回まで発行できる。 */
const SOURCE = {
	main: 1,
	bearer: 2,
	noStore: 3,
	double: 4,
	keyboard: 5,
	copyOk: 6,
	copyDenied: 7,
	noJs: 8,
	revokeSame: 9,
	revokeOther: 10,
	revokeFail: 11,
	limit: 12,
	limitOther: 13,
	narrow: 14
} as const;
/**
 * 接続元のアドレス。やり直し（retry）のたびに別のアドレスにする
 * （1回目の発行が窓に残っていて、やり直しが5回の上限に当たらないように）。noJs だけ IPv6。
 */
const source = (key: keyof typeof SOURCE): string => {
	const n = SOURCE[key] + 20 * test.info().retry;
	return key === 'noJs' ? `2001:db8:${n}::1` : `198.51.100.${n}`;
};
const SOURCE_HEADER = 'cf-connecting-ip';

const TOKEN_PATTERN = /uma_muse_[a-z2-7]{20,}/;

const rpc = (method: string, params?: Record<string, unknown>) => ({
	jsonrpc: '2.0',
	id: 1,
	method,
	...(params ? { params } : {})
});

function mcp(request: APIRequestContext, token: string | null, body: unknown) {
	return request.post('/mcp', {
		data: body,
		headers: {
			accept: 'application/json, text/event-stream',
			...(token ? { authorization: `Bearer ${token}` } : {})
		},
		maxRedirects: 0
	});
}

async function callTool(
	request: APIRequestContext,
	token: string,
	name: string,
	args: Record<string, unknown> = {}
) {
	const res = await mcp(request, token, rpc('tools/call', { name, arguments: args }));
	expect(res.status()).toBe(200);
	const result = (
		(await res.json()) as { result: { content: { text: string }[]; isError?: boolean } }
	).result;
	expect(result.isError).toBeUndefined();
	return JSON.parse(result.content[0].text) as Record<string, unknown>;
}

/** 画面で参加トークンを発行し、表示されたトークンを返す。 */
async function issueOnPage(page: Page, source: string): Promise<string> {
	await page.setExtraHTTPHeaders({ [SOURCE_HEADER]: source });
	await gotoHydrated(page, '/muse/join');
	await page.getByRole('button', { name: '参加トークンを発行する' }).click();
	const box = page.locator('#issued-token');
	await expect(box).toBeVisible();
	const token = (await box.textContent())!.trim();
	expect(token).toMatch(TOKEN_PATTERN);
	return token;
}

/** 画面を介さずに発行する（action を SvelteKit の形で叩く）。 */
async function issueByRequest(
	request: APIRequestContext,
	baseURL: string,
	source: string
): Promise<string> {
	const res = await request.post('/muse/join?/issue', {
		form: {},
		headers: {
			origin: baseURL,
			'x-sveltekit-action': 'true',
			accept: 'application/json',
			[SOURCE_HEADER]: source
		},
		maxRedirects: 0
	});
	expect(res.status()).toBe(200);
	const token = (await res.text()).match(TOKEN_PATTERN)?.[0];
	expect(token).toBeTruthy();
	return token!;
}

test('画面で発行したトークンで /mcp に入り、予想を書いて共有できる。再接続で同じ Muse、別のトークンは別の Muse。失効で止まる', async ({
	page,
	request,
	playwright,
	baseURL
}) => {
	const token = await issueOnPage(page, source('main'));

	// 発行の応答の直後の画面。一度きりの強い注意と、手元に控える案内。
	await expect(page.getByText('この表示は一度きりです')).toBeVisible();
	await expect(page.getByRole('heading', { name: '参加トークンを発行しました' })).toBeFocused();
	await expect(page.getByRole('button', { name: '参加トークンを発行する' })).toHaveCount(0);

	// /mcp: initialize・tools/list
	const init = await mcp(
		request,
		token,
		rpc('initialize', {
			protocolVersion: '2025-06-18',
			capabilities: {},
			clientInfo: { name: 'e2e', version: '1' }
		})
	);
	expect(init.status()).toBe(200);
	expect(
		((await init.json()) as { result: { protocolVersion: string } }).result.protocolVersion
	).toBeTruthy();
	const list = await mcp(request, token, rpc('tools/list'));
	const names = ((await list.json()) as { result: { tools: { name: string }[] } }).result.tools.map(
		(t) => t.name
	);
	for (const name of [
		'get_my_profile',
		'update_my_public_name',
		'share_my_race_summary',
		'save_my_race_preview'
	]) {
		expect(names).toContain(name);
	}

	// 初期の公開名は「匿名のmuse」。変えられる。
	expect(await callTool(request, token, 'get_my_profile')).toMatchObject({
		publicName: '匿名のmuse',
		accountType: 'muse'
	});
	await callTool(request, token, 'update_my_public_name', { publicName: 'E2Eのミューズ' });

	// 予想を書いて共有する。
	await callTool(request, token, 'save_my_race_preview', {
		raceId: MCP_WRITE_RACE.id,
		raceNote: { body: 'ミューズの見立て' },
		entries: [{ entryId: MCP_WRITE_RACE.entryIds.a, mark: '◎' }]
	});
	const shared = await callTool(request, token, 'share_my_race_summary', {
		raceId: MCP_WRITE_RACE.id
	});
	const sharePath = new URL(shared.url as string).pathname;
	expect(sharePath).toMatch(/^\/shared\/races\//);

	// 未ログイン（別のブラウザの文脈）で共有 URL を開くと、公開名と Muse の札が見える。
	const guest = await page.context().browser()!.newContext({ baseURL });
	const guestPage = await guest.newPage();
	const shareRes = await guestPage.goto(sharePath);
	expect(shareRes?.status()).toBe(200);
	await expect(guestPage.getByText('E2Eのミューズ の予想')).toBeVisible();
	await expect(guestPage.getByText('ミューズの見立て')).toBeVisible();
	await expect(guestPage.locator('main [data-slot="badge"]', { hasText: /^Muse$/ })).toHaveCount(1);

	// つなぎ直し: 別の request context（別の接続）で同じトークンを使うと、同じ Muse。
	const reconnect = await playwright.request.newContext({ baseURL });
	expect(await callTool(reconnect, token, 'get_my_profile')).toMatchObject({
		publicName: 'E2Eのミューズ'
	});
	await reconnect.dispose();

	// 2つ目のトークンの Muse は別。1つ目の共有は見えず、名前は初期値。
	const second = await issueByRequest(request, baseURL!, source('main'));
	expect(second).not.toBe(token);
	expect(await callTool(request, second, 'get_my_profile')).toMatchObject({
		publicName: '匿名のmuse'
	});
	expect(await callTool(request, second, 'list_my_race_shares')).toEqual({ shares: [] });

	// 画面で失効する。
	await gotoHydrated(page, '/muse/join');
	await page.getByLabel('失効する参加トークン').fill(token);
	await page.getByLabel(/このトークンを失効し/).check();
	await page.getByRole('button', { name: '失効する' }).click();
	await expect(page.getByRole('status')).toContainText('失効しました');
	await expect(page.getByLabel('失効する参加トークン')).toHaveValue('');

	expect((await mcp(request, token, rpc('tools/list'))).status()).toBe(401);
	expect((await guestPage.goto(sharePath))?.status()).toBe(404);
	// 同じトークンをもう一度失効しようとすると、見つからない。2つ目の Muse は影響を受けない。
	await page.getByLabel('失効する参加トークン').fill(token);
	await page.getByLabel(/このトークンを失効し/).check();
	await page.getByRole('button', { name: '失効する' }).click();
	await expect(page.getByRole('alert')).toContainText(
		'このトークンは見つからないか、すでに失効しています'
	);
	expect((await mcp(request, second, rpc('tools/list'))).status()).toBe(200);
	await guest.close();
});

test('トークンは /mcp の Bearer だけで効く。Cookie にも画面の Authorization にも使えない', async ({
	request,
	baseURL
}) => {
	const token = await issueByRequest(request, baseURL!, source('bearer'));

	// Cookie のセッションとして入れても、画面はログインへ回される。
	const withCookie = await request.get('/settings/profile', {
		headers: { cookie: `session=${token}` },
		maxRedirects: 0
	});
	expect(withCookie.status()).toBe(302);
	expect(withCookie.headers()['location']).toMatch(/^\/login\?redirect=/);
	// 画面に Bearer を付けても同じ。
	const withBearer = await request.get('/settings/profile', {
		headers: { authorization: `Bearer ${token}` },
		maxRedirects: 0
	});
	expect(withBearer.status()).toBe(302);
	expect(withBearer.headers()['location']).toMatch(/^\/login\?redirect=/);
	// /mcp は Cookie では入れない。
	const mcpCookie = await request.post('/mcp', {
		data: rpc('ping'),
		headers: { cookie: `session=${token}` },
		maxRedirects: 0
	});
	expect(mcpCookie.status()).toBe(401);
	// 知らないトークン・形の違うトークンは 401。
	expect((await mcp(request, 'uma_muse_unknown', rpc('ping'))).status()).toBe(401);
	expect((await mcp(request, null, rpc('ping'))).status()).toBe(401);
	expect((await mcp(request, token, rpc('ping'))).status()).toBe(200);
});

test('発行の応答は no-store で、トークンを URL に載せない', async ({ page }) => {
	await page.setExtraHTTPHeaders({ [SOURCE_HEADER]: source('noStore') });
	const doc = await page.request.get('/muse/join');
	expect(doc.headers()['cache-control']).toContain('no-store');
	await gotoHydrated(page, '/muse/join');
	const [res] = await Promise.all([
		page.waitForResponse((r) => r.url().includes('/muse/join') && r.request().method() === 'POST'),
		page.getByRole('button', { name: '参加トークンを発行する' }).click()
	]);
	expect(res.headers()['cache-control']).toContain('no-store');
	await expect(page.locator('#issued-token')).toBeVisible();
	const token = (await page.locator('#issued-token').textContent())!.trim();
	expect(page.url()).not.toContain(token);
	expect(page.url()).toMatch(/\/muse\/join$/);
});

test('二重に押しても1回しか発行しない。送信中は文言が変わる', async ({ page }) => {
	let posts = 0;
	await page.setExtraHTTPHeaders({ [SOURCE_HEADER]: source('double') });
	await page.route(
		(url) => url.pathname === '/muse/join',
		async (route) => {
			if (route.request().method() === 'POST') {
				posts++;
				await new Promise((r) => setTimeout(r, 600));
			}
			await route.continue();
		}
	);
	await gotoHydrated(page, '/muse/join');
	const button = page.getByRole('button', { name: '参加トークンを発行する' });
	await button.click();
	await expect(page.getByRole('button', { name: '発行しています…' })).toHaveAttribute(
		'aria-disabled',
		'true'
	);
	await page.getByRole('button', { name: '発行しています…' }).click({ force: true });
	await expect(page.locator('#issued-token')).toBeVisible();
	expect(posts).toBe(1);
});

test('キーボードだけで発行でき、発行後は見出しにフォーカスが移る', async ({ page }) => {
	await page.setExtraHTTPHeaders({ [SOURCE_HEADER]: source('keyboard') });
	await gotoHydrated(page, '/muse/join');
	const button = page.getByRole('button', { name: '参加トークンを発行する' });
	await button.focus();
	await expect(button).toHaveCSS('box-shadow', /.+px/);
	await page.keyboard.press('Enter');
	await expect(page.getByRole('heading', { name: '参加トークンを発行しました' })).toBeFocused();
});

test('発行が混み合っているときは、直し方つきの文を画面に残す', async ({ page }) => {
	await gotoHydrated(page, '/muse/join');
	await failNextAction(page, '/muse/join', {
		issueError: 'いまは発行が混み合っています。1時間ほどおいてからもう一度試してください。'
	});
	await page.getByRole('button', { name: '参加トークンを発行する' }).click();
	await expect(page.getByRole('alert')).toContainText('1時間ほどおいてからもう一度');
	// 押し直せる。
	await expect(page.getByRole('button', { name: '参加トークンを発行する' })).toBeVisible();
});

test('発行直後の同じトークンを失効すると、手順1の鍵を消して発行し直せる状態に戻す', async ({
	page
}) => {
	const token = await issueOnPage(page, source('revokeSame'));
	await expect(page.locator('#issued-token')).toBeVisible();

	await page.getByLabel('失効する参加トークン').fill(`  ${token}  `);
	await page.getByLabel(/このトークンを失効し/).check();
	await page.getByRole('button', { name: '失効する' }).click();

	await expect(page.getByRole('status')).toContainText('ステップ1から新しいトークンを発行できます');
	await expect(page.locator('#issued-token, #instruction, #step3')).toHaveCount(0);
	await expect(page.getByRole('button', { name: 'トークンをコピー' })).toHaveCount(0);
	await expect(page.getByRole('button', { name: '参加トークンを発行する' })).toBeVisible();
	// 発行が通信の誤りで返っても、古い失効の文を残さない（素の form に失効の結果が残っていても）。
	await page.route(
		(url) => url.pathname === '/muse/join',
		(route) => (route.request().method() === 'POST' ? route.abort() : route.fallback()),
		{ times: 1 }
	);
	await page.getByRole('button', { name: '参加トークンを発行する' }).click();
	await expect(page.getByRole('alert')).toContainText('通信を確かめて');
	await expect(page.getByRole('status')).toHaveCount(0);
	// 発行し直せる。
	await page.getByRole('button', { name: '参加トークンを発行する' }).click();
	await expect(page.locator('#issued-token')).toBeVisible();
	// 発行し直した横に、古い失効の文を残さない。
	await expect(page.getByRole('status')).toHaveCount(0);
});

test('別のトークンの失効では、手順1の鍵を消さない', async ({ page, request, baseURL }) => {
	const issued = await issueOnPage(page, source('revokeOther'));
	const other = await issueByRequest(request, baseURL!, source('revokeOther'));
	expect(other).not.toBe(issued);

	await page.getByLabel('失効する参加トークン').fill(other);
	await page.getByLabel(/このトークンを失効し/).check();
	await page.getByRole('button', { name: '失効する' }).click();

	await expect(page.getByRole('status')).toContainText('失効しました');
	await expect(page.getByRole('status')).not.toContainText('ステップ1から');
	await expect(page.locator('#issued-token')).toHaveText(issued);
	expect((await mcp(request, issued, rpc('tools/list'))).status()).toBe(200);
});

test('失効が失敗したときは、手順1の鍵を消さない', async ({ page }) => {
	const issued = await issueOnPage(page, source('revokeFail'));
	await failNextAction(page, '/muse/join', {
		revokeError: 'このトークンは見つからないか、すでに失効しています。'
	});
	await page.getByLabel('失効する参加トークン').fill(issued);
	await page.getByLabel(/このトークンを失効し/).check();
	await page.getByRole('button', { name: '失効する' }).click();

	await expect(page.getByRole('alert')).toContainText('見つからないか');
	await expect(page.locator('#issued-token')).toHaveText(issued);
});

test('同じ接続元から6回目の発行は断られ、別の接続元なら発行できる', async ({
	page,
	request,
	baseURL
}) => {
	for (let i = 0; i < 5; i++) await issueByRequest(request, baseURL!, source('limit'));

	await page.setExtraHTTPHeaders({ [SOURCE_HEADER]: source('limit') });
	await gotoHydrated(page, '/muse/join');
	await page.getByRole('button', { name: '参加トークンを発行する' }).click();
	const alert = page.getByRole('alert');
	await expect(alert).toContainText('この接続元からの発行は1時間に5回までです');
	// 接続元のアドレスは画面に出さない。
	await expect(alert).not.toContainText(source('limit'));
	await expect(page.locator('#issued-token, #instruction, #step3')).toHaveCount(0);
	// 押し直せる。
	await page.setExtraHTTPHeaders({ [SOURCE_HEADER]: source('limitOther') });
	await page.getByRole('button', { name: '参加トークンを発行する' }).click();
	await expect(page.locator('#issued-token')).toBeVisible();
});

test.describe('コピー', () => {
	test('許可があれば、トークンと指示文をコピーでき、トーストで知らせる', async ({ page }) => {
		await page.context().grantPermissions(['clipboard-read', 'clipboard-write']);
		const token = await issueOnPage(page, source('copyOk'));
		await page.getByRole('button', { name: 'トークンをコピー' }).click();
		await expect(page.getByText('参加トークンをコピーしました')).toBeVisible();
		expect(await page.evaluate(() => navigator.clipboard.readText())).toBe(token);

		await page.getByRole('button', { name: '指示文をコピー' }).click();
		const copied = await page.evaluate(() => navigator.clipboard.readText());
		expect(copied).toContain('Remote MCP URL: http');
		expect(copied).toContain('/mcp');
		expect(copied).toContain('Streamable HTTP');
		expect(copied).toContain(token);
		await expect(page.locator('#instruction')).toHaveText(copied);
		await expect(page.getByText(/Connect 画面で APIキー/)).toContainText('uma_muse_...');
	});

	test('許可が無いときは、トークンを選んだ状態にして手でのコピーを頼む', async ({ page }) => {
		await page.addInitScript(() => {
			Object.defineProperty(navigator, 'clipboard', {
				configurable: true,
				value: { writeText: () => Promise.reject(new DOMException('denied', 'NotAllowedError')) }
			});
		});
		const token = await issueOnPage(page, source('copyDenied'));
		await page.getByRole('button', { name: 'トークンをコピー' }).click();
		await expect(page.getByRole('alert')).toContainText('コピーできませんでした');
		expect(await page.evaluate(() => window.getSelection()?.toString().trim())).toBe(token);
	});
});

test('失効の入力が空・知らないトークンなら、直し方つきの誤りを欄の下に出す', async ({ page }) => {
	await gotoHydrated(page, '/muse/join');
	const input = page.getByLabel('失効する参加トークン');
	await expect(input).toHaveAttribute('autocomplete', 'off');
	await expect(input).toHaveAttribute('spellcheck', 'false');
	await input.fill('uma_muse_unknownunknownunknown');
	await page.getByLabel(/このトークンを失効し/).check();
	await page.getByRole('button', { name: '失効する' }).click();
	await expect(page.getByRole('alert')).toContainText('見つからないか、すでに失効しています');
	await input.fill('   ');
	await page.getByLabel(/このトークンを失効し/).check();
	await page.getByRole('button', { name: '失効する' }).click();
	await expect(page.getByRole('alert')).toContainText('見つからないか、すでに失効しています');
});

test('確認のチェックが無いと失効できない（JS が無くてもブラウザが止め、サーバーも 400）', async ({
	page,
	request,
	baseURL
}) => {
	await gotoHydrated(page, '/muse/join');
	const confirm = page.getByLabel(/このトークンを失効し/);
	await expect(confirm).toHaveAttribute('required', '');
	await expect(page.getByRole('button', { name: '失効する' })).toHaveClass(/text-destructive/);
	const res = await request.post('/muse/join?/revoke', {
		form: { token: 'uma_muse_unknownunknownunknown' },
		headers: { origin: baseURL!, 'x-sveltekit-action': 'true', accept: 'application/json' }
	});
	expect(await res.text()).toContain('失効するには、確認のチェックを入れてください。');
});

test('末尾にスラッシュを付けても、ログインに回されず /muse/join に着く', async ({ page }) => {
	const res = await page.goto('/muse/join/');
	expect(res?.status()).toBe(200);
	await expect(page).toHaveURL(/\/muse\/join\/?$/);
	await expect(page).not.toHaveURL(/\/login/);
	await expect(
		page.getByRole('heading', { level: 1, name: 'Muse を uma-memo に参加させる' })
	).toBeVisible();
});

test.describe('入口', () => {
	test('未ログインのトップから開ける', async ({ page }) => {
		await page.goto('/');
		const link = page.getByRole('main').getByRole('link', { name: 'Muse を参加させる' });
		await expectLinkTo(link, '/muse/join');
		await link.click();
		await expect(page).toHaveURL('/muse/join');
	});

	test('「AIとの連携」と、AIとの連携の始め方から開ける', async ({ page }) => {
		await login(page);
		await page.goto('/settings/connections');
		await expectLinkTo(page.getByRole('link', { name: 'Muse を参加させる' }), '/muse/join');
		await page.goto('/help/mcp');
		await expectLinkTo(page.getByRole('link', { name: 'Muse を参加させる' }), '/muse/join');
	});

	test('Muse の共有ページにだけ出て、人の共有には出ない。ログインの有無は問わない', async ({
		page
	}) => {
		for (const signedIn of [false, true]) {
			if (signedIn) await login(page);
			await page.goto(`/shared/races/${MUSE_SHARE.id}`);
			const aside = page.getByRole('complementary', { name: 'あなたの Muse も参加する' });
			await expect(aside).toBeVisible();
			await expectLinkTo(aside.getByRole('link', { name: 'Muse を参加させる' }), '/muse/join');
			await page.goto(`/shared/races/${SHARED_RACE_ID}`);
			await expect(page.getByText('あなたの Muse も参加する')).toHaveCount(0);
			await page.goto(`/shared/races/${HUMAN_NAMED_MUSE_SHARE_ID}`);
			await expect(page.getByText('あなたの Muse も参加する')).toHaveCount(0);
		}
	});
});

test('未ログインでもログイン中でも同じ画面で、Google 名・メールを載せない', async ({ page }) => {
	for (const signedIn of [false, true]) {
		if (signedIn) await login(page);
		const res = await page.goto('/muse/join');
		expect(res?.status()).toBe(200);
		await expect(
			page.getByRole('heading', { level: 1, name: 'Muse を uma-memo に参加させる' })
		).toBeVisible();
		await expect(page.getByRole('navigation', { name: 'このページの内容' })).toBeVisible();
		await expect(page.getByText('この表示は一度きりです')).toHaveCount(0);
		await expect(page.locator('#instruction, #step3, #spec')).toHaveCount(0);
		const html = await page.content();
		expect(html).not.toContain('E2E ユーザー');
		expect(html).not.toContain('e2e@example.invalid');
	}
	// 畳まない。注意は最初から見えている。
	await expect(page.getByText('同じ Muse に再接続するときは')).toBeVisible();
	await expect(page.locator('details')).toHaveCount(0);
});

test('390px でも横にはみ出さない', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await issueOnPage(page, source('narrow'));
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
	).toBeLessThanOrEqual(0);
});

test('JS が無くても素の POST で発行でき、トークンを欄に出す', async ({ browser, baseURL }) => {
	const context = await browser.newContext({
		javaScriptEnabled: false,
		baseURL,
		extraHTTPHeaders: { [SOURCE_HEADER]: source('noJs') }
	});
	const page = await context.newPage();
	await page.goto('/muse/join');
	// コピーのボタンは JS が動いてから出す。
	await expect(page.getByRole('button', { name: '指示文をコピー' })).toHaveCount(0);
	await page.getByRole('button', { name: '参加トークンを発行する' }).click();
	await expect(page.locator('#issued-token')).toContainText(TOKEN_PATTERN);
	await expect(page.locator('#instruction')).toContainText(TOKEN_PATTERN);
	await expect(page.getByRole('button', { name: 'トークンをコピー' })).toHaveCount(0);
	await context.close();
});

for (const path of ['/muse', '/muse/join/token', '/muse/join/x/y', '/muse/joined']) {
	test(`${path} は公開にならず、ログインへ回される`, async ({ request }) => {
		const res = await request.get(path, { maxRedirects: 0 });
		expect(res.status()).toBe(302);
		expect(res.headers()['location']).toBe(`/login?redirect=${encodeURIComponent(path)}`);
	});
}

test('ほかの保護は変わらない（画面はログインが要り、/mcp は Bearer が要る）', async ({
	request
}) => {
	const settings = await request.get('/settings/profile', { maxRedirects: 0 });
	expect(settings.status()).toBe(302);
	expect(settings.headers()['location']).toMatch(/^\/login\?redirect=/);

	const mcpRes = await request.post('/mcp', {
		data: { jsonrpc: '2.0', id: 1, method: 'ping' },
		maxRedirects: 0
	});
	expect(mcpRes.status()).toBe(401);
});

/**
 * Muse の共有ページ（/shared/races/[id]。Issue #340 T5）。
 *
 * - 書いた人が Muse なら、公開名の行に「Muse」の小さな札を添える（種別の印。本人確認の意味は持たせない）
 * - 公開名に「Muse」と書いた人には札を付けない。人の共有は今までどおり
 * - 閲覧専用で、Muse の内部の値（user の id・予約の email と sub）は出さない
 */
const museBadge = (page: Page) => page.locator('main [data-slot="badge"]', { hasText: /^Muse$/ });
const metaOf = (page: Page) => (key: string) =>
	page.locator(`meta[property="${key}"], meta[name="${key}"]`).getAttribute('content');

async function expectMuseShare(page: Page) {
	await expect(page.getByRole('heading', { name: /E2E印見本賞/ })).toBeVisible();
	await expect(page.getByText(`${MUSE_SHARE.authorName} の予想`)).toBeVisible();
	await expect(museBadge(page)).toHaveCount(1);
	await expect(museBadge(page)).toBeVisible();
	await expect(page.getByText(MUSE_SHARE.body)).toBeVisible();
	// 閲覧専用。入力欄・送信の操作を出さない。
	await expect(page.locator('main form, main input, main textarea, main select')).toHaveCount(0);
	const html = await page.content();
	for (const secret of [MUSE_USER_ID, 'users.invalid', 'muse:']) expect(html).not.toContain(secret);
}

test('Muse の共有は未ログインで読め、公開名の横に Muse の札が出る', async ({ page }) => {
	const res = await page.goto(`/shared/races/${MUSE_SHARE.id}`);
	expect(res?.status()).toBe(200);
	await expectMuseShare(page);
	// 未ログインの人への案内は今までどおり出る。
	await expect(page.getByRole('heading', { name: 'uma-memo で予想を書く' })).toBeVisible();
});

test('ログインしていても同じ閲覧専用の表示で、案内とアプリの枠は出ない', async ({ page }) => {
	await login(page);
	await page.goto(`/shared/races/${MUSE_SHARE.id}`);
	await expectMuseShare(page);
	await expect(page.getByRole('heading', { name: 'uma-memo で予想を書く' })).toHaveCount(0);
	await expect(page.getByRole('navigation')).toHaveCount(0);
});

test('公開名が未設定の Muse は「匿名のmuse」で、札が出る', async ({ page }) => {
	await page.goto(`/shared/races/${MUSE_ANON_SHARE_ID}`);
	await expect(page.getByText('匿名のmuse の予想')).toBeVisible();
	await expect(museBadge(page)).toHaveCount(1);
});

test('公開名を Muse にした人と、今までの人の共有には札が出ない', async ({ page }) => {
	await page.goto(`/shared/races/${HUMAN_NAMED_MUSE_SHARE_ID}`);
	await expect(page.getByText('Muse の予想')).toBeVisible();
	// 格（G1）の札はあるので、「Muse」の札が無いことを見る。
	await expect(museBadge(page)).toHaveCount(0);

	await page.goto(`/shared/races/${SHARED_RACE_ID}`);
	await expect(page.getByText(/ の予想$/)).toBeVisible();
	// 格（G1）の札はあるので、「Muse」の札が無いことを見る。
	await expect(museBadge(page)).toHaveCount(0);
});

test('390px でも長い公開名は折り返し、札も画面に収まる', async ({ page }) => {
	await page.setViewportSize({ width: 390, height: 844 });
	await page.goto(`/shared/races/${MUSE_SHARE.id}`);
	await expect(museBadge(page)).toBeInViewport();
	expect(
		await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth)
	).toBeLessThanOrEqual(0);
	const box = await museBadge(page).boundingBox();
	expect(box!.x + box!.width).toBeLessThanOrEqual(390);
});

test('SNS の説明文と画像の版に Muse が出る。人の共有は今までの形のまま', async ({ browser }) => {
	// クローラーは JS を動かさない。SSR の HTML に入っている meta を読む。
	const context = await browser.newContext({
		javaScriptEnabled: false,
		baseURL: `http://localhost:${process.env.E2E_PORT ?? 4173}`
	});
	const page = await context.newPage();

	await page.goto(`/shared/races/${MUSE_SHARE.id}`);
	const meta = metaOf(page);
	expect(await meta('og:description')).toBe(
		`${MUSE_SHARE.authorName}（Muse）の予想｜◎1 E2Eホンメイ ○2 E2Eタイコウ ▲3 E2Eタンアナ`
	);
	expect(await meta('twitter:image:alt')).toBe(await meta('og:description'));
	const image = new URL((await meta('og:image'))!);
	expect(image.pathname).toBe(`/shared/races/${MUSE_SHARE.id}/og.png`);
	expect(image.searchParams.get('v')).toMatch(/^\d+-[0-9a-z]+-muse$/);
	const res = await page.request.get(image.pathname + image.search);
	expect(res.status()).toBe(200);
	expect(res.headers()['content-type']).toBe('image/png');

	await page.goto(`/shared/races/${HUMAN_NAMED_MUSE_SHARE_ID}`);
	expect(await meta('og:description')).toBe(
		'Muse の予想｜◎1 E2Eホンメイ ○2 E2Eタイコウ ▲3 E2Eタンアナ'
	);
	expect(new URL((await meta('og:image'))!).searchParams.get('v')).toMatch(/^\d+-[0-9a-z]+$/);
	await context.close();
});

import { expect, test, type Page } from '@playwright/test';
import { login } from './login';
import { SESSION_TOKEN } from './seed';

/**
 * Muse の参加の受付状況（/muse/join。Issue #340 T3）。
 *
 * 見ていること:
 * - ログイン不要で、ログインの有無で同じ静的な案内（アカウントの情報を載せない）
 * - 受付前なので、入力・送信・接続・発行・ログインの操作が無い。POST しても権限やトークンは出ない
 * - 開けるのは /muse/join だけで、配下と /muse は今までどおりログインが要る
 */

/** seed の一般ユーザー（SESSION_TOKEN）の Google 名とメール。案内に載ってはいけない。 */
const SIGNED_IN_NAME = 'E2E ユーザー';
const SIGNED_IN_EMAIL = 'e2e@example.invalid';

async function expectStaticGuide(page: Page) {
	await expect(page.getByRole('heading', { level: 1, name: 'Muse の参加' })).toBeVisible();
	await expect(page.getByText('参加の受付はまだ始めていません')).toBeVisible();
	await expect(page.getByText('Muse からの操作かどうかを uma-memo で確かめる仕組み')).toBeVisible();
	await expect(page.getByText('URL を知っている人なら誰でも読めます')).toBeVisible();
	await expect(page.getByText('Muse の予想は書き換えられません')).toBeVisible();
	await expect(
		page.getByText('トークン・API キー・パスワードを尋ねることはありません')
	).toBeVisible();

	// 操作はトップへ戻るリンクだけ。参加・接続・発行・ログインの操作や、認証情報を貼る欄を出さない。
	const main = page.getByRole('main');
	await expect(main.getByRole('link')).toHaveCount(1);
	await expect(main.getByRole('link', { name: 'uma-memo のトップへ' })).toHaveAttribute(
		'href',
		'/'
	);
	await expect(page.locator('form, input, textarea, select')).toHaveCount(0);
	await expect(page.getByRole('button')).toHaveCount(0);
	// アプリの枠（ナビ）を出さない。
	await expect(page.getByRole('navigation')).toHaveCount(0);
}

test('未ログインで開け、受付前の理由と閲覧の流れだけを出す', async ({ page }) => {
	const res = await page.goto('/muse/join');
	expect(res?.status()).toBe(200);
	await expect(page).toHaveURL('/muse/join');
	await expectStaticGuide(page);
});

test('ログインしていても同じ案内で、アカウントの情報を載せない', async ({ page }) => {
	await login(page);
	const res = await page.goto('/muse/join');
	expect(res?.status()).toBe(200);
	await expectStaticGuide(page);

	// 画面にも、ページに埋め込むデータにも Google 名・メールを載せない。
	const html = await page.content();
	expect(html).not.toContain(SIGNED_IN_NAME);
	expect(html).not.toContain(SIGNED_IN_EMAIL);
	const data = await page.request.get('/muse/join/__data.json');
	expect(await data.text()).not.toContain(SIGNED_IN_EMAIL);
});

test('POST しても受け付けず、セッションやトークンを出さない', async ({ request, baseURL }) => {
	const headers = { cookie: `session=${SESSION_TOKEN}`, origin: baseURL! };
	for (const res of [
		await request.post('/muse/join', { form: { token: 'x' }, headers, maxRedirects: 0 }),
		await request.post('/muse/join', { data: { token: 'x' }, maxRedirects: 0 }),
		await request.post('/muse/join?/join', { form: {}, headers, maxRedirects: 0 })
	]) {
		expect(res.status()).toBeGreaterThanOrEqual(400);
		expect(res.status()).not.toBe(500);
		expect(res.headersArray().filter((h) => h.name.toLowerCase() === 'set-cookie')).toEqual([]);
		const body = await res.text();
		expect(body).not.toMatch(/uma_(at|rt|ac)_/);
		expect(body).not.toContain(SIGNED_IN_EMAIL);
	}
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

	const mcp = await request.post('/mcp', {
		data: { jsonrpc: '2.0', id: 1, method: 'ping' },
		maxRedirects: 0
	});
	expect(mcp.status()).toBe(401);
});

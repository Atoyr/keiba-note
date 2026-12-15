import { expect, test, type Page } from '@playwright/test';
import { expectLinkTo } from './link';
import { login } from './login';
import {
	HUMAN_NAMED_MUSE_SHARE_ID,
	MUSE_ANON_SHARE_ID,
	MUSE_SHARE,
	MUSE_USER_ID,
	SESSION_TOKEN,
	SHARED_RACE_ID
} from './seed';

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
	await expectLinkTo(main.getByRole('link', { name: 'uma-memo のトップへ' }), '/');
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
	await page.keyboard.press('Tab');
	const link = page.getByRole('link', { name: 'uma-memo のトップへ' });
	await expect(link).toBeFocused();
	await expect(link).toHaveCSS('box-shadow', /.+px/);
	await page.keyboard.press('Enter');
	await expect(page).toHaveURL('/');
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

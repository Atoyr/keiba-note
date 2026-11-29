import { expect, test, type Page } from '@playwright/test';
import { gotoHydrated, waitForHydration } from './hydration';
import { login } from './login';
import { expectLinkTo } from './link';
import { AWAITING_RACES } from './seed';

/**
 * ふりかえり待ちの一覧（/awaiting-review）。週は日によって変わるので、週の日付は言わない。
 * 目的のレースが入っている週の行を探し、閉じていれば押して開く。
 */
async function showWeekWith(page: Page, raceName: string) {
	const week = page.locator('details', {
		has: page.getByRole('link', { name: new RegExp(raceName), includeHidden: true })
	});
	await expect(week).toHaveCount(1);
	if ((await week.getAttribute('open')) === null) await week.locator('summary').click();
	await expect(week).toHaveJSProperty('open', true);
	return week;
}

const weeksOf = (page: Page) => page.getByRole('region', { name: '開催週' }).locator('details');

test('ホームの「すべて見る」から一覧を開き、古い週を選ぶと宿題が出る', async ({ page }) => {
	await login(page);
	await gotoHydrated(page, '/');

	await page.getByRole('link', { name: /ふりかえり待ちを\s*すべて見る/ }).click();
	await expect(page).toHaveURL('/awaiting-review');
	await expect(page.getByRole('heading', { level: 1, name: 'ふりかえり待ち' })).toBeVisible();
	await expect(page).toHaveTitle('ふりかえり待ち — uma-memo');

	await showWeekWith(page, AWAITING_RACES.old.name);
	await expectLinkTo(
		page.getByRole('link', { name: new RegExp(AWAITING_RACES.old.name) }),
		`/races/${AWAITING_RACES.old.id}`
	);
});

test('週の行を押すと開き、もう一度押すと閉じる。無指定は最新の週だけが開いている', async ({
	page
}) => {
	await login(page);
	await gotoHydrated(page, '/awaiting-review');

	const weeks = weeksOf(page);
	const count = await weeks.count();
	expect(count).toBeGreaterThan(0);
	await expect(weeks.first()).toHaveJSProperty('open', true);
	for (let i = 1; i < count; i++) await expect(weeks.nth(i)).toHaveJSProperty('open', false);

	// 閉じた行（最新の週ではない）を押して開き、もう一度で閉じる。1つしか週が無ければ最新の週で見る。
	const target = weeks.nth(count > 1 ? 1 : 0);
	const wasOpen = count === 1;
	await target.locator('summary').click();
	await expect(target).toHaveJSProperty('open', !wasOpen);
	await target.locator('summary').click();
	await expect(target).toHaveJSProperty('open', wasOpen);
});

test('?week= で指定した週だけが開く', async ({ page }) => {
	await login(page);
	// ホームの「それより前…」は、いちばん新しい古い週を ?week= で指す。
	await page.goto('/');
	const href = await page
		.getByRole('link', { name: /それより前のふりかえり待ちが/ })
		.getAttribute('href');
	expect(href).toMatch(/\?week=\d{4}-\d{2}-\d{2}$/);

	await page.goto(href!);
	const weeks = weeksOf(page);
	const count = await weeks.count();
	expect(count).toBeGreaterThan(0);
	const open = await weeks.evaluateAll(
		(els) => els.filter((e) => (e as HTMLDetailsElement).open).length
	);
	expect(open).toBe(1);
	// 開いているのは ?week= の週（summary が開始日の「M/D(」で始まる）で、宿題が見える。
	const [, m, d] = href!.match(/week=\d{4}-(\d{2})-(\d{2})$/)!;
	const opened = page.locator('details[open]');
	await expect(opened.locator('summary')).toHaveText(new RegExp(`^${+m}/${+d}\\(`));
	await expect(opened.getByRole('link').first()).toBeVisible();
});

test('候補の ✓ だけ・他人の印だけのレースは、どの週にも出ない', async ({ page }) => {
	await login(page);
	await page.goto('/awaiting-review');

	await expect(page.getByText(AWAITING_RACES.candidate.name, { exact: false })).toHaveCount(0);
	await expect(page.getByText(AWAITING_RACES.other.name, { exact: false })).toHaveCount(0);
});

test('ふりかえりを保存すると、一覧から消える', async ({ page }) => {
	await login(page);
	await gotoHydrated(page, '/awaiting-review');
	await showWeekWith(page, AWAITING_RACES.write.name);

	await page.getByRole('link', { name: new RegExp(AWAITING_RACES.write.name) }).click();
	await expect(page).toHaveURL(`/races/${AWAITING_RACES.write.id}`);
	await waitForHydration(page);

	await page.locator('textarea[name="raceNoteBody"]').fill('見立てどおりだった。');
	await page.getByRole('button', { name: 'まとめて保存' }).click();
	await expect(page.getByText('保存しました')).toBeVisible();

	await page.goto('/awaiting-review');
	await expect(page.getByText(AWAITING_RACES.write.name)).toHaveCount(0);

	// 後片付け。空で保存するとふりかえりは消え、宿題に戻る。
	await gotoHydrated(page, `/races/${AWAITING_RACES.write.id}`);
	await page.locator('textarea[name="raceNoteBody"]').fill('');
	await page.getByRole('button', { name: 'まとめて保存' }).click();
	await expect(page.getByText('保存しました')).toBeVisible();
});

test('不正な週を指定すると文が出て、週の行は全部閉じ、最新の週へ戻れる', async ({ page }) => {
	await login(page);
	await page.goto('/awaiting-review?week=2000-01-03');

	await expect(page.getByText('この週のふりかえり待ちはありません')).toBeVisible();
	const weeks = weeksOf(page);
	const count = await weeks.count();
	expect(count).toBeGreaterThan(0);
	for (let i = 0; i < count; i++) await expect(weeks.nth(i)).toHaveJSProperty('open', false);
	await expectLinkTo(page.getByRole('link', { name: '最新の週を見る' }), '/awaiting-review');
});

test('古い週を手で開いてから「最新の週を見る」を押すと、最新の週だけが開く', async ({ page }) => {
	await login(page);
	await gotoHydrated(page, '/awaiting-review?week=2000-01-03');

	const weeks = weeksOf(page);
	expect(await weeks.count()).toBeGreaterThan(1);
	await weeks.last().locator('summary').click();
	await expect(weeks.last()).toHaveJSProperty('open', true);

	await page.getByRole('link', { name: '最新の週を見る' }).click();
	await expect(page).toHaveURL('/awaiting-review');
	await expect(page.getByText('この週のふりかえり待ちはありません')).toHaveCount(0);
	await expect(weeks.first()).toHaveJSProperty('open', true);
	const open = await weeks.evaluateAll(
		(els) => els.filter((e) => (e as HTMLDetailsElement).open).length
	);
	expect(open).toBe(1);
});

test('メモが無い人には空の文と今週の重賞への入口が出る', async ({ page }) => {
	await login(page, 'admin');
	await page.goto('/awaiting-review');

	await expect(page.getByText('ふりかえり待ちのレースはありません')).toBeVisible();
	await expectLinkTo(page.getByRole('link', { name: '今週の重賞を見る' }), '/this-week');
	await expect(page.getByRole('region', { name: '開催週' })).toHaveCount(0);
});

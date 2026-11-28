import { expect, test, type Page } from '@playwright/test';
import { gotoHydrated, waitForHydration } from './hydration';
import { login } from './login';
import { expectLinkTo } from './link';
import { AWAITING_RACES } from './seed';

/**
 * ふりかえり待ちの一覧（/awaiting-review）。週は日によって変わるので、
 * 目的のレースが入っている週は、週のリンクを順に押して探す（週の日付は言わない）。
 */
async function showWeekWith(page: Page, raceName: string) {
	const nav = page.getByRole('navigation', { name: '開催週' });
	const count = await nav.getByRole('link').count();
	for (let i = 0; i < count; i++) {
		await nav.getByRole('link').nth(i).click();
		await expect(nav.getByRole('link').nth(i)).toHaveAttribute('aria-current', 'page');
		if ((await page.getByRole('link', { name: new RegExp(raceName) }).count()) > 0) return;
	}
	throw new Error(`${raceName} がどの週にも無い`);
}

/** 週のリンクの `week=` の値を全部返す。 */
async function weekValues(page: Page) {
	return page
		.getByRole('navigation', { name: '開催週' })
		.getByRole('link')
		.evaluateAll((as) =>
			as.map((a) => new URL((a as HTMLAnchorElement).href).searchParams.get('week'))
		);
}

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

test('候補の ✓ だけ・他人の印だけのレースは、どの週にも出ない', async ({ page }) => {
	await login(page);
	await page.goto('/awaiting-review');

	const values = await weekValues(page);
	expect(values.length).toBeGreaterThan(0);
	for (const value of values) {
		await page.goto(`/awaiting-review?week=${value}`);
		await expect(page.getByText(AWAITING_RACES.candidate.name)).toHaveCount(0);
		await expect(page.getByText(AWAITING_RACES.other.name)).toHaveCount(0);
	}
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

test('不正な週を指定すると「この週のふりかえり待ちはありません」が出て、最新の週へ戻れる', async ({
	page
}) => {
	await login(page);
	await page.goto('/awaiting-review?week=2000-01-03');

	await expect(page.getByText('この週のふりかえり待ちはありません')).toBeVisible();
	// 週のリンクは残り、どれも選んでいる印（aria-current）が付かない。
	const nav = page.getByRole('navigation', { name: '開催週' });
	await expect(nav.getByRole('link').first()).toBeVisible();
	await expect(nav.locator('[aria-current]')).toHaveCount(0);
	await expectLinkTo(page.getByRole('link', { name: '最新の週を見る' }), '/awaiting-review');
});

test('メモが無い人には空の文と今週の重賞への入口が出る', async ({ page }) => {
	await login(page, 'admin');
	await page.goto('/awaiting-review');

	await expect(page.getByText('ふりかえり待ちのレースはありません')).toBeVisible();
	await expectLinkTo(page.getByRole('link', { name: '今週の重賞を見る' }), '/this-week');
	await expect(page.getByRole('navigation', { name: '開催週' })).toHaveCount(0);
});

import { expect, test } from '@playwright/test';
import { gotoHydrated } from './hydration';
import { login } from './login';
import { MARKS_RACE_ID, PREVIEW_RACE_ID, REVIEW_RACE_ID, SHARED_NOTE_ID } from './seed';

/** 共通ナビ（AppNav）。幅によって出るものが違うので、幅ごとに見る。 */

const MOBILE = { width: 390, height: 844 };
const DESKTOP = { width: 1280, height: 800 };

test.describe('スマホ（390px）', () => {
	test.use({ viewport: MOBILE });

	test('閲覧画面は下の帯の3リンクとメニューで移れ、現在地に aria-current が付く', async ({
		page
	}) => {
		await login(page);
		await gotoHydrated(page, '/');

		const bar = page.getByRole('navigation', { name: '主な画面' });
		await expect(bar.getByRole('link')).toHaveCount(3);
		await expect(bar.getByRole('link', { name: 'ホーム' })).toHaveAttribute('aria-current', 'page');
		await expect(bar.getByRole('link', { name: 'ふりかえり待ち' })).toBeVisible();
		await expect(bar.getByRole('button', { name: 'メニュー', exact: true })).toBeVisible();

		await bar.getByRole('link', { name: '今週の重賞' }).click();
		await expect(page).toHaveURL('/this-week');
		await expect(bar.getByRole('link', { name: '今週の重賞' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		// 4つが1行に収まる（1項目 48px 以上の高さで、横にはみ出さない）。
		const boxes = await bar.getByRole('listitem').evaluateAll((els) =>
			els.map((el) => {
				const r = el.getBoundingClientRect();
				return { top: r.top, right: r.right, height: r.height };
			})
		);
		expect(boxes).toHaveLength(4);
		expect(new Set(boxes.map((b) => b.top)).size).toBe(1);
		for (const b of boxes) {
			expect(b.right).toBeLessThanOrEqual(MOBILE.width);
			expect(b.height).toBeGreaterThanOrEqual(48);
		}
	});

	test('メニューは「探す」の4つだけを出し、Esc で閉じるとボタンへフォーカスが戻る', async ({
		page
	}) => {
		await login(page);
		await gotoHydrated(page, '/');

		const button = page.getByRole('navigation', { name: '主な画面' }).getByRole('button', {
			name: 'メニュー',
			exact: true
		});
		await button.click();

		const menu = page.getByRole('navigation', { name: 'メニュー', exact: true });
		await expect(menu).toBeVisible();
		await expect(menu.getByRole('link')).toHaveText(['レース一覧', '重賞の傾向', '馬', '騎手']);
		await expect(menu.getByRole('link', { name: '今週の重賞' })).toHaveCount(0);

		await page.keyboard.press('Escape');
		await expect(menu).toHaveCount(0);
		await expect(button).toBeFocused();

		// リンクを押すと移動し、メニューは閉じる。
		await button.click();
		await page
			.getByRole('navigation', { name: 'メニュー', exact: true })
			.getByRole('link', { name: '馬' })
			.click();
		await expect(page).toHaveURL(/\/horses/);
		await expect(page.getByRole('navigation', { name: 'メニュー', exact: true })).toHaveCount(0);
	});

	test('メニューを開いたまま戻る操作をすると、画面が変わってメニューは閉じている', async ({
		page
	}) => {
		await login(page);
		await gotoHydrated(page, '/');
		await page
			.getByRole('navigation', { name: '主な画面' })
			.getByRole('link', { name: '今週の重賞' })
			.click();
		await expect(page).toHaveURL('/this-week');
		await gotoHydrated(page, '/this-week');

		await page
			.getByRole('navigation', { name: '主な画面' })
			.getByRole('button', { name: 'メニュー', exact: true })
			.click();
		await expect(page.getByRole('navigation', { name: 'メニュー', exact: true })).toBeVisible();
		await page.goBack();
		await expect(page.getByRole('navigation', { name: 'メニュー', exact: true })).toHaveCount(0);
	});

	test('メニューの「閉じる」で閉じ、ボタンへフォーカスが戻る', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, '/');
		const button = page
			.getByRole('navigation', { name: '主な画面' })
			.getByRole('button', { name: 'メニュー', exact: true });
		await button.click();
		await page.getByRole('button', { name: '閉じる', exact: true }).click();
		await expect(page.getByRole('navigation', { name: 'メニュー', exact: true })).toHaveCount(0);
		await expect(button).toBeFocused();
	});

	test('予想画面は下の帯が無く、上のメニューから今週の重賞へ行ける', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, `/races/${PREVIEW_RACE_ID}/preview`);

		await expect(page.getByRole('navigation', { name: '主な画面' })).toHaveCount(0);
		await page.getByRole('button', { name: 'メニュー', exact: true }).click();

		const menu = page.getByRole('navigation', { name: 'メニュー', exact: true });
		await expect(menu.getByRole('link', { name: 'レース一覧' })).toBeVisible();
		await menu.getByRole('link', { name: '今週の重賞' }).click();
		await expect(page).toHaveURL('/this-week');
	});

	test('予想画面で印を変えると、保存ボタンが表示域に見えて押せる', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, `/races/${PREVIEW_RACE_ID}/preview`);

		await page
			.getByRole('radiogroup', { name: /予想印/ })
			.first()
			.getByText('○', { exact: true })
			.click();
		const save = page.getByRole('button', { name: /保存/ });
		await expect(save).toBeVisible();

		// 表示域の中にあり、ほかの要素に覆われていない（押した位置の要素がボタン自身か中身）。
		const box = (await save.boundingBox())!;
		expect(box.y + box.height).toBeLessThanOrEqual(MOBILE.height);
		const covered = await save.evaluate((el) => {
			const r = el.getBoundingClientRect();
			const hit = document.elementFromPoint(r.x + r.width / 2, r.y + r.height / 2);
			return !hit || !el.contains(hit);
		});
		expect(covered).toBe(false);
		await save.click({ trial: true });
	});

	test('未保存のまま見出しの上の「今週の重賞」を押すと、離れる前に確認が出る', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, `/races/${PREVIEW_RACE_ID}/preview`);
		await page.locator('textarea[name="raceNoteBody"]').fill('外差しが決まる馬場。');

		const messages: string[] = [];
		page.once('dialog', (d) => {
			messages.push(d.message());
			void d.dismiss();
		});
		await page
			.locator('main')
			.getByRole('link', { name: /今週の重賞/ })
			.click();
		await expect
			.poll(() => messages)
			.toEqual(['保存していない変更があります。保存せずにこのページを離れますか？']);
		await expect(page).toHaveURL(`/races/${PREVIEW_RACE_ID}/preview`);
	});

	test('ふりかえり画面の見出しの上に「ふりかえり待ち」への戻り先がある', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, `/races/${REVIEW_RACE_ID}`);

		await page
			.locator('main')
			.getByRole('link', { name: /ふりかえり待ち/ })
			.click();
		await expect(page).toHaveURL('/awaiting-review');
	});

	test('今週の重賞から「条件戦も探す」「重賞の傾向を見る」へ1タップで行ける', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, '/this-week');

		const main = page.locator('main');
		await main.getByRole('link', { name: '条件戦も探す' }).click();
		await expect(page).toHaveURL(/\/#this-week-races$/);
		await expect(page.getByRole('heading', { name: '今週のレース' })).toBeVisible();

		await page.goto('/this-week');
		await main.getByRole('link', { name: '重賞の傾向を見る' }).click();
		await expect(page).toHaveURL('/graded-races');
		await expect(page.getByRole('heading', { level: 1, name: '重賞の傾向' })).toBeVisible();
	});

	test('前の週を見ているときの「条件戦も探す」は、その年のレース一覧へ行く', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, '/this-week?w=-1');

		const href = await page
			.locator('main')
			.getByRole('link', { name: '条件戦も探す' })
			.getAttribute('href');
		expect(href).toMatch(/^\/races\?year=\d{4}$/);
	});
});

test.describe('PC（1280px）', () => {
	test.use({ viewport: DESKTOP });

	test('左のサイドで主要画面へ移れ、現在地に aria-current が付く。下の帯は出ない', async ({
		page
	}) => {
		await login(page);
		await gotoHydrated(page, '/');

		const side = page.getByRole('navigation', { name: 'メインメニュー' });
		await expect(side).toBeVisible();
		await expect(page.getByRole('navigation', { name: '主な画面' })).toBeHidden();
		await expect(side.getByRole('link', { name: 'ホーム' })).toHaveAttribute(
			'aria-current',
			'page'
		);

		await side.getByRole('link', { name: '今週の重賞' }).click();
		await expect(page).toHaveURL('/this-week');
		await expect(side.getByRole('link', { name: '今週の重賞' })).toHaveAttribute(
			'aria-current',
			'page'
		);
		await expect(side.getByRole('link', { name: 'ホーム' })).not.toHaveAttribute('aria-current');

		await side.getByRole('link', { name: '騎手', exact: true }).click();
		await expect(page).toHaveURL(/\/jockeys/);
		await expect(side.getByRole('link', { name: '騎手', exact: true })).toHaveAttribute(
			'aria-current',
			'page'
		);
	});

	test('サイドは本文を覆わない', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, '/this-week');

		const side = (await page.getByRole('navigation', { name: 'メインメニュー' }).boundingBox())!;
		const main = (await page.locator('main').boundingBox())!;
		expect(main.x).toBeGreaterThanOrEqual(side.x + side.width);
	});

	test('入力画面のサイドの下層は親の項目に aria-current="true" が付く', async ({ page }) => {
		await login(page);
		await gotoHydrated(page, `/races/${MARKS_RACE_ID}/preview`);

		await expect(
			page
				.getByRole('navigation', { name: 'メインメニュー' })
				.getByRole('link', { name: 'レース一覧' })
		).toHaveAttribute('aria-current', 'true');
	});
});

test.describe('ナビを出さない画面', () => {
	test.use({ viewport: MOBILE });

	test('未ログインの / （紹介ページ）にナビが無い', async ({ page }) => {
		await page.goto('/');
		await expect(page.getByRole('navigation', { name: '主な画面' })).toHaveCount(0);
		await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toHaveCount(0);
	});

	test('ログインしていても共有ページにナビは出ない', async ({ page }) => {
		await login(page);
		await page.goto(`/notes/${SHARED_NOTE_ID}`);
		await expect(page.getByRole('navigation', { name: '主な画面' })).toHaveCount(0);
		await expect(page.getByRole('navigation', { name: 'メインメニュー' })).toHaveCount(0);
		await expect(page.getByRole('button', { name: 'メニュー', exact: true })).toHaveCount(0);
	});
});

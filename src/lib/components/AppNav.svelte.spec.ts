import { createRawSnippet } from 'svelte';
import { describe, expect, it } from 'vitest';
import { page, userEvent } from 'vitest/browser';
import { render } from 'vitest-browser-svelte';
import AppNav from './AppNav.svelte';

// 単体テストでは Tailwind が効かないので、PC 用・スマホ用の出し分け（hidden lg:flex など）は見ない。
// ここで見るのは「どの nav に何があるか」と、現在地・メニューの中身。E2E が幅ごとの見え方を見る。
const user = { displayName: 'テスト', avatarUrl: null, role: 'user' };
const children = createRawSnippet(() => ({ render: () => '<main>本文</main>' }));

const bottom = (screen: ReturnType<typeof render>) =>
	screen.getByRole('navigation', { name: '主な画面' });

describe('AppNav', () => {
	it('閲覧画面では下の帯に3つのリンクとメニューを出す', async () => {
		const screen = render(AppNav, { pathname: '/', user, canLogout: true, children });

		await expect.element(bottom(screen).getByRole('link', { name: 'ホーム' })).toBeInTheDocument();
		await expect
			.element(bottom(screen).getByRole('link', { name: '今週の重賞' }))
			.toBeInTheDocument();
		await expect
			.element(bottom(screen).getByRole('link', { name: 'ふりかえり待ち' }))
			.toBeInTheDocument();
		await expect
			.element(bottom(screen).getByRole('button', { name: 'メニュー', exact: true }))
			.toBeInTheDocument();
		await expect.element(screen.getByText('本文')).toBeInTheDocument();
	});

	it('入力画面では下の帯を出さず、上のバーにメニューを出す', async () => {
		const screen = render(AppNav, {
			pathname: '/races/abc/preview',
			user,
			canLogout: true,
			children
		});

		expect(bottom(screen).elements()).toHaveLength(0);
		await expect
			.element(screen.getByRole('button', { name: 'メニュー', exact: true }))
			.toBeInTheDocument();
	});

	it('現在地は aria-current="page"、下層は "true"、/ は完全一致だけ', async () => {
		const screen = render(AppNav, { pathname: '/this-week', user, canLogout: true, children });

		await expect
			.element(bottom(screen).getByRole('link', { name: '今週の重賞' }))
			.toHaveAttribute('aria-current', 'page');
		await expect
			.element(bottom(screen).getByRole('link', { name: 'ホーム' }))
			.not.toHaveAttribute('aria-current');
	});

	it('下層の画面では、親の項目に aria-current="true" が付く', async () => {
		const horse = render(AppNav, { pathname: '/horses/abc', user, canLogout: true, children });
		await expect
			.element(
				horse
					.getByRole('navigation', { name: 'メインメニュー' })
					.getByRole('link', { name: '馬', exact: true })
			)
			.toHaveAttribute('aria-current', 'true');
	});

	it('閲覧画面のメニューは「探す」だけで、よく使う3つを繰り返さない', async () => {
		const screen = render(AppNav, { pathname: '/', user, canLogout: true, children });

		await bottom(screen).getByRole('button', { name: 'メニュー', exact: true }).click();

		const menu = page.getByRole('navigation', { name: 'メニュー', exact: true });
		for (const name of ['レース一覧', '重賞の傾向', '馬', '騎手']) {
			await expect.element(menu.getByRole('link', { name, exact: true })).toBeInTheDocument();
		}
		expect(menu.getByRole('link', { name: '今週の重賞' }).elements()).toHaveLength(0);
	});

	it('入力画面のメニューは先頭に「よく使う」を足し、Esc で閉じる', async () => {
		const screen = render(AppNav, {
			pathname: '/races/abc',
			user,
			canLogout: true,
			children
		});

		await screen.getByRole('button', { name: 'メニュー', exact: true }).click();

		const menu = page.getByRole('navigation', { name: 'メニュー', exact: true });
		await expect.element(menu.getByRole('link', { name: '今週の重賞' })).toBeInTheDocument();
		await expect.element(menu.getByRole('link', { name: 'レース一覧' })).toBeInTheDocument();

		await userEvent.keyboard('{Escape}');
		await expect
			.element(page.getByRole('navigation', { name: 'メニュー', exact: true }))
			.not.toBeInTheDocument();
	});
});

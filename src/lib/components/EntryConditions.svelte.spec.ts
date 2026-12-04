import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import EntryConditions from './EntryConditions.svelte';

describe('EntryConditions', () => {
	it('項目を並べ、変化のある項目だけ強めに出す', async () => {
		render(EntryConditions, {
			items: [
				{ lead: '乗り替わり', rest: '（前走 武豊）', strong: true },
				{ lead: '斤量', rest: ' 56kg（前走と同じ）', strong: false }
			]
		});
		const list = page.getByRole('list', { name: '今回の条件' });
		await expect.element(list).toHaveTextContent('乗り替わり（前走 武豊）');
		await expect.element(list).toHaveTextContent('斤量 56kg（前走と同じ）');
		await expect.element(page.getByText('乗り替わり（前走 武豊）')).toHaveClass(/font-medium/);
		await expect.element(page.getByText('斤量 56kg（前走と同じ）')).not.toHaveClass(/font-medium/);
	});

	it('record を渡すと先頭にコンビを出し、読み上げの文を添える。数えられなければ —', async () => {
		render(EntryConditions, { items: [], record: { counts: [1, 0, 2, 3] } });
		const list = page.getByRole('list', { name: '今回の条件' });
		await expect.element(list).toHaveTextContent('コンビ 1-0-2-3');
		await expect.element(list).toHaveTextContent('コンビ 1着1回、2着0回、3着2回、着外3回');
		await expect.element(page.getByText('コンビ 1-0-2-3')).toHaveAttribute('aria-hidden', 'true');
	});

	it('record が null（数えられない）なら — と「数えられません」', async () => {
		render(EntryConditions, { items: [], record: null });
		const list = page.getByRole('list', { name: '今回の条件' });
		await expect.element(list).toHaveTextContent('コンビ —');
		await expect.element(list).toHaveTextContent('コンビ 数えられません');
	});

	it('項目が0個なら一覧ごと描かない', async () => {
		render(EntryConditions, { items: [] });
		await expect.element(page.getByRole('list', { name: '今回の条件' })).not.toBeInTheDocument();
	});

	it('狭い幅（200px）でもはみ出さず折り返す', async () => {
		const { container } = render(EntryConditions, {
			items: [
				{ lead: '乗り替わり', rest: '（前走 とても長い名前の騎手）', strong: true },
				{ lead: '騎手変更', rest: '（発表時 とても長い名前の騎手）', strong: true },
				{ lead: '斤量', rest: ' 57.5kg（前走比 +0.5kg）', strong: true }
			],
			class: 'w-[200px]'
		});
		const ul = container.querySelector('ul')!;
		expect(ul.scrollWidth).toBeLessThanOrEqual(ul.clientWidth);
	});
});

import { afterEach, describe, expect, it, vi } from 'vitest';
import { render } from 'vitest-browser-svelte';
import CopyText from './CopyText.svelte';

const props = {
	value: '1行目\n2行目',
	buttonLabel: '指示文をコピー',
	toastText: 'コピーしました（トースト）',
	failText: 'コピーできませんでした。手でコピーしてください。',
	multiline: true,
	id: 'box'
};

afterEach(() => vi.restoreAllMocks());

describe('CopyText', () => {
	it('文字列を枠に出し、複数行は改行を保つ', async () => {
		const screen = render(CopyText, props);

		const box = screen.container.querySelector('#box');
		expect(box?.textContent?.trim()).toBe('1行目\n2行目');
		expect(box?.className).toContain('whitespace-pre-wrap');
		await expect.element(screen.getByRole('button', { name: '指示文をコピー' })).toBeVisible();
	});

	it('押すと値をクリップボードに入れ、ボタンの文言を変える', async () => {
		const write = vi.spyOn(navigator.clipboard, 'writeText').mockResolvedValue();
		const screen = render(CopyText, props);

		await screen.getByRole('button', { name: '指示文をコピー' }).click();

		expect(write).toHaveBeenCalledWith('1行目\n2行目');
		await expect.element(screen.getByRole('button', { name: 'コピーしました' })).toBeVisible();
	});

	it('コピーできなければ選んだ状態にして、手でコピーする案内を role=alert で出す', async () => {
		vi.spyOn(navigator.clipboard, 'writeText').mockRejectedValue(new Error('denied'));
		const screen = render(CopyText, props);

		await screen.getByRole('button', { name: '指示文をコピー' }).click();

		await expect.element(screen.getByRole('alert')).toHaveTextContent(props.failText);
		expect(window.getSelection()?.toString()).toContain('1行目');
	});
});

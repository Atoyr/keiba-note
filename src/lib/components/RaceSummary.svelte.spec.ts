import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import type { RaceSummary as Summary } from '#lib/utils/race-summary.ts';
import RaceSummary from './RaceSummary.svelte';

const summary: Summary = {
	race: {
		name: '天皇賞（秋）',
		meeting: '東京11R',
		spec: '2026-11-01 · 芝2000m / 左',
		grade: 'G1'
	},
	body: '先行有利',
	rows: []
};

describe('予想まとめの書き手', () => {
	it('公開名が Muse でも、既定では種別の札を付けない', async () => {
		const screen = await render(RaceSummary, { summary, authorName: 'Muse' });
		await expect.element(screen.getByText('Muse の予想')).toBeVisible();
		await expect.element(screen.getByText('Muse', { exact: true })).not.toBeInTheDocument();
	});

	it('Muse 専用アカウントの共有には種別の札を付ける', async () => {
		const screen = await render(RaceSummary, { summary, authorName: '青空', isMuse: true });
		await expect.element(screen.getByText('Muse', { exact: true })).toBeVisible();
	});
});

import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import { page } from 'vitest/browser';
import JockeyHorseRecord from './JockeyHorseRecord.svelte';

describe('JockeyHorseRecord', () => {
	it('数を出し、読み上げの文を添える。見える数は aria-hidden', async () => {
		const { container } = render(JockeyHorseRecord, { record: { counts: [1, 0, 2, 3] } });
		await expect.element(page.getByText('1-0-2-3')).toHaveAttribute('aria-hidden', 'true');
		expect(container.textContent).toContain('（この馬との成績 1着1回、2着0回、3着2回、着外3回）');
		expect(container.textContent).not.toContain('コンビ');
	});

	it('数えられなければ — と「数えられません」', async () => {
		const { container } = render(JockeyHorseRecord, { record: null });
		await expect.element(page.getByText('—')).toHaveAttribute('aria-hidden', 'true');
		expect(container.textContent).toContain('（この馬との成績は数えられません）');
	});
});

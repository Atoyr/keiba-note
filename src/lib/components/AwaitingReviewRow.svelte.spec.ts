import { describe, expect, it } from 'vitest';
import { render } from 'vitest-browser-svelte';
import AwaitingReviewRow from './AwaitingReviewRow.svelte';
import '../../routes/layout.css';

describe('AwaitingReviewRow', () => {
	const props = {
		id: 'r1',
		date: '2026-11-22',
		course: '東京',
		raceNumber: 11,
		name: 'ジャパンカップ',
		grade: 'G1'
	};

	it('ふりかえり（/races/[id]）へのリンクで、日付・場・R・格・名前を出す', () => {
		const { container } = render(AwaitingReviewRow, props);
		const a = container.querySelector('a')!;

		expect(a.getAttribute('href')).toMatch(/\/races\/r1$/);
		expect(a.textContent).toContain('2026-11-22');
		expect(a.textContent).toContain('東京11R');
		expect(a.textContent).toContain('G1');
		expect(a.textContent).toContain('ジャパンカップ');
		expect(a.textContent).toContain('ふりかえりを書く');
	});

	it('名前が無くても描ける', () => {
		const { container } = render(AwaitingReviewRow, { ...props, name: null, grade: null });
		expect(container.querySelector('a')).not.toBeNull();
	});
});

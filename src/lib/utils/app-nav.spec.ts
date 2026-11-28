import { describe, expect, it } from 'vitest';
import { EXPLORE_NAV, isInputScreen, navCurrent, PRIMARY_NAV } from './app-nav';

describe('navCurrent', () => {
	it('完全一致は page', () => {
		expect(navCurrent('/this-week', '/this-week')).toBe('page');
		expect(navCurrent('/', '/')).toBe('page');
	});

	it('下層は true', () => {
		expect(navCurrent('/horses/abc', '/horses')).toBe('true');
		expect(navCurrent('/races/abc/preview', '/races')).toBe('true');
	});

	it('/ は完全一致だけ', () => {
		expect(navCurrent('/this-week', '/')).toBeUndefined();
	});

	it('前方一致だけの別パスは下層にしない', () => {
		expect(navCurrent('/this-weekend', '/this-week')).toBeUndefined();
		expect(navCurrent('/horsesx', '/horses')).toBeUndefined();
	});

	it('無関係は undefined', () => {
		expect(navCurrent('/jockeys', '/horses')).toBeUndefined();
	});
});

describe('isInputScreen', () => {
	it.each(['/races/new', '/races/abc', '/races/abc/preview', '/races/abc/entries'])(
		'%s は入力画面',
		(p) => {
			expect(isInputScreen(p)).toBe(true);
		}
	);

	it.each([
		'/',
		'/races',
		'/races/',
		'/races/abc/summary',
		'/races/abc/preview/x',
		'/this-week',
		'/horses/abc'
	])('%s は入力画面でない', (p) => {
		expect(isInputScreen(p)).toBe(false);
	});
});

describe('行き先', () => {
	it('よく使う3つと探す4つ', () => {
		expect(PRIMARY_NAV.map((n) => n.href)).toEqual(['/', '/this-week', '/awaiting-review']);
		expect(EXPLORE_NAV.map((n) => n.href)).toEqual([
			'/races',
			'/graded-races',
			'/horses',
			'/jockeys'
		]);
	});
});

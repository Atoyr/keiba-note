import { describe, expect, it } from 'vitest';
import type { RaceSummary } from './race-summary';
import {
	cardDescription,
	cardTitle,
	cardVersion,
	fitText,
	markedRows,
	raceSummaryCardSvg,
	textWidth,
	wrapText
} from './share-card';

type Row = RaceSummary['rows'][number];

const row = (
	mark: Row['mark'],
	horseNumber: number | null,
	horseName = `馬${horseNumber}`
): Row => ({
	mark,
	horseNumber,
	horseName,
	bracket: horseNumber ? Math.ceil(horseNumber / 2) : null,
	body: '',
	tags: []
});

const summary = (overrides: Partial<RaceSummary> = {}): RaceSummary => ({
	race: {
		name: '天皇賞（秋）',
		meeting: '東京11R',
		spec: '2026-11-01 · 芝2000m / 左',
		grade: 'G1'
	},
	body: '',
	rows: [],
	...overrides
});

/** SVG の中の `<text>` の中身を、出てくる順に。 */
const texts = (svg: string) => [...svg.matchAll(/<text [^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);

describe('markedRows', () => {
	it('印を付けた馬だけを、まとめと同じ順（印順、同じ印は馬番順）に並べる', () => {
		const rows = [row(null, 1), row('△', 2), row('◎', 9), row('○', 3), row('◎', 4)];
		expect(markedRows(summary({ rows })).map((r) => `${r.mark}${r.horseNumber}`)).toEqual([
			'◎4',
			'◎9',
			'○3',
			'△2'
		]);
	});
});

describe('候補のチェック（✓）', () => {
	const rows = [row('✓', 1), row('◎', 2), row(null, 3)];
	it('画像にも説明文にも出ない（ほかの印は出る）', () => {
		expect(markedRows(summary({ rows })).map((r) => r.mark)).toEqual(['◎']);
		expect(cardDescription(summary({ rows }), 'テスター')).toBe('テスター の予想｜◎2 馬2');
		const svg = raceSummaryCardSvg(summary({ rows }), 'テスター');
		expect(texts(svg)).toContain('◎');
		expect(svg).not.toContain('✓');
	});
	it('✓ だけ（＋見立て）のまとめでも描け、見立て側になる', () => {
		const only = summary({ rows: [row('✓', 1)], body: '前が速い' });
		expect(markedRows(only)).toEqual([]);
		expect(cardDescription(only, 'テスター')).toBe('テスター の予想｜前が速い');
		const svg = raceSummaryCardSvg(only, 'テスター');
		expect(texts(svg)).toContain('レースの見立て');
		expect(svg).not.toContain('✓');
	});
});

describe('cardTitle', () => {
	it('開催とレース名。レース名が無ければ開催だけ', () => {
		expect(cardTitle(summary())).toBe('東京11R 天皇賞（秋） 予想まとめ');
		expect(cardTitle(summary({ race: { ...summary().race, name: null } }))).toBe(
			'東京11R 予想まとめ'
		);
	});
});

describe('cardVersion', () => {
	it('共有内容の更新でも、公開名の変更でも変わる', () => {
		const v = cardVersion(1790000000, '週末うまメモ');
		expect(v).toMatch(/^1790000000-[0-9a-z]+$/);
		expect(cardVersion(1790000000, '週末うまメモ')).toBe(v);
		expect(cardVersion(1790000001, '週末うまメモ')).not.toBe(v);
		expect(cardVersion(1790000000, '匿名')).not.toBe(v);
	});
});

describe('cardDescription', () => {
	it('公開名と印の並び。馬番が未確定なら馬名だけ', () => {
		const rows = [row('○', 5, 'リバティアイランド'), row('◎', null, 'ドウデュース'), row(null, 1)];
		expect(cardDescription(summary({ rows }), '週末うまメモ')).toBe(
			'週末うまメモ の予想｜◎ドウデュース ○5 リバティアイランド'
		);
	});
	it('印が無ければ見立ての頭。見立ても無ければ公開名だけ', () => {
		expect(
			cardDescription(summary({ body: '前半は\n落ち着く', rows: [row(null, 1)] }), '匿名')
		).toBe('匿名 の予想｜前半は 落ち着く');
		expect(cardDescription(summary(), '匿名')).toBe('匿名 の予想');
	});
	it('120字で切る', () => {
		const text = cardDescription(summary({ body: 'あ'.repeat(300) }), '匿名');
		expect([...text]).toHaveLength(120);
		expect(text.endsWith('…')).toBe(true);
	});
});

describe('文字の幅', () => {
	it('全角は 1em、半角は字ごとの幅（I は狭く、M・W は広い）で見積もる', () => {
		expect(textWidth('東京11R', 10)).toBeCloseTo(38.9);
		expect(textWidth('I', 100)).toBe(34);
		expect(textWidth('W', 100)).toBe(92);
	});
	it('収まらなければ末尾を … にして、幅に収める', () => {
		expect(fitText('ドウデュース', 10, 100)).toBe('ドウデュース');
		const fitted = fitText('アスクビクターモア', 10, 50);
		expect(fitted).toBe('アスクビ…');
		expect(textWidth(fitted, 10)).toBeLessThanOrEqual(50);
	});
	it('字の単位で折り返し、行数を超えたら最後の行を … にする', () => {
		expect(wrapText('あいうえおかき\n\nくけ', 10, 30, 5)).toEqual([
			'あいう',
			'えおか',
			'き',
			'くけ'
		]);
		expect(wrapText('あいうえおかき', 10, 30, 2)).toEqual(['あいう', 'えお…']);
	});
});

describe('raceSummaryCardSvg', () => {
	it('見出し・印・枠と馬番・馬名・公開名を描く', () => {
		const rows = [row('◎', 1, 'ドウデュース'), row('○', 5, 'リバティアイランド'), row(null, 3)];
		const svg = raceSummaryCardSvg(summary({ rows }), '週末うまメモ');
		expect(svg).toMatch(/^<svg [^>]*width="1200" height="630"/);
		expect(texts(svg)).toEqual([
			'予想まとめ',
			'東京11R',
			'天皇賞（秋）',
			'G1',
			'2026-11-01 · 芝2000m / 左',
			'◎',
			'1',
			'1',
			'ドウデュース',
			'○',
			'3',
			'5',
			'リバティアイランド',
			'週末うまメモ の予想',
			'uma-memo'
		]);
	});
	it('公開名や馬名に入った記号は、SVG のタグにならないよう逃がす', () => {
		const svg = raceSummaryCardSvg(
			summary({ rows: [row('◎', 1, '<b>&"\'')] }),
			'<script>alert(1)</script>'
		);
		expect(svg).not.toContain('<script>');
		expect(svg).not.toContain('<b>');
		expect(svg).toContain('&lt;b&gt;&amp;&quot;&apos;');
	});
	it('XML で使えない制御文字は消す（残すと SVG として読めず、画像が作れない）', () => {
		const svg = raceSummaryCardSvg(
			summary({ rows: [row('◎', 1, 'ドウ\u0000デュ\u000Bース')] }),
			'週末\u000Cうま\uFFFEメモ'
		);
		// eslint-disable-next-line no-control-regex
		expect(svg).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\uFFFE\uFFFF]/);
		expect(texts(svg)).toContain('ドウデュース');
		expect(texts(svg)).toContain('週末うまメモ の予想');
	});
	it('6頭からは2列。10頭を超えたら9頭と「ほか n 頭」', () => {
		const rows = Array.from({ length: 12 }, (_, i) => row('△', i + 1));
		const drawn = texts(raceSummaryCardSvg(summary({ rows }), '匿名'));
		expect(drawn.filter((t) => t === '△')).toHaveLength(9);
		expect(drawn).toContain('ほか 3 頭');
		expect(drawn).toContain('馬9');
		expect(drawn).not.toContain('馬10');
	});
	it('枠が未確定なら馬番だけ、馬番も無ければ印と馬名だけ', () => {
		const rows = [
			{ ...row('◎', 7, '馬番だけ'), bracket: null },
			{ ...row('○', null, '印だけ'), bracket: null }
		];
		expect(texts(raceSummaryCardSvg(summary({ rows }), '匿名')).slice(5, 10)).toEqual([
			'◎',
			'7',
			'馬番だけ',
			'○',
			'印だけ'
		]);
	});
	it('印が1つも無ければ、レースの見立ての頭を描く', () => {
		const drawn = texts(
			raceSummaryCardSvg(summary({ body: '直線の末脚を重視', rows: [row(null, 1)] }), '匿名')
		);
		expect(drawn).toContain('レースの見立て');
		expect(drawn).toContain('直線の末脚を重視');
		expect(drawn).not.toContain('馬1');
	});
	it('見立ても無ければ、印の無いメモの頭数を出す', () => {
		const drawn = texts(
			raceSummaryCardSvg(summary({ rows: [row(null, 1), row(null, 2)] }), '匿名')
		);
		expect(drawn).toContain('各馬のメモ 2 頭（印なし）');
	});
	it('見立ても無ければ、候補の ✓ はメモと別に「候補 n 頭」と数える', () => {
		const onlyChecks = texts(
			raceSummaryCardSvg(summary({ rows: [row('✓', 1), row('✓', 2)] }), '匿名')
		);
		expect(onlyChecks).toContain('候補 2 頭（印なし）');
		expect(onlyChecks).not.toContain('各馬のメモ');
		const mixed = texts(raceSummaryCardSvg(summary({ rows: [row(null, 1), row('✓', 2)] }), '匿名'));
		expect(mixed).toContain('各馬のメモ 1 頭・候補 1 頭（印なし）');
	});
});

describe('Muse の共有（Issue #340 T5）', () => {
	const LONG = 'あ'.repeat(30);

	it('版は Muse だけ末尾が変わり、人の版は今までの値のまま', () => {
		const human = cardVersion(1790000000, '週末うまメモ');
		expect(cardVersion(1790000000, '週末うまメモ', false)).toBe(human);
		expect(cardVersion(1790000000, '週末うまメモ', true)).toBe(`${human}-muse`);
	});

	it('説明文は名前の直後に（Muse）。長い名前と長い見立てでも種別が残る', () => {
		const rows = [row('◎', 1, 'ドウデュース')];
		expect(cardDescription(summary({ rows }), '匿名のmuse', true)).toBe(
			'匿名のmuse（Muse）の予想｜◎1 ドウデュース'
		);
		const long = cardDescription(summary({ body: 'い'.repeat(300) }), LONG, true);
		expect([...long]).toHaveLength(120);
		expect(long.startsWith(`${LONG}（Muse）の予想｜`)).toBe(true);
		// 人は今までどおり。名前に Muse と書いても種別は付かない。
		expect(cardDescription(summary({ rows }), 'Muse')).toBe('Muse の予想｜◎1 ドウデュース');
	});

	it('画像は名前の前に「Muse」の札を描き、長い名前は名前のほうを縮めて札を残す', () => {
		const svg = raceSummaryCardSvg(summary({ rows: [row('◎', 1)] }), LONG, true);
		const t = texts(svg);
		const at = t.indexOf('Muse');
		expect(at).toBeGreaterThan(-1);
		expect(t[at + 1].endsWith('…')).toBe(true);
		expect(t[at + 1].startsWith('あ')).toBe(true);
		// 人の画像には札を描かない（今までと同じ SVG）。
		const human = raceSummaryCardSvg(summary({ rows: [row('◎', 1)] }), 'Muse');
		expect(texts(human)).toContain('Muse の予想');
		expect(texts(human)).not.toContain('Muse');
		expect(raceSummaryCardSvg(summary({ rows: [row('◎', 1)] }), 'Muse', false)).toBe(human);
	});
});

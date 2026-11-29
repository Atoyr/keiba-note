import { expect, test, type Page } from '@playwright/test';
import { gotoHydrated } from './hydration';
import { login } from './login';
import {
	AWAITING_RACES,
	DASHBOARD_RACES,
	LAST_WEEK_RACE_ID,
	OTHER_DISTANCE_RACE_ID,
	THIS_WEEK_RACES,
	WATCH_HORSES
} from './seed';
import { expectLinkTo } from './link';

/** 見出しの文字で枠を選ぶ。並び順ではなく**どの枠に出るか**を見たいので。 */
const section = (page: Page, heading: string) =>
	page.locator('main section').filter({ has: page.getByRole('heading', { name: heading }) });

/**
 * 上から「次にやること」の順。答え合わせの宿題 → 狙う馬 → 推しの出走予定 → レース → 読み返し。
 * ふりかえり待ちは先頭で、宿題が無くても枠を出す（入口を消さない）。
 */
test('ダッシュボードはふりかえり待ち、注目馬、推し、今週、過去、メモの順に表示する', async ({
	page
}) => {
	await login(page);
	await page.goto('/');

	await expect(page.locator('main h2')).toHaveText([
		'ふりかえり待ち',
		'今週出走する注目馬',
		'推しの出走予定',
		'今週のレース',
		'過去のレース',
		'最近のメモ'
	]);
});

test('今週のレースと過去のレースが別々の枠に出る', async ({ page }) => {
	await login(page);
	await page.goto('/');

	const thisWeek = section(page, '今週のレース');
	const past = section(page, '過去のレース');

	// 今日のレースは「今週」に出て、「過去」には出ない。
	await expect(thisWeek.getByText(DASHBOARD_RACES.thisWeek)).toBeVisible();
	await expect(past.getByText(DASHBOARD_RACES.thisWeek)).toHaveCount(0);

	// 10日前のレースは「過去」に出て、「今週」には出ない。
	await expect(past.getByText(DASHBOARD_RACES.inWindow)).toBeVisible();
	await expect(thisWeek.getByText(DASHBOARD_RACES.inWindow)).toHaveCount(0);
});

/** 名前だけではどの重賞か分からないので、格の札を名前の**前**に出す。今週も過去も同じ行。 */
test('今週と過去のレースの行で、格の札がレース名の前に出る', async ({ page }) => {
	await login(page);
	await page.goto('/');

	await expect(
		section(page, '今週のレース').getByRole('link', { name: DASHBOARD_RACES.thisWeek })
	).toHaveText(/中京11R\s*G3\s*E2E今週賞/);
	await expect(
		section(page, '過去のレース').getByRole('link', { name: DASHBOARD_RACES.inWindow })
	).toHaveText(/福島10R\s*G3\s*E2E先週賞/);
});

/** 最近のメモの見出しも、格は「(G2)」の文字ではなく札で、レース名の前に出す。レースの行とそろえる。 */
test('最近のメモの見出しで、格の札がレース名の前に出る', async ({ page }) => {
	await login(page);
	await page.goto('/');

	const link = section(page, '最近のメモ').getByRole('link', { name: /E2E別距離賞/ });
	await expect(link).toHaveText(/^\s*京都11R\s*G2\s*E2E別距離賞\s*$/);
	await expect(link.getByText('G2', { exact: true })).toBeVisible();
});

/** 窓は3週で切る。ここが効かないと「過去のレース」が全履歴になる。 */
test('3週より古いレースはどちらの枠にも出ない', async ({ page }) => {
	await login(page);
	await page.goto('/');

	await expect(page.getByText(DASHBOARD_RACES.outOfWindow)).toHaveCount(0);
});

/**
 * 先に枠だけ登録した重賞（seed の 2099 年のレース）が**レースの枠**に紛れないこと。
 * これを混ぜていたせいで、今週の開催が見えなくなっていた。
 *
 * 「最近のメモ」には出てよい（そのレースに出走前メモを書いてあるので、
 * 書いたものが消えるほうがおかしい）。だから枠の中だけを見る。
 */
test('先の予定はレースの枠には出ない', async ({ page }) => {
	await login(page);
	await page.goto('/');

	for (const heading of ['今週のレース', '過去のレース']) {
		await expect(section(page, heading).getByText('E2E未来賞')).toHaveCount(0);
		await expect(section(page, heading).getByText('E2E予想賞')).toHaveCount(0);
	}
});

/**
 * ★ 今週出走する注目馬は、**自分が付けた一番新しい結論の札**で決まる。
 * 買い → 消しと書き換えた馬は消しで出て、古い買いのメモは出ない。
 */
test('今週出走する注目馬に、買いと消しが最新の札で並ぶ', async ({ page }) => {
	await login(page);
	await page.goto('/');

	const watch = section(page, '今週出走する注目馬');

	const buy = watch.locator('li', { hasText: WATCH_HORSES.buy });
	await expect(buy).toContainText('次走買い');
	await expect(buy).toContainText('前走は直線で詰まった。次は買い。');
	// 結論以外の札は理由として添う。
	await expect(buy).toContainText('不利');
	// 今週のどのレースに出るか。
	await expect(buy).toContainText(DASHBOARD_RACES.thisWeek);

	const drop = watch.locator('li', { hasText: WATCH_HORSES.drop });
	await expect(drop).toContainText('次走消し');
	await expect(drop).toContainText('距離が合わない。見限る。');
	await expect(watch).not.toContainText('昔は買いだと思っていた。');
});

/**
 * ★ **他人が買いを付けた馬は出ない。** 同じ今週のレースに出走していても、
 * 自分が札を付けていなければ注目馬ではない。本文も画面のどこにも出てはいけない。
 */
test('他人が札を付けた馬は注目馬に出ない', async ({ page }) => {
	await login(page);
	await page.goto('/');

	await expect(section(page, '今週出走する注目馬').getByText(WATCH_HORSES.others)).toHaveCount(0);
	await expect(page.getByText('他人の注目馬。見えてはいけない。')).toHaveCount(0);
});

/**
 * ★ ふりかえり待ちは「予想したのにふりかえっていない」レース。ホームには今週・先週だけを出し、
 * 古いものは件数と「すべて見る」で一覧へ送る。10日前の先週賞が今週・先週のどちらに入るかは日によるので、
 * 週は言わず、過去のレースの札と、書いたら札が変わることだけを見る。
 */
test('ふりかえり待ちの枠はいつも出て、一覧への入口と古い分の件数がある', async ({ page }) => {
	await login(page);
	await page.goto('/');

	const awaiting = section(page, 'ふりかえり待ち');
	await expectLinkTo(
		awaiting.getByRole('link', { name: /ふりかえり待ちを\s*すべて見る/ }),
		'/awaiting-review'
	);
	// seed には50日前の宿題がある（今週・先週の外）。押して1回で、その週の宿題が出る。
	const older = awaiting.getByRole('link', { name: /それより前のふりかえり待ちが \d+ 件あります/ });
	await expect(older).toHaveAttribute('href', /\/awaiting-review\?week=\d{4}-\d{2}-\d{2}$/);
	// 今週・先週に出る行（seed にあれば）は予想画面ではなくふりかえりへ。どちらの週かは日で変わる。
	const rows = awaiting.locator('ul a');
	if ((await rows.count()) > 0) {
		await expect(rows.first()).toHaveAttribute('href', /\/races\/[^/]+$/);
	}
	// 古い宿題の名前はホームには並ばない。
	await expect(awaiting.getByText(AWAITING_RACES.old.name)).toHaveCount(0);
});

test('「それより前…」を押すと、古い宿題が出る週が開く', async ({ page }) => {
	await login(page);
	await gotoHydrated(page, '/');

	await section(page, 'ふりかえり待ち')
		.getByRole('link', { name: /それより前のふりかえり待ちが/ })
		.click();
	await expect(page).toHaveURL(/\/awaiting-review\?week=/);
	// いちばん新しい古い週。seed の古い宿題の週（50日前）より新しい週に宿題が無ければここに出る。
	// その週（summary が開始日の「M/D(」で始まる）だけが開いていて、宿題が見える。
	const [, m, d] = page.url().match(/week=\d{4}-(\d{2})-(\d{2})$/)!;
	const opened = page.locator('details[open]');
	await expect(opened).toHaveCount(1);
	await expect(opened.locator('summary')).toHaveText(new RegExp(`^${+m}/${+d}\\(`));
	await expect(opened.getByRole('link', { name: /ふりかえりを書く/ }).first()).toBeVisible();
});

test('予想だけしたレースは、ふりかえりを書くと過去のレースの札が変わる', async ({ page }) => {
	await login(page);
	await page.goto('/');

	await expect(
		section(page, '過去のレース').locator('li', { hasText: DASHBOARD_RACES.inWindow })
	).toContainText('ふりかえり待ち');

	await gotoHydrated(page, `/races/${LAST_WEEK_RACE_ID}`);
	await page.locator('textarea[name="raceNoteBody"]').fill('見立てどおり前残り。');
	await page.getByRole('button', { name: 'まとめて保存' }).click();
	await expect(page.getByText('保存しました')).toBeVisible();

	await page.goto('/');
	await expect(
		section(page, '過去のレース').locator('li', { hasText: DASHBOARD_RACES.inWindow })
	).toContainText('ふりかえり済');

	// 後片付け。空で保存するとふりかえりは消え、宿題に戻る。
	await gotoHydrated(page, `/races/${LAST_WEEK_RACE_ID}`);
	await page.locator('textarea[name="raceNoteBody"]').fill('');
	await page.getByRole('button', { name: 'まとめて保存' }).click();
	await expect(page.getByText('保存しました')).toBeVisible();
});

/**
 * リンク先は結果が出たかで分ける（→ `opensReview`）。ダッシュボードの中でもずらさない。
 * - 注目馬の出走（E2E今週賞・着順なし）→ 予想画面
 * - 今週のレースで着順の入ったもの（E2E結果確定賞）→ ふりかえり
 * - ふりかえりのメモ（E2E別距離賞のレースのメモ。出走0頭で着順なし）→ それが書いてあるふりかえり
 */
test('ダッシュボードのリンクは、結果が出たものとふりかえりのメモだけふりかえりへ行く', async ({
	page
}) => {
	await login(page);
	await page.goto('/');

	const { settled, upcoming } = THIS_WEEK_RACES;
	await expectLinkTo(
		section(page, '今週出走する注目馬')
			.locator('li', { hasText: WATCH_HORSES.buy })
			.getByRole('link', { name: new RegExp(upcoming.name) }),
		`/races/${upcoming.id}/preview`
	);
	await expectLinkTo(
		section(page, '今週のレース').getByRole('link', { name: new RegExp(settled.name) }),
		`/races/${settled.id}`
	);
	await expectLinkTo(
		section(page, '最近のメモ').getByRole('link', { name: /E2E別距離賞/ }),
		`/races/${OTHER_DISTANCE_RACE_ID}`
	);
});

/**
 * 「すべてのレースを見る」は名乗りどおり全件へ。`/races` だけだと
 * レース一覧の既定（今年の重賞）で開き、条件戦も去年のレースも出ない。
 */
test('「すべてのレースを見る」は絞り込みなしのレース一覧へ行く', async ({ page }) => {
	await login(page);
	await page.goto('/');

	await expectLinkTo(page.getByRole('link', { name: 'すべてのレースを見る →' }), '/races?year=');
});

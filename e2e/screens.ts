import { expect, type Page } from '@playwright/test';
import { waitForHydration } from './hydration';
import { failNextAction, succeedAction } from './action-failure';
import { mockDeviceShare } from './native-share';
import { applyPrediction, mockPredictionTools } from './webmcp';
import {
	ACTUAL_FLOW_18_RACE_ID,
	ACTUAL_FLOW_RACE_ID,
	BRACKET_RACE_ID,
	CONDITIONS_RACE_ID,
	COUNT_RACE_ID,
	EMPTY_RACE_ID,
	FLOW_CROWD_RACE_ID,
	FLOW_RACE_ID,
	GRADED_RACE,
	FILLY_HORSE_ID,
	HORSE_ID,
	INSIGHT,
	JOCKEYS,
	MARKS_RACE_ID,
	PAST_EMPTY_RACE_ID,
	PAST_RUN_RACE_ID,
	PREVIEW_RACE_ID,
	REVIEW_RACE_ID,
	SPRINT_RACE_ID,
	TOKYO_DIRT_RACE_ID,
	TOKYO_MILE_RACE_ID,
	CANDIDATE_RACE_ID,
	SHARED_NOTE_ID,
	SHARED_MANY_MARKS_ID,
	SHARED_OUTLOOK_ID,
	SHARED_RACE_ID,
	MUSE_SHARE,
	MCP_CLIENT,
	MCP_METADATA_CLIENT,
	THIS_WEEK_RACES,
	AWAITING_RACES,
	TOGGLE_FAVORITE_HORSE_ID,
	TRAIT_HORSE_ID,
	TRAIT_ONLY_BODY_HEAD,
	PROFILE_RACE,
	TREND_RACE
} from './seed';

/**
 * 人がキャプチャで確かめる画面の一覧（docs/testing.md）。
 *
 * `screens.e2e.ts` がここを全部開いて、desktop / mobile の2幅で撮る。
 * 画面を足したり、見せたい状態（開いた・入力した）が増えたりしたら、ここに1行足す。
 * 撮れるのは seed（`seed.sql`）にある行だけなので、足りなければ seed も足す。
 */
export type Screen = {
	/** ファイル名になる。英小文字とハイフンだけ。 */
	name: string;
	path: string;
	/** seed のセッションを載せて開くか。 */
	auth: boolean;
	/** 誰として開くか。既定は一般のユーザー。管理画面は `admin`。 */
	as?: 'user' | 'admin' | 'no-words';
	/** 撮る前に画面を目的の状態にする（`<details>` を開く、入力する など）。 */
	prepare?: (page: Page) => Promise<void>;
	/**
	 * 末尾までスクロールせずに撮る。100件ずつ読む一覧（`LoadMore`）は下端に近づくと続きを読むので、
	 * スクロールすると撮っている間に行が増え、撮るたびに違う画像になる。
	 */
	stayAtTop?: boolean;
	/**
	 * タッチの端末として開く（`hasTouch`。Chromium では `(hover: none)` になる）。
	 * hover できない端末だけのふるまい（タップで開く Popover など）を撮るとき。
	 */
	touch?: boolean;
	/**
	 * `prepare` が、`fail(4xx/5xx)` を返す操作を enhance で送る画面。SvelteKit 3 の enhanced form は応答の HTTP status が
	 * `fail` の値になり、ブラウザは 4xx/5xx の応答を console に「Failed to load resource」と出す。
	 * その action（URL がこの値を含むもの。例 `?/fetchEntries`）の読み込みの失敗だけを許す。アセットの 404 などは落とす。
	 */
	httpError?: string;
};

/**
 * 共通ナビの「メニュー」を開く（Sheet）。PC（≥ lg）はサイドに全部あってボタンが無いので、何もしない。
 * 閲覧画面は下の帯、入力画面は上のバーにある。
 */
const openNavMenu = async (page: Page) => {
	await waitForHydration(page);
	const button = page.getByRole('button', { name: 'メニュー', exact: true });
	if (!(await button.isVisible())) return;
	await button.click();
	await expect(page.getByRole('navigation', { name: 'メニュー' })).toBeVisible();
};

/** 下端で続きを読む一覧の「続きを読み込む」。 */
const loadMore = (page: Page) => page.getByRole('link', { name: '続きを読み込む' });

/**
 * 出走馬の行の騎手名をクリックして、まとめの Popover が見えるまで待つ。
 * 全体を撮るときに表示域を伸ばすと Popover が閉じてしまうので、先に表示域をページの高さまで伸ばしてから開く
 * （伸ばしたあとはスクロールが要らないので、画面の側は `stayAtTop` にする）。
 */
const clickJockeySummary = async (page: Page) => {
	await waitForHydration(page);
	const { width } = page.viewportSize()!;
	const height = await page.evaluate(() => document.documentElement.scrollHeight);
	await page.setViewportSize({ width, height });
	await page.getByRole('button', { name: JOCKEYS.main }).first().click();
	await expect(page.getByRole('dialog')).toContainText(JOCKEYS.mainSummary);
};

/**
 * hover できない端末（スマホ・タブレット）で、騎手名をタップしてまとめの Popover を開く。
 * 騎手名はまとめがあれば button になる。画面の側は `touch` にする。
 * 全体を撮るときに表示域を伸ばすと Popover が閉じてしまうので、先に表示域をページの高さまで伸ばしてから開く
 * （伸ばしたあとはスクロールが要らないので、画面の側は `stayAtTop` にする）。
 */
const tapJockeySummary = async (page: Page) => {
	await waitForHydration(page);
	const { width } = page.viewportSize()!;
	const height = await page.evaluate(() => document.documentElement.scrollHeight);
	await page.setViewportSize({ width, height });
	await page.getByRole('button', { name: JOCKEYS.main }).first().tap();
	await expect(page.getByRole('dialog')).toContainText(JOCKEYS.mainSummary);
};

/**
 * 出走馬の行の馬名をクリック（`how: 'tap'` ならタップ）して、基本情報の Popover が見えるまで待つ。
 * 全体を撮るときに表示域を伸ばすと Popover が閉じてしまうので、先に表示域をページの高さまで伸ばしてから開く
 * （伸ばしたあとはスクロールが要らないので、画面の側は `stayAtTop` にする）。
 * `tap` を使う画面は `touch` にする。
 */
const openHorseProfile =
	(name: string, father: string, how: 'click' | 'tap') => async (page: Page) => {
		await waitForHydration(page);
		const { width } = page.viewportSize()!;
		const height = await page.evaluate(() => document.documentElement.scrollHeight);
		await page.setViewportSize({ width, height });
		const button = page.getByRole('button', { name, exact: true });
		if (how === 'tap') await button.tap();
		else await button.click();
		await expect(page.getByRole('dialog')).toContainText(father);
	};

/**
 * 馬名の下の行のメモのアイコン（名前は「{馬名}のメモ」）を押して、メモ（本文）の Popover を開く。
 * `openHorseProfile` と同じく、全体が見えるよう表示域を伸ばしてから押す。`tap` は `touch` の画面で使う。
 */
const openHorseMemo =
	(name: string, bodyHead: string, how: 'click' | 'tap') => async (page: Page) => {
		await waitForHydration(page);
		const { width } = page.viewportSize()!;
		const height = await page.evaluate(() => document.documentElement.scrollHeight);
		await page.setViewportSize({ width, height });
		const button = page.getByRole('button', { name: `${name}のメモ`, exact: true });
		if (how === 'tap') await button.tap();
		else await button.click();
		await expect(page.getByRole('dialog', { name: `${name}のメモ` })).toContainText(bodyHead);
	};

/** 幅が md（768px）以上のときだけ「馬柱を表示」を押す（スマホは押せない＝帯が出ないことを撮る）。 */
async function pressPastRunsToggle(page: Page) {
	await waitForHydration(page);
	if (page.viewportSize()!.width >= 768) {
		await page.getByRole('button', { name: '馬柱を表示' }).click();
		await page
			.getByRole('list', { name: /の馬柱（直近5走）/ })
			.first()
			.waitFor();
	}
}

/**
 * 見出しの info アイコンの説明を開く。全体を撮るときに表示域を伸ばすと Popover が閉じてしまうので、
 * 先に表示域をページの高さまで伸ばしてから開く（伸ばしたあとはスクロールが要らないので、画面の側は `stayAtTop` にする）。
 * `touch` の画面ではタップ、それ以外はマウスの hover で開く。
 */
const openInfoTip = (name: string, how: 'hover' | 'tap') => async (page: Page) => {
	await waitForHydration(page);
	const { width } = page.viewportSize()!;
	const height = await page.evaluate(() => document.documentElement.scrollHeight);
	await page.setViewportSize({ width, height });
	const button = page.getByRole('button', { name });
	if (how === 'tap') await button.tap();
	else await button.hover();
	await expect(page.getByRole('dialog')).toBeVisible();
};

export const SCREENS: Screen[] = [
	{
		// マウスで「推しの出走予定」の info アイコンに乗せて、説明が浮かんだところ。
		name: 'dashboard-info-tip',
		path: '/',
		auth: true,
		prepare: openInfoTip('推しの出走予定の説明', 'hover'),
		stayAtTop: true
	},
	{
		// hover できない端末で、「レースの見立て」の info アイコンをタップして説明が開いたところ。
		name: 'race-preview-info-tip-tap',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: openInfoTip('レースの見立ての説明', 'tap'),
		stayAtTop: true,
		touch: true
	},
	{
		// 騎手の画面で「騎手のメモ」の info アイコンに乗せて、メモがどこに出るかの説明が浮かんだところ。
		name: 'jockey-memo-info-tip',
		path: `/jockeys/${encodeURIComponent(JOCKEYS.main)}`,
		auth: true,
		prepare: openInfoTip('騎手のメモの説明', 'hover'),
		stayAtTop: true
	},
	{ name: 'webmcp-guide', path: '/help/webmcp', auth: true },
	// MCP（Claude・ChatGPT のプラグイン）の登録の案内。
	{ name: 'mcp-guide', path: '/help/mcp', auth: true },
	{
		name: 'webmcp-guide-supported',
		path: '/help/webmcp',
		auth: true,
		prepare: async (page) => {
			await mockPredictionTools(page);
			await page.reload();
			await waitForHydration(page);
			await expect(
				page.getByText('このブラウザには、uma-memoが使うWebMCPの対応APIがあります。')
			).toBeVisible();
		}
	},
	{
		// 紹介ページのキャプチャは loading="lazy" なので、下まで送って全部の読み込みを待つ
		// （待たないと、画面の外にあった画像が空の枠のまま写る）。
		name: 'landing',
		path: '/',
		auth: false,
		prepare: async (page) => {
			for (const img of await page.locator('main img').all()) {
				await img.scrollIntoViewIfNeeded();
				await expect.poll(() => img.evaluate((el: HTMLImageElement) => el.complete)).toBe(true);
			}
		}
	},
	{ name: 'login', path: '/login', auth: false },
	{ name: 'login-suspended', path: '/login?error=suspended', auth: false },
	{ name: 'login-account-conflict', path: '/login?error=account_conflict', auth: false },
	{ name: 'privacy', path: '/privacy', auth: false },
	{ name: 'terms', path: '/terms', auth: false },
	// Muse の参加（25ch 方式）。ログインの有無で同じに見えることを並べて確かめる。
	{ name: 'muse-join', path: '/muse/join', auth: false },
	{ name: 'muse-join-signed-in', path: '/muse/join', auth: true },
	{
		// 発行のあと。トークンは見本の文字列に置き換える（本物を発行せず、毎回同じ画像にする）。
		name: 'muse-join-issued',
		path: '/muse/join',
		auth: false,
		prepare: async (page) => {
			await waitForHydration(page);
			await succeedAction(page, '/muse/join', {
				issued: true,
				token: 'uma_muse_sample2345sample2345sample2345sample2345sample2345sa'
			});
			await page.getByRole('button', { name: '参加トークンを発行する' }).click();
			await page.getByRole('heading', { name: '参加トークンを発行しました' }).waitFor();
		}
	},
	{
		name: 'muse-join-issue-limit',
		path: '/muse/join',
		auth: false,
		prepare: async (page) => {
			await waitForHydration(page);
			await failNextAction(page, '/muse/join', {
				issueError: 'いまは発行が混み合っています。1時間ほどおいてからもう一度試してください。'
			});
			await page.getByRole('button', { name: '参加トークンを発行する' }).click();
			await page.getByRole('alert').waitFor();
		}
	},
	{
		name: 'muse-join-issue-limit-source',
		path: '/muse/join',
		auth: false,
		prepare: async (page) => {
			await waitForHydration(page);
			await failNextAction(page, '/muse/join', {
				issueError:
					'この接続元からの発行は1時間に5回までです。発行済みのトークンがあればそれを使うか、1時間ほどおいてからもう一度試してください。'
			});
			await page.getByRole('button', { name: '参加トークンを発行する' }).click();
			await page.getByRole('alert').waitFor();
		}
	},
	{
		name: 'muse-join-revoked-issued',
		path: '/muse/join',
		auth: false,
		prepare: async (page) => {
			await waitForHydration(page);
			const sample = 'uma_muse_sample2345sample2345sample2345sample2345sample2345sa';
			await succeedAction(page, '/muse/join', { issued: true, token: sample }, 1);
			await page.getByRole('button', { name: '参加トークンを発行する' }).click();
			await page.locator('#issued-token').waitFor();
			await succeedAction(page, '/muse/join', { revoked: true });
			await page.getByLabel('失効する参加トークン').fill(sample);
			await page.getByLabel(/このトークンを失効し/).check();
			await page.getByRole('button', { name: '失効する' }).click();
			await page.getByText('ステップ1から新しいトークンを発行できます。').waitFor();
		}
	},
	{
		name: 'muse-join-revoked',
		path: '/muse/join',
		auth: false,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.getByLabel('失効する参加トークン')
				.fill('uma_muse_sample2345sample2345sample2345sample2345sample2345sa');
			await succeedAction(page, '/muse/join', { revoked: true });
			await page.getByLabel(/このトークンを失効し/).check();
			await page.getByRole('button', { name: '失効する' }).click();
			await page.getByRole('status').waitFor();
		}
	},
	{ name: 'dashboard', path: '/', auth: true },
	// 推しがまだいないとき（seed の admin には推しもメモも無い）。推しの出走予定の枠に案内が出る。
	{ name: 'dashboard-no-favorites', path: '/', auth: true, as: 'admin' },
	{
		// 最近のメモはページの末尾にある。一番下のメモの `⋯` を開いて、はみ出さないかを見る。
		name: 'dashboard-note-menu',
		path: '/',
		auth: true,
		prepare: async (page) => {
			await page
				.getByRole('region', { name: '最近のメモ' })
				.locator('li')
				.last()
				.getByTitle('メモの操作')
				.click();
		}
	},
	{ name: 'this-week', path: '/this-week', auth: true },
	// 共通ナビのメニュー（390px では下の帯から開いた Sheet。PC ではサイドがあるので開かない）。
	{ name: 'nav-menu', path: '/', auth: true, stayAtTop: true, prepare: openNavMenu },
	// ふりかえり待ちの一覧。既定は最新の週。古い週（50日前の宿題）・書き終えた／不正な週・メモが無い人も撮る。
	{ name: 'awaiting-review', path: '/awaiting-review', auth: true },
	{
		// 古い宿題が入っている週の行を押して開く。週は日によって変わるので、行を探す。
		name: 'awaiting-review-old',
		path: '/awaiting-review',
		auth: true,
		prepare: async (page) => {
			const week = page.locator('details', {
				has: page.getByRole('link', {
					name: new RegExp(AWAITING_RACES.old.name),
					includeHidden: true
				})
			});
			if ((await week.getAttribute('open')) === null) await week.locator('summary').click();
			await expect(week.getByText(AWAITING_RACES.old.name)).toBeVisible();
		}
	},
	{ name: 'awaiting-review-empty', path: '/awaiting-review', auth: true, as: 'admin' },
	{ name: 'awaiting-review-missing-week', path: '/awaiting-review?week=2000-01-03', auth: true },
	// 管理画面。これから2週間のレース（seed では今日の2レース）と、出走馬を取得するボタンが並ぶ。
	// E2E では GitHub のトークンを渡していないので、ボタンは押せない状態で出る。
	{ name: 'admin', path: '/settings/admin', auth: true, as: 'admin' },
	{
		name: 'admin-users-page2',
		path: '/settings/admin?type=human&beforeAt=9999999999&beforeId=zzzzzzzzzzzzzzzzzzzzzzzzzz',
		auth: true,
		as: 'admin'
	},
	{ name: 'admin-users-muse', path: '/settings/admin?type=muse', auth: true, as: 'admin' },
	{
		// 取得を断られた状態。結果は押した行の下に出る（トークンが無いので、押せないボタンを外して送る）。
		name: 'admin-fetch-refused',
		path: '/settings/admin',
		auth: true,
		as: 'admin',
		httpError: '?/fetchEntries',
		prepare: async (page) => {
			// use:enhance の送信にする（素の送信だと 503 のページへ遷移し、console にエラーが出る）
			await waitForHydration(page);
			const button = page.getByRole('button', { name: /出走馬を取得する$/ }).first();
			await button.evaluate((b) => b.removeAttribute('disabled'));
			await button.click();
			await page.getByRole('alert').waitFor();
		}
	},
	{ name: 'races', path: '/races', auth: true, stayAtTop: true },
	// 既定（今年の重賞）を外した全件。条件戦・先の年のレースも並ぶ。
	// 100件を超えるので、下端に「続きを読み込む」が出る。
	{ name: 'races-all', path: '/races?year=', auth: true, stayAtTop: true },
	{ name: 'race-review', path: `/races/${REVIEW_RACE_ID}`, auth: true },
	// 出走馬の編集（管理者）。取消の行があり、着順の右に「状態」の選択が出る。
	{ name: 'race-entries-edit', path: `/races/${REVIEW_RACE_ID}/entries`, auth: true, as: 'admin' },
	// 馬場・天候・頭数が入っているレース。見出しは条件（2行目）の下に「馬場：稍重 / 天候：曇」の3行目が出る。
	{ name: 'race-review-going', path: `/races/${PAST_RUN_RACE_ID}`, auth: true },
	{
		// 騎手名をクリックして、自分のまとめ（本文と札）が開いたところ。
		name: 'race-review-jockey-summary',
		path: `/races/${REVIEW_RACE_ID}`,
		auth: true,
		prepare: clickJockeySummary,
		stayAtTop: true
	},
	{
		// hover できない端末で、ふりかえり画面の騎手名をタップしてまとめが開いたところ。
		name: 'race-review-jockey-summary-tap',
		path: `/races/${REVIEW_RACE_ID}`,
		auth: true,
		prepare: tapJockeySummary,
		stayAtTop: true,
		touch: true
	},
	{
		// 馬名をクリックして、基本情報（父・母・母父・所属・調教師）が開いたところ。
		name: 'race-review-horse-profile',
		path: `/races/${REVIEW_RACE_ID}`,
		auth: true,
		prepare: openHorseProfile('E2Eテストホース', 'E2Eチチウマ', 'click'),
		stayAtTop: true
	},
	{
		// ふりかえりで、馬名の下の行（メモのアイコンと、このレースに合う札）。アイコンを押してメモを開いたところ。
		name: 'race-review-horse-trait',
		path: `/races/${MARKS_RACE_ID}`,
		auth: true,
		prepare: openHorseMemo('アナウマスペシャル', TRAIT_ONLY_BODY_HEAD, 'click'),
		stayAtTop: true
	},
	{
		// ふりかえりで、詳細情報（直近5走）を開いたところ。長いレース名の過去走が1行で全部出るか（#218）を見る。
		name: 'race-review-details',
		path: '/races/01JE2ERACESAMECOND0000000',
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.locator('main li[id^="entry-"]', { hasText: 'E2Eプレビューホース' })
				.locator('summary', { hasText: '詳細情報（メモ・直近5走）' })
				.click();
		}
	},
	{
		name: 'race-review-past-runs-strip',
		path: `/races/${PAST_RUN_RACE_ID}`,
		auth: true,
		prepare: pressPastRunsToggle
	},
	// 走破タイムがレコード（JRA の結果で「レコード」と書かれた1着）の馬。出走馬の行の走りの数字のタイムが黒地に白文字で出る。
	{ name: 'race-review-record', path: '/races/01JE2ERACERECORD0000000000', auth: true },
	{ name: 'race-review-bracket', path: `/races/${BRACKET_RACE_ID}`, auth: true },
	// 6つの印を全部並べたところ。印の色を変えたら、ここで背景から浮くか・互いに見分けられるかを見る。
	{ name: 'race-review-marks', path: `/races/${MARKS_RACE_ID}`, auth: true },
	// 展開の予想を置いていないレース。実際の展開（4角・ゴール前）だけが出る。
	{ name: 'race-review-actual-flow', path: `/races/${ACTUAL_FLOW_RACE_ID}`, auth: true },
	{
		// 着差の入っていないレースで実際の展開を開いたところ（ゴール前は着順で1列ずつ。4角は順位の抜けを詰める）。
		name: 'race-review-actual-flow-open',
		path: `/races/${ACTUAL_FLOW_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await page.locator('details summary', { hasText: '実際の展開' }).click();
		}
	},
	// 18頭立て。4角は同じ順位の馬を1列に、ゴール前は着差の累積でマスに置く。
	{ name: 'race-review-actual-flow-18', path: `/races/${ACTUAL_FLOW_18_RACE_ID}`, auth: true },
	{
		// 実際の展開を開いたところ（4段の盤面に、4角は順位の列ごと・ゴール前は着差で積む）。
		name: 'race-review-actual-flow-18-open',
		path: `/races/${ACTUAL_FLOW_18_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await page.locator('details summary', { hasText: '実際の展開' }).click();
		}
	},
	{
		// 実際の展開が出ない（出走馬がそろっていない）レースでラップを開いたところ。
		name: 'race-review-laps-open-no-flow',
		path: `/races/${BRACKET_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await page.locator('details summary', { hasText: 'ラップ' }).click();
		}
	},
	{
		// ラップを開いたところ（前半3F・後半3Fを塗った折れ線と区間タイム）。
		name: 'race-review-laps-open',
		path: `/races/${MARKS_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await page.locator('details summary', { hasText: 'ラップ' }).click();
		}
	},
	{
		// 予想ありのレースで実際の展開を開いたところ（盤面の下に予想の隊列）。
		name: 'race-review-actual-flow-marks-open',
		path: `/races/${MARKS_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await page.locator('details summary', { hasText: '実際の展開' }).click();
		}
	},
	{
		// ふりかえりを書きかけたところ。未保存の件数と保存ボタンが下に貼り付く（書くまでは出ない）。
		name: 'race-review-unsaved',
		path: `/races/${REVIEW_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.locator('textarea[name="raceNoteBody"]').fill('前半緩くて上がり勝負。');
		}
	},
	{
		// 保存したところ。知らせはトーストで下に出て、保存ボタンは消える。
		// **保存は本当には送らない**（seed が書き換わり、ほかの画面の写りが変わる）。
		// action の応答だけを差し替える。data は devalue で `{ savedAt: 0 }`。
		// 知らせの件数は応答ではなく画面の側で数える（変えたのはレースのメモ1つ＝1 件）。
		name: 'race-review-saved',
		path: `/races/${REVIEW_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.route(
				(url) => url.pathname === `/races/${REVIEW_RACE_ID}`,
				(route) =>
					route.request().method() === 'POST'
						? route.fulfill({
								contentType: 'application/json',
								body: JSON.stringify({
									type: 'success',
									status: 200,
									data: JSON.stringify([{ savedAt: 1 }, 0])
								})
							})
						: route.fallback()
			);
			await page.locator('textarea[name="raceNoteBody"]').fill('前半緩くて上がり勝負。');
			await page.getByRole('button', { name: 'まとめて保存' }).click();
			await page.locator('[data-sonner-toast]').waitFor();
		}
	},
	{
		// 今回の条件（乗り替わり・騎手変更・斤量の増減・欠けは出さない・比べない）と、着用した馬の馬名の右の B の6頭。
		name: 'race-preview-conditions',
		path: `/races/${CONDITIONS_RACE_ID}/preview`,
		auth: true
	},
	{
		// 馬柱の帯を出したところ（PC・タブレット）。前走で着用した馬（E2Eオナジ）のマスに B の札が付く。
		name: 'race-preview-conditions-strip',
		path: `/races/${CONDITIONS_RACE_ID}/preview`,
		auth: true,
		prepare: pressPastRunsToggle
	},
	{
		// 前走でブリンカーを着けていた馬（E2Eオナジ）の直近5走。着用した走の騎手の隣に B の札が付く。
		name: 'race-preview-conditions-past',
		path: `/races/${CONDITIONS_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.locator('main li[id^="entry-"]', { hasText: 'E2Eオナジ' })
				.locator('summary', { hasText: '詳細情報（メモ・直近5走）' })
				.click();
		}
	},
	{ name: 'race-preview-marks', path: `/races/${MARKS_RACE_ID}/preview`, auth: true },
	{
		// 4番（保存済みは △）と印の無い7番に ✓（候補）を選んだところ。保存はしない。「付けた印」で ✓ が
		// ☆ と × の間に馬番の順で2頭並び、teal の札がほかの印と同じ大きさ・間隔で揃うかを見る。
		name: 'race-preview-marks-candidate',
		path: `/races/${MARKS_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const marks = page.getByRole('radiogroup', { name: /予想印/ });
			await marks.nth(3).locator('input[value="✓"] + span').click();
			await marks.nth(6).locator('input[value="✓"] + span').click();
		}
	},
	{
		// 人気順に並べ替えたところ（同じ2人気は馬番の順、取消で人気の無い馬は最後）。
		name: 'race-preview-popularity',
		path: `/races/${MARKS_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.getByRole('group', { name: '並び順' })
				.getByRole('button', { name: '人気順' })
				.click();
		}
	},
	{
		// 展開の予想を開き、4コーナーの盤面で置いた馬を1頭選んだところ（入れ替え・外すの操作が出る）。
		name: 'race-preview-flow',
		path: `/races/${MARKS_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const flow = page.locator('details', { hasText: '展開の予想' });
			await flow.locator('summary').click();
			await flow.getByRole('tab', { name: /4コーナー/ }).click();
			await flow.getByRole('button', { name: /^2番 E2Eタイコウ（/ }).click();
		}
	},
	{
		// 進行方向の三角の隣のマスにフォーカスの輪が欠けずに出るか。コマ（前から2列目・中の⑤）のすぐ進行方向側の空きマス
		// （先頭・中）に、クリックでフォーカスしてから矢印キーで動かして focus-visible にする。
		name: 'race-preview-flow-focus',
		path: `/races/${MARKS_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const flow = page.locator('details', { hasText: '展開の予想' });
			await flow.locator('summary').click();
			await flow.getByRole('tab', { name: /4コーナー/ }).click();
			const board = flow.getByRole('group', { name: /^4コーナーの隊列/ });
			// 前から2列目・中の⑤をクリックで選び（フォーカスが乗る）、先頭・中の空きマスへ矢印キーで動かす。
			// 先頭が左右どちらに描かれるかはレースの向きで決まるので、2つのマスの位置から押す矢印を決める。
			const horse = board.getByRole('button', { name: /^5番 アナウマスペシャル（/ });
			const front = board.getByRole('button', { name: '先頭・中（空き）' });
			await horse.click();
			const [from, to] = [await horse.boundingBox(), await front.boundingBox()];
			await page.keyboard.press(to!.x < from!.x ? 'ArrowLeft' : 'ArrowRight');
		}
	},
	// 18頭・枠順前。畳んだ行が折り返して収まるか（馬番が無いので頭2文字が並ぶ）。
	{ name: 'race-preview-flow-crowd', path: `/races/${FLOW_CROWD_RACE_ID}/preview`, auth: true },
	{
		// 同じレースで4コーナーを開いたところ。枠の色が無い灰色のコマに頭2文字。
		name: 'race-preview-flow-crowd-open',
		path: `/races/${FLOW_CROWD_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const flow = page.locator('details', { hasText: '展開の予想' });
			await flow.locator('summary').click();
			await flow.getByRole('tab', { name: /4コーナー/ }).click();
		}
	},
	{
		// 予想まとめで展開を開いたところ（既定は畳む）。
		name: 'race-summary-flow-open',
		path: `/races/${MARKS_RACE_ID}/summary`,
		auth: true,
		prepare: async (page) => {
			await page.locator('details summary', { hasText: '展開の予想' }).click();
		}
	},
	{
		// 出走馬を置く前。全頭が「まだ置いていない馬」に並ぶ。
		name: 'race-preview-flow-empty',
		path: `/races/${FLOW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await page.locator('details summary', { hasText: '展開の予想' }).click();
		}
	},
	{
		// ふりかえりの「開催前の見立て」で、展開の予想を開いたところ。
		name: 'race-review-flow-open',
		path: `/races/${MARKS_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await page.locator('details summary', { hasText: '展開の予想' }).click();
		}
	},

	{
		name: 'race-preview-details',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.locator('main li[id^="entry-"]', { hasText: 'E2Eプレビューホース' })
				.locator('summary', { hasText: '詳細情報（メモ・直近5走）' })
				.click();
		}
	},
	{
		// 馬柱の帯（PC・タブレットだけ）をトグルで出したところ。スマホはトグルが出ない（押せない＝出ないことの確認）。
		name: 'race-preview-past-runs-strip',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: pressPastRunsToggle
	},
	{
		name: 'race-preview-information',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
		}
	},
	{
		// 狭いスマホで長文を入力した行。seed は変更せず、入力欄だけを埋める。
		name: 'race-preview-narrow-long-note',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			if (page.viewportSize()!.width < 600) {
				await page.setViewportSize({ width: 320, height: 844 });
			}
			await page.getByRole('button', { name: /出走前メモを書き直す/ }).click();
			const input = page.locator('textarea[name^="body."]').first();
			await input.fill(
				'道中の位置取りと直線の進路を確認。次走は展開と馬場を見て判断する。\n'.repeat(40)
			);
			await input.evaluate((element) => (element.scrollTop = 0));
		}
	},
	{
		name: 'race-review-editing',
		path: `/races/${BRACKET_RACE_ID}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.locator('form li[id^="entry-"]', { hasText: 'E2Eソトワク' })
				.getByRole('button', { name: /ふりかえりメモ/, expanded: false })
				.click();
		}
	},
	{
		name: 'race-review-information',
		path: `/races/${TREND_RACE.raceId}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
		}
	},
	{ name: 'race-preview', path: `/races/${PREVIEW_RACE_ID}/preview`, auth: true },
	{
		// 馬名をクリックして、基本情報が開いたところ。
		name: 'race-preview-horse-profile',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: openHorseProfile('E2Eプレビューホース', 'E2Eプレビューチチ', 'click'),
		stayAtTop: true
	},
	{
		// hover できない端末で、馬名をタップして基本情報が開いたところ。
		name: 'race-preview-horse-profile-tap',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: openHorseProfile('E2Eプレビューホース', 'E2Eプレビューチチ', 'tap'),
		stayAtTop: true,
		touch: true
	},
	{
		// 馬名の下の行のメモのアイコンを押して、メモ（本文と札）が開いたところ。基本情報は馬名を押したときの別の枠。
		name: 'race-preview-horse-trait',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: openHorseMemo('E2Eプレビューホース', '東京の長い直線向き。', 'click'),
		stayAtTop: true
	},
	{
		// 基本情報の無い馬でも、メモがあればアイコンが出る。長い本文は枠の中でスクロール。スマホではタップで開く。
		name: 'race-preview-horse-trait-only',
		path: `/races/${MARKS_RACE_ID}/preview`,
		auth: true,
		prepare: openHorseMemo('アナウマスペシャル', TRAIT_ONLY_BODY_HEAD, 'tap'),
		stayAtTop: true,
		touch: true
	},
	{
		// 馬名の下の1行（メモのアイコン・このレースに合う札・前回の札）が見える一覧。閉じたまま撮る。
		name: 'race-preview-horse-memo-row',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		stayAtTop: true
	},
	{
		// 18頭の一覧に、メモのある行（アイコン・合う札だけの行・メモだけの行）が混ざる。無い行は高さが変わらないこと。
		name: 'race-preview-horse-trait-crowd',
		path: `/races/${FLOW_CROWD_RACE_ID}/preview`,
		auth: true
	},
	{
		// 騎手名をクリックして、自分のまとめ（本文と札）が開いたところ。
		name: 'race-preview-jockey-summary',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: clickJockeySummary,
		stayAtTop: true
	},
	{
		// hover できない端末で、騎手名をタップしてまとめが開いたところ。
		name: 'race-preview-jockey-summary-tap',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: tapJockeySummary,
		stayAtTop: true,
		touch: true
	},
	{
		// スマホではコースを畳んである。開いた状態（広い画面は開いたままなので、そのまま撮る）。
		name: 'race-preview-course-open',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
			const summary = page.locator('details summary', { hasText: 'コース' });
			if (await summary.isVisible()) await summary.click();
		}
	},
	{
		// 出走馬がまだいない（印が付けられない）レース。コースだけが全幅で出る。
		name: 'race-preview-no-entries',
		path: `/races/${EMPTY_RACE_ID}/preview`,
		auth: true
	},
	{
		// 中山の芝1200m。外回りの形（2コーナーから外へ分かれる）と、下って最後に上る高低断面。
		name: 'race-preview-course-sprint',
		path: `/races/${SPRINT_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
			const summary = page.locator('details summary', { hasText: 'コース' });
			if (await summary.isVisible()) await summary.click();
		}
	},
	{
		// 東京の芝1600m。向正面を延ばした引き込み線から出て、ゴールまで走る線。
		name: 'race-preview-course-tokyo-mile',
		path: `/races/${TOKYO_MILE_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
			const summary = page.locator('details summary', { hasText: 'コース' });
			if (await summary.isVisible()) await summary.click();
		}
	},
	{
		// 東京のダート1600m。芝の内側に沿うダートの帯と、ダートの上の道すじ。
		name: 'race-preview-course-tokyo-dirt',
		path: `/races/${TOKYO_DIRT_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
			const summary = page.locator('details summary', { hasText: 'コース' });
			if (await summary.isVisible()) await summary.click();
		}
	},
	{
		// 開催済みのレース。見出しの右端の ⋯ のメニューに「ふりかえりを書く」が入る（ふりかえりの見出しと並びをそろえてある）。
		name: 'race-preview-past',
		path: `/races/${PAST_EMPTY_RACE_ID}/preview`,
		auth: true
	},
	{
		// 見出し右端の ⋯ を押して、メニューを開いたところ。
		name: 'race-preview-past-menu',
		path: `/races/${PAST_EMPTY_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('button', { name: 'レースのメニュー' }).click();
			await expect(page.getByRole('menu')).toBeVisible();
		}
	},
	// 入力画面のメニュー。下の帯が無く、上のバーの「メニュー」から開く。先頭に「よく使う」が足される。
	{
		name: 'race-preview-nav-menu',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		stayAtTop: true,
		prepare: openNavMenu
	},
	{
		name: 'race-preview-editing',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('button', { name: /出走前メモを書き直す/ }).click();
		}
	},
	{
		// 「＋ 出走前メモ」を押して、その場で書いているところ。入力欄の上に見出し（⌃）が出る。
		name: 'race-preview-editing-inline',
		path: `/races/${COUNT_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const row = page.locator('li[id^="entry-"]', { hasText: 'E2Eコレカラ' });
			await row.getByRole('button', { name: /＋ 出走前メモ/ }).click();
			await row.locator('textarea').fill('距離短縮で前に行けそう。');
		}
	},
	{
		name: 'race-preview-ai-draft',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await mockPredictionTools(page);
			await page.reload();
			await waitForHydration(page);
			await expect.poll(() => page.evaluate(() => window.__predictionTools.size)).toBe(2);
			const entryId = await page.locator('textarea[name^="body."]').getAttribute('name');
			await page.getByRole('button', { name: /出走前メモを書き直す/ }).click();
			await applyPrediction(page, {
				race: { body: '前半から流れそう。差し中心。', pace: 'ハイ' },
				entries: [
					{
						entryId: entryId!.slice(5),
						mark: '◎',
						body: '前走不利。展開が向きそう。',
						tags: ['不利']
					}
				]
			});
			await expect(
				page.locator('[data-sonner-toaster][data-y-position="top"] [data-sonner-toast]')
			).toBeVisible();
		}
	},
	{
		// 見立てを書きかけたところ。未保存の件数と保存ボタンが下に貼り付く（書くまでは出ない）。
		name: 'race-preview-unsaved',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.locator('textarea[name="raceNoteBody"]').fill('開幕週で内有利になりそう。');
		}
	},
	{
		// 1頭に本文・札・印を付けたところ。欄は3つでも、未保存はメモ1つ＝「1 件」と数える。
		name: 'race-preview-unsaved-entry',
		path: `/races/${COUNT_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const row = page.locator('li[id^="entry-"]', { hasText: 'E2Eコレカラ' });
			await row.getByRole('button', { name: /＋ 出走前メモ/ }).click();
			await row.locator('textarea').fill('距離短縮で前に行けそう。');
			await row.getByText('次走買い', { exact: true }).click();
			await row.getByText('▲', { exact: true }).click();
		}
	},
	{
		// 保存に失敗したところ。文は押した保存ボタンの横に出て、ボタンと件数は残る。
		// 応答だけを差し替える（本当に長すぎる本文を打つと撮るのに時間がかかる）。
		// data は devalue で `{ message: 'レースの見立てが長すぎます。10,000文字以内にしてください。短くしてから、もう一度保存してください。' }`（schemas/note.ts の文）。
		name: 'race-preview-save-failed',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.route(
				(url) => url.pathname === `/races/${PREVIEW_RACE_ID}/preview`,
				(route) =>
					route.request().method() === 'POST'
						? route.fulfill({
								contentType: 'application/json',
								body: JSON.stringify({
									type: 'failure',
									status: 400,
									data: JSON.stringify([
										{ message: 1 },
										'レースの見立てが長すぎます。10,000文字以内にしてください。短くしてから、もう一度保存してください。'
									])
								})
							})
						: route.fallback()
			);
			await page.locator('textarea[name="raceNoteBody"]').fill('開幕週で内有利になりそう。');
			await page.getByRole('button', { name: '出走前メモを保存' }).click();
			await page.getByRole('alert').waitFor();
		}
	},
	{
		// 印を ☆（穴）に付け替えたところ。保存はしない。行は開かずに選べる。
		// 選んだ ☆ の色（violet）がほかの印と見分けられるか、見出しの印と「付けた印」が保存済みの ◎ ではなく選んだ ☆ に追従するかを見る。
		name: 'race-preview-mark-star',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const marks = page.getByRole('radiogroup', { name: /予想印/ }).first();
			await marks.getByText('☆', { exact: true }).click();
		}
	},
	{
		// 印を ✓（候補）に付け替えたところ。保存はしない。見出しにも一覧の上の「付けた印」にも
		// teal の ✓ で ☆ と × の間に出る（保存済みの ◎ から ✓ に変えたその馬が ◎ の並びから候補の並びへ移る）。
		name: 'race-preview-mark-candidate',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const marks = page.getByRole('radiogroup', { name: /予想印/ }).first();
			await marks.locator('input[value="✓"] + span').click();
		}
	},
	{
		// 「次走消し」の札（slate-700）と、保存ボタンのテーマカラー（紺）が並んだところ。
		// 色が近いので、見分けがつくかを人が見る（docs/design-system.md 2-4）。
		name: 'race-preview-editing-drop',
		path: `/races/${PREVIEW_RACE_ID}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('button', { name: /出走前メモを書き直す/ }).click();
			await page.getByRole('group', { name: 'メモの札' }).getByText('次走消し').click();
		}
	},
	// 推しはいるが出走予定が0件のダッシュボード。「出走予定はまだありません」と「推しの馬をすべて見る」。
	{ name: 'dashboard-idle-favorites', path: '/', auth: true, as: 'no-words' },
	{ name: 'horses', path: '/horses', auth: true, stayAtTop: true },
	// 続きを読み込んだあと。2ページ目の馬が足され、下端のボタンは消える。
	{
		name: 'horses-loaded',
		path: '/horses',
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await loadMore(page).click();
			await expect(loadMore(page)).toHaveCount(0);
		}
	},
	// 推し馬のみ。各行の右に塗った星（押すと推しから外す）。馬名の検索と併用できる。
	{ name: 'horses-favorites', path: '/horses?favorite=1', auth: true, stayAtTop: true },
	// 推しが0頭（admin）。案内と「すべての馬を見る」。
	{
		name: 'horses-favorites-empty',
		path: '/horses?favorite=1',
		auth: true,
		as: 'admin',
		stayAtTop: true
	},
	// 推し馬のみ + 当たらない検索語。「検索条件を外す」。
	{
		name: 'horses-favorites-no-match',
		path: `/horses?favorite=1&q=${encodeURIComponent('E2E存在しない馬')}`,
		auth: true,
		stayAtTop: true
	},
	{
		// 星を押したが外せなかったところ。行は残り、行の下に失敗の文が出る。
		name: 'horse-favorite-error',
		path: '/horses?favorite=1',
		auth: true,
		stayAtTop: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await failNextAction(page, '/horses', {
				horseId: HORSE_ID,
				message: '推しから外せませんでした。'
			});
			// 外す専用の馬（E2Eハズシ）は E2E が実際に外すので、押すのは外されない馬にする。
			await page.getByRole('button', { name: 'E2Eテストホースを推しから外す' }).click();
			await page.getByRole('alert').waitFor();
		}
	},
	// 推しの馬。名前の右に黄色く塗った★（押すと推しから外す）。
	{ name: 'horse-timeline', path: `/horses/${HORSE_ID}`, auth: true },
	// 牝馬・栗東。札の色がピンクと橙。
	{ name: 'horse-profile-filly', path: `/horses/${FILLY_HORSE_ID}`, auth: true },
	// 書いたメモ。頭の下に本文と札が読む形で出て、下に「書き直す」。
	{ name: 'horse-trait', path: `/horses/${TRAIT_HORSE_ID}`, auth: true },
	// メモの無い馬。「＋ メモを書く」の1行だけ（空の枠も説明も出さない）。
	{ name: 'horse-trait-empty', path: `/horses/${FILLY_HORSE_ID}`, auth: true },
	{
		// メモの「書き直す」を開いたところ（本文の入力欄・札の選択・空にすると消える旨・保存ボタン）。
		name: 'horse-trait-editing',
		path: `/horses/${TRAIT_HORSE_ID}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByText('書き直す', { exact: true }).click();
			await expect(page.getByLabel('メモの本文', { exact: true })).toBeVisible();
		}
	},
	// 推しでない馬。黄色の輪郭だけの☆（押すと推しにする）。
	{ name: 'horse-not-favorite', path: `/horses/${TOGGLE_FAVORITE_HORSE_ID}`, auth: true },
	{
		// 共有と削除は `⋯` に畳んである。共有中の近況メモのメニューを開いた状態。
		name: 'horse-timeline-note-menu',
		path: `/horses/${HORSE_ID}`,
		auth: true,
		prepare: async (page) => {
			await page
				.locator('main ol > li', { hasText: '直線で外に出してから一完歩が速い。' })
				.getByTitle('メモの操作')
				.click();
		}
	},
	{
		name: 'horse-timeline-delete-confirm',
		path: `/horses/${HORSE_ID}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const row = page
				.locator('main ol > li')
				.filter({ has: page.getByText('この近況メモを削除', { exact: true }) })
				.first();
			await row.getByTitle('メモの操作').click();
			await row.getByText('この近況メモを削除', { exact: true }).click();
		}
	},
	// 騎手の一覧。騎乗の多い順に、自分が付けた札と一緒に並ぶ。上に「札で絞る」。
	{ name: 'jockeys', path: '/jockeys', auth: true },
	// 札で絞ったところ（選んだ札に ✓）。
	{ name: 'jockeys-tag', path: `/jockeys?tag=${encodeURIComponent('中山巧者')}`, auth: true },
	// 騎手の画面。まとめ（本文と札）と、騎乗ごとの自分のメモ。
	{ name: 'jockey-timeline', path: `/jockeys/${encodeURIComponent(JOCKEYS.main)}`, auth: true },
	// メモのある騎乗だけに絞ったところ。
	{
		name: 'jockey-timeline-noted',
		path: `/jockeys/${encodeURIComponent(JOCKEYS.main)}?notes=1`,
		auth: true
	},
	{
		// まとめを書き直しているところ。札は系統ごとに段になって並ぶ。
		name: 'jockey-summary-editing',
		path: `/jockeys/${encodeURIComponent(JOCKEYS.main)}`,
		auth: true,
		prepare: async (page) => {
			// `<details bind:open>` は hydration で `open` を状態（閉じ）に書き戻す。先に開いても閉じて写る。
			await waitForHydration(page);
			await page.getByText('書き直す', { exact: true }).click();
			await expect(page.locator('main details')).toHaveJSProperty('open', true);
		}
	},
	// まとめがまだ無い騎手（1騎乗だけ）。
	{ name: 'jockey-no-summary', path: `/jockeys/${encodeURIComponent(JOCKEYS.rookie)}`, auth: true },
	// 重賞の一覧。今年の重賞が月ごとに並び、メモのある年の数と「傾向」の札が右に出る。
	{ name: 'graded-races', path: '/graded-races', auth: true },
	// 重賞の画面。傾向のメモと、年ごとの予想・ふりかえり・印（今年は開催予定、去年は別名のレース名、一昨年はメモなし）。
	{ name: 'graded-race', path: `/graded-races/${encodeURIComponent(GRADED_RACE.key)}`, auth: true },
	// 重賞の画面の「過去の好走馬」の空の state。今年のレースだけで、前年から10年の窓に結果が無い。
	{
		name: 'graded-race-placers-empty',
		path: `/graded-races/${encodeURIComponent(PROFILE_RACE.key)}`,
		auth: true
	},
	{
		// 過去の好走馬の、畳んだ観点（騎手・父・母父）と「1回だけ」を開いたところ。
		name: 'graded-race-placers-open',
		path: `/graded-races/${encodeURIComponent(GRADED_RACE.key)}`,
		auth: true,
		prepare: async (page) => {
			// hydration の前に開くと、開いた欄が閉じて写る。
			await waitForHydration(page);
			const section = page.getByRole('region', { name: /過去の好走馬/ });
			for (const summary of await section.locator('details > summary').all()) {
				const details = summary.locator('xpath=..');
				if (!(await details.evaluate((el: HTMLDetailsElement) => el.open))) await summary.click();
			}
			await expect(section.locator('details[open]')).toHaveCount(
				await section.locator('details').count()
			);
		}
	},
	{
		// 傾向を書いているところ。
		name: 'graded-race-trend-editing',
		path: `/graded-races/${encodeURIComponent(GRADED_RACE.key)}`,
		auth: true,
		prepare: async (page) => {
			// jockey-summary-editing と同じく、hydration の前に開くと閉じて写る。
			await waitForHydration(page);
			await page.getByText('＋ 傾向を書く').click();
			await expect(page.locator('main details').first()).toHaveJSProperty('open', true);
		}
	},
	{
		// 重賞のレース（今年）のレース情報タブ。傾向は書いていない（空の枠と案内）。ほかの年（去年はメモあり・一昨年はメモなし）が重賞のタイムラインに並ぶ。
		name: 'race-preview-information-graded',
		path: `/races/${GRADED_RACE.thisYearRaceId}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
		}
	},
	{
		// 重賞のレース（去年）のふりかえり画面のレース情報タブ。今年（開催予定）と一昨年が並び、去年の行は出ない。
		name: 'race-review-information-graded',
		path: `/races/${GRADED_RACE.lastYearRaceId}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
		}
	},
	{
		// 紹介の表にある重賞（今年の天皇賞（秋））のレース情報タブ。レースの条件と前哨戦（去年のオールカマーは勝ち馬つき）とコースの特徴が出る。
		name: 'race-preview-information-profile',
		path: `/races/${PROFILE_RACE.raceId}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('tab', { name: 'レース情報', exact: true }).click();
		}
	},
	// 傾向を書いた重賞のレース。予想画面は見立ての上、ふりかえり画面はレースのメモの上に、重賞の傾向が出る。
	{ name: 'race-preview-graded-trend', path: `/races/${TREND_RACE.raceId}/preview`, auth: true },
	{ name: 'race-review-graded-trend', path: `/races/${TREND_RACE.raceId}`, auth: true },
	{
		// レース名（見出し）を押して、メニューを開いたところ。⋯ と同じメニューが開く。
		name: 'race-review-graded-trend-menu',
		path: `/races/${TREND_RACE.raceId}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('heading', { level: 1 }).getByRole('button').click();
			await expect(page.getByRole('menu')).toBeVisible();
		}
	},
	{ name: 'share-page', path: `/notes/${SHARED_NOTE_ID}`, auth: false },
	// 以前に残した気づき（Issue #236。いまは新しく作らない）。見本のレース（保存済みの気づきが付いた2頭）。ふりかえりタブの行には、読むだけで言葉とメモが出る。
	{ name: 'race-review-insight', path: `/races/${INSIGHT.view.raceId}`, auth: true },
	{
		// ふりかえりタブの1画面目。上に「クイック入力」の入口（outline）が出る。
		name: 'race-review-quick',
		path: `/races/${INSIGHT.write.raceId}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('button', { name: 'クイック入力' }).waitFor();
		}
	},
	{
		// クイック入力で1頭開き、言葉を2つ押したところ。押した言葉は ✓ と太字。開いてもフォーカスは言葉に移らない。
		name: 'race-review-quick-open',
		path: `/races/${INSIGHT.write.raceId}?quick`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			// 自動保存の POST は成功を返して、DB を変えない（撮るたびに seed が変わらないように）。
			await succeedAction(page, `/races/${INSIGHT.write.raceId}`, { quickSaved: 'x' });
			const row = page.locator(`#quick-${INSIGHT.write.entries.ao}`);
			await row.locator('button[aria-expanded]').click();
			await row.getByRole('button', { name: /前が壁/ }).click();
			await row.getByRole('button', { name: /内詰まり/ }).click();
			await row.locator('button[aria-pressed="true"]').nth(1).waitFor();
			await expect(row.getByRole('status')).toHaveText('保存しました');
		},
		stayAtTop: true
	},
	{
		// 18頭立てのクイック入力で、下のほうの馬を開いたところ。開いた中（言葉）が画面の下に収まるよう、スクロールで上げる。
		name: 'race-review-quick-full-open',
		path: `/races/${ACTUAL_FLOW_18_RACE_ID}?quick`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			const row = page.locator('main li[id^="quick-"]').nth(15);
			await row.scrollIntoViewIfNeeded();
			await row.locator('button[aria-expanded]').click();
			await row.locator('button[aria-pressed]').first().waitFor();
		}
	},
	{
		// 印見本のレースのクイック入力。着順の並びで、各行の右端に予想で付けた印が並ぶ。
		name: 'race-review-quick-marks',
		path: `/races/${MARKS_RACE_ID}?quick`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('group', { name: '並び順' }).waitFor();
		},
		stayAtTop: true
	},
	{
		// 同じレースで「馬番」を押したところ。①〜⑦の順に並ぶ。
		name: 'race-review-quick-number-order',
		path: `/races/${MARKS_RACE_ID}?quick`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.getByRole('group', { name: '並び順' })
				.getByRole('button', { name: '馬番' })
				.click();
			await page.locator('main li[id^="quick-"]').nth(6).waitFor();
		},
		stayAtTop: true
	},
	{
		// 言葉を1つも登録していないユーザーのクイック入力。案内・おすすめをまとめて登録するボタン・言葉を登録するリンクが出る。
		name: 'race-review-quick-empty-words',
		path: `/races/${INSIGHT.write.raceId}?quick`,
		auth: true,
		as: 'no-words',
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByRole('button', { name: 'おすすめの言葉をまとめて登録する' }).waitFor();
		},
		stayAtTop: true
	},
	{
		// クイック入力で言葉を押して「ふりかえりに戻る」を押したあと。行のメモに言葉が入り、保存ボタンは出ていない（自動で保存済み）。
		name: 'race-review-quick-back',
		path: `/races/${INSIGHT.write.raceId}?quick`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await succeedAction(page, `/races/${INSIGHT.write.raceId}`, { quickSaved: 'x' });
			const row = page.locator(`#quick-${INSIGHT.write.entries.ao}`);
			await row.locator('button[aria-expanded]').click();
			await row.getByRole('button', { name: /前が壁/ }).click();
			await row.getByRole('button', { name: /内詰まり/ }).click();
			await expect(row.getByRole('status')).toHaveText('保存しました');
			await page.getByRole('button', { name: 'ふりかえりに戻る' }).last().click();
			await expect(page.locator(`#entry-${INSIGHT.write.entries.ao}`)).toContainText(
				'前が壁、内詰まり'
			);
			await expect(page.getByRole('button', { name: /まとめて保存/ })).toHaveCount(0);
		}
	},
	{
		// 18頭立てのクイック入力で、中ほどの馬に言葉を押して保存が済んだところ。一覧の途中までスクロールしても、下に貼り付く帯に「保存しました」と「ふりかえりに戻る」が見える。
		name: 'race-review-quick-saved',
		path: `/races/${ACTUAL_FLOW_18_RACE_ID}?quick`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await succeedAction(page, `/races/${ACTUAL_FLOW_18_RACE_ID}`, { quickSaved: 'x' });
			const rows = page.locator('main li[id^="quick-"]');
			const row = rows.nth(8);
			await row.scrollIntoViewIfNeeded();
			await row.locator('button[aria-expanded]').click();
			await row.locator('button[aria-pressed]').first().click();
			await expect(row.getByRole('status')).toHaveText('保存しました');
			await rows.nth(11).scrollIntoViewIfNeeded();
		},
		stayAtTop: true
	},
	{
		// 保存に失敗したとき。開いた行に「保存できませんでした。」と「もう一度保存」、下の帯に「1頭を保存できませんでした」と「もう一度保存」。✓ は残る。
		name: 'race-review-quick-failed',
		path: `/races/${INSIGHT.write.raceId}?quick`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await failNextAction(page, `/races/${INSIGHT.write.raceId}`, {
				message: '保存を確認できませんでした。'
			});
			const row = page.locator(`#quick-${INSIGHT.write.entries.ao}`);
			await row.locator('button[aria-expanded]').click();
			await row.getByRole('button', { name: /前が壁/ }).click();
			await expect(row.getByRole('alert')).toHaveText('保存できませんでした。');
			await page.getByRole('button', { name: 'もう一度保存' }).nth(1).waitFor();
		}
	},
	{
		// ふりかえりで書きかけの本文がある馬を開いたところ。言葉の上に「書きかけも一緒に保存します」の案内が出る。
		name: 'race-review-quick-draft',
		path: `/races/${INSIGHT.write.raceId}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.locator(`textarea[name="body.${INSIGHT.write.entries.ao}"]`)
				.evaluate((el: HTMLTextAreaElement) => {
					el.value = '直線で外に出して伸びた。';
					el.dispatchEvent(new Event('input', { bubbles: true }));
				});
			await page.getByRole('button', { name: 'クイック入力' }).click();
			await page
				.locator(`#quick-${INSIGHT.write.entries.ao}`)
				.locator('button[aria-expanded]')
				.click();
			await page.getByText('ふりかえりで書きかけの本文があります。').waitFor();
		},
		stayAtTop: true
	},
	{
		// 詳細情報を開いたところ。前走の気づき（出走前 → 気づき → ふりかえり）が過去メモに出る。
		name: 'race-review-insight-past-run',
		path: `/races/${INSIGHT.view.raceId}`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.locator('main li[id^="entry-"]', { hasText: INSIGHT.view.names.shiro })
				.locator('summary', { hasText: '詳細情報（メモ・直近5走）' })
				.click();
		}
	},
	{
		// 次走の検討で読む。予想画面の詳細情報に、前走の気づきが出る（ふりかえり本文を書いていなくても）。
		name: 'race-preview-insight-past-run',
		path: `/races/${INSIGHT.view.raceId}/preview`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page
				.locator('main li[id^="entry-"]', { hasText: INSIGHT.view.names.shiro })
				.locator('summary', { hasText: '詳細情報（メモ・直近5走）' })
				.click();
		}
	},
	// 当日のレース（結果はまだ）。見出しの下に「レースを見終えたら → クイック入力でふりかえる」が出る。
	{
		name: 'race-preview-race-day-link',
		path: `/races/${THIS_WEEK_RACES.upcoming.id}/preview`,
		auth: true
	},
	{ name: 'horse-insight', path: `/horses/${INSIGHT.view.horses.shiro}`, auth: true },
	{ name: 'settings-insight-words', path: '/settings/insight-words', auth: true },
	{
		name: 'settings-insight-words-empty',
		path: '/settings/insight-words',
		auth: true,
		as: 'no-words'
	},
	{ name: 'settings-profile', path: '/settings/profile', auth: true },
	{
		name: 'settings-profile-save-failed',
		path: '/settings/profile',
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByLabel('公開用の名前', { exact: true }).fill('週末うまメモ');
			await failNextAction(page, '/settings/profile', {
				publicName: '週末うまメモ',
				message: '公開用の名前の保存を確認できませんでした。時間をおいてもう一度保存してください。'
			});
			await page.getByRole('button', { name: '公開用の名前を保存', exact: true }).click();
			await page.getByRole('alert').waitFor();
		}
	},
	{
		name: 'race-summary-share-failed',
		path: `/races/${PREVIEW_RACE_ID}/summary`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await failNextAction(page, `/races/${PREVIEW_RACE_ID}/summary`, {
				failed: true,
				message: '共有内容の保存を確認できませんでした。時間をおいてもう一度お試しください。'
			});
			await page.getByRole('button', { name: '共有リンクを作る' }).click();
			await page.getByRole('alert').waitFor();
		}
	},
	{
		name: 'race-summary-revoke-failed',
		path: `/races/${MARKS_RACE_ID}/summary`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await failNextAction(page, `/races/${MARKS_RACE_ID}/summary`, {
				failed: true,
				message:
					'共有の解除を確認できませんでした。時間をおいてもう一度「共有をやめる」を押してください。'
			});
			await page.getByRole('button', { name: '共有をやめる', exact: true }).click();
			await page.getByRole('alert').waitFor();
		}
	},
	{
		name: 'settings-profile-editing',
		path: '/settings/profile',
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await page.getByLabel('公開用の名前', { exact: true }).fill('週末うまメモ');
		}
	},
	{ name: 'race-summary', path: `/races/${PREVIEW_RACE_ID}/summary`, auth: true },
	...(['copy', 'manual', 'retry', 'pending'] as const).map((mode): Screen => ({
		name: `race-summary-share-${mode}`,
		path: `/races/${MARKS_RACE_ID}/summary`,
		auth: true,
		prepare: async (page) => {
			await waitForHydration(page);
			await mockDeviceShare(page, mode);
			// 既存コピーで成功応答を再現し、他のキャプチャ用の共有内容を更新しない。
			await page.route(
				(url) => url.pathname === `/races/${MARKS_RACE_ID}/summary`,
				(route) =>
					route.fulfill({
						contentType: 'application/json',
						body: JSON.stringify({
							type: 'success',
							status: 200,
							data: JSON.stringify([
								{ shareId: 1, message: 2 },
								SHARED_RACE_ID,
								'共有内容を保存しました。下のリンクを共有できます。'
							])
						})
					}),
				{ times: 1 }
			);
			await page.getByRole('button', { name: '予想をシェア', exact: true }).click();
			if (mode === 'pending') {
				await page.getByRole('button', { name: '共有リンクを準備中', exact: true }).waitFor();
				return;
			}
			await page
				.getByText(
					mode === 'copy'
						? '共有リンクをコピーしました。投稿先に貼り付けてください。'
						: mode === 'manual'
							? '共有リンクを用意しました。「リンクをコピー」かリンク欄の選択でコピーしてください。'
							: '共有リンクを用意しました。投稿先の選択を開けなかったため、「投稿先を選ぶ」を押すか、リンクをコピーしてください。'
				)
				.waitFor();
		}
	})),
	// 全印と、印を付けず本文だけ保存した馬を同じまとめに表示する。
	{ name: 'race-summary-marks', path: `/races/${MARKS_RACE_ID}/summary`, auth: true },
	// 候補のチェック（✓）も印と並べて出す。✓ だけで本文も札も無い馬も行に残る。
	{ name: 'race-summary-candidate', path: `/races/${CANDIDATE_RACE_ID}/summary`, auth: true },
	{ name: 'race-summary-empty', path: `/races/${EMPTY_RACE_ID}/summary`, auth: true },
	// 未ログインなら一番下に紹介ページとログインへの案内が出る。ログイン中は出ない。
	{ name: 'race-summary-shared', path: `/shared/races/${SHARED_RACE_ID}`, auth: false },
	{ name: 'race-summary-shared-signed-in', path: `/shared/races/${SHARED_RACE_ID}`, auth: true },
	// 共有リンクを SNS に貼ったときの画像（og:image）。画像そのものを開いて撮る。
	{ name: 'race-summary-shared-og', path: `/shared/races/${SHARED_RACE_ID}/og.png`, auth: false },
	{
		name: 'race-summary-shared-og-many',
		path: `/shared/races/${SHARED_MANY_MARKS_ID}/og.png`,
		auth: false
	},
	{
		name: 'race-summary-shared-og-outlook',
		path: `/shared/races/${SHARED_OUTLOOK_ID}/og.png`,
		auth: false
	},
	// Muse の共有（公開名30文字）。公開名の横の「Muse」の札と、画像の札（Issue #340 T5）。
	{ name: 'race-summary-shared-muse', path: `/shared/races/${MUSE_SHARE.id}`, auth: false },
	{
		name: 'race-summary-shared-muse-og',
		path: `/shared/races/${MUSE_SHARE.id}/og.png`,
		auth: false
	},
	{ name: 'settings-shares', path: '/settings/shares', auth: true },
	// AI との連携（MCP）。seed に自分の連携が2つ（全部を許したもの・レースだけのもの）ある。
	{ name: 'settings-connections', path: '/settings/connections', auth: true },
	// 上限に達した状態。seed の管理者に、読み取り 100%・書き込み 30% の今週の行を置いてある。
	{ name: 'settings-connections-limit', path: '/settings/connections', auth: true, as: 'admin' },
	// 同意画面。seed のクライアントと登録どおりの戻り先で開く（許可は押さない）。
	{
		name: 'oauth-authorize',
		path: `/oauth/authorize?${new URLSearchParams({
			response_type: 'code',
			client_id: MCP_CLIENT.id,
			redirect_uri: MCP_CLIENT.redirectUri,
			code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
			code_challenge_method: 'S256',
			state: 'screens'
		})}`,
		auth: true
	},
	// 登録と違う戻り先。戻り先へ飛ばさず、この画面で止める。
	{
		name: 'oauth-authorize-invalid',
		path: `/oauth/authorize?${new URLSearchParams({
			client_id: MCP_CLIENT.id,
			redirect_uri: 'https://evil.example/cb'
		})}`,
		auth: true
	},
	// Client ID Metadata Document のクライアントの同意画面。名前の下に「提供元」が出る。
	{
		name: 'oauth-authorize-metadata',
		path: `/oauth/authorize?${new URLSearchParams({
			response_type: 'code',
			client_id: MCP_METADATA_CLIENT.id,
			redirect_uri: MCP_METADATA_CLIENT.redirectUri,
			code_challenge: 'E9Melhoa2OwvFrEMTJguCHaoeK1t8URWbuGJSstw-cM',
			code_challenge_method: 'S256',
			state: 'screens'
		})}`,
		auth: true
	}
];

/** 撮る幅。mobile は iPhone 14 相当。 */
export const VIEWPORTS = {
	desktop: { width: 1280, height: 800 },
	mobile: { width: 390, height: 844 }
} as const;

export type ViewportName = keyof typeof VIEWPORTS;

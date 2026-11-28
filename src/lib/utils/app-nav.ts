/**
 * 共通ナビ（`AppNav`）の行き先と、現在地・入力画面の判定。
 *
 * 行き先は2つに分ける。毎回踏む「よく使う」（スマホは下の帯、PC は左のサイドの上）と、
 * 探すときだけ踏む「探す」（メニューの中、PC は左のサイドの下）。
 */

export const PRIMARY_NAV = [
	{ label: 'ホーム', href: '/' },
	{ label: '今週の重賞', href: '/this-week' },
	{ label: 'ふりかえり待ち', href: '/awaiting-review' }
] as const;

export const EXPLORE_NAV = [
	{ label: 'レース一覧', href: '/races' },
	{ label: '重賞の傾向', href: '/graded-races' },
	{ label: '馬', href: '/horses' },
	{ label: '騎手', href: '/jockeys' }
] as const;

export type NavItem = (typeof PRIMARY_NAV)[number] | (typeof EXPLORE_NAV)[number];

/**
 * 行き先から見た現在地。完全一致なら `page`、下層（`/horses/[id]` など）なら `true`、無関係なら undefined。
 * `/` は全画面の親になってしまうので完全一致だけ。`/this-weekend` のような前方一致だけの別パスは下層にしない。
 */
export function navCurrent(pathname: string, href: string): 'page' | 'true' | undefined {
	if (pathname === href) return 'page';
	if (href === '/') return undefined;
	if (pathname.startsWith(href + '/')) return 'true';
	return undefined;
}

/**
 * 入力画面か。ここでは下の帯を出さない（下端は `SaveBar` の場所）。
 * `/races/new`・`/races/<id>`・`/races/<id>/preview`・`/races/<id>/entries`。
 */
export function isInputScreen(pathname: string): boolean {
	return /^\/races\/(new|[^/]+(\/(preview|entries))?)$/.test(pathname);
}

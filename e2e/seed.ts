import { execSync } from 'node:child_process';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { setTimeout as sleep } from 'node:timers/promises';

/**
 * E2E 専用のローカル D1 の置き場。開発用の `.wrangler/state` とは分けてある。
 *
 * 同じ D1 を使うと、手元で `data:import:local` した本物の出馬表や `pnpm run dev` で
 * 書いたメモが E2E とキャプチャに混ざり、人によって・日によって結果が変わる。
 * プレビューサーバー（playwright.config.ts の webServer）も同じ場所を見る。
 */
export const E2E_STATE = '.wrangler/e2e';

/**
 * 紹介ページ（未ログインの `/`）に載せるキャプチャを撮るときの D1 と見本データ
 * （`pnpm run landing:shots` → docs/testing.md 第8章）。
 *
 * E2E の D1 とは分ける。見本の行が E2E の画面の前提を変えないように、
 * E2E の「E2E〜」という行が紹介ページに写らないように。
 */
export const LANDING_STATE = '.wrangler/landing';
const LANDING_SEED = 'e2e/landing/seed.sql';

// 固定の文字列なので shell に渡して問題ない（pnpm は Windows では .cmd で、
// shell 無しでは起動できない）。
const wrangler = (args: string, state: string) =>
	execSync(`pnpm exec wrangler ${args} --local --persist-to ${state}`, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'inherit']
	});

/**
 * E2E の前に、E2E 専用 D1 を「マイグレーション済み・seed.sql の行だけ」にする。
 *
 * 全テーブルを空にしてから流すので、前回のテストが書いた行は残らない。
 * テーブル名はその場で引くので、テーブルを足しても ここを直す必要はない。
 *
 * **プレビューサーバー（wrangler dev）が上がる前に走らせる。** scripts/preview-e2e.ts の
 * 最初の手順で `node --experimental-strip-types e2e/seed.ts` として呼ぶ（紹介ページは playwright.landing.config.ts の command の先頭）。
 * `globalSetup` には置かない。Playwright は webServer を globalSetup より先に立ち上げるので、
 * 上がったあとの wrangler dev と同じ SQLite をここで開くことになり、取り合って
 * `database is locked: SQLITE_BUSY` で落ちることがある。
 *
 * 引数に `landing` を付けると、紹介ページのキャプチャ用の D1 に見本データを流す（手順は同じ）。
 */
function seed(state: string, sqlFile: string) {
	wrangler('d1 migrations apply k-note', state);

	const [{ results }] = JSON.parse(
		wrangler(
			`d1 execute k-note --json --command "SELECT name FROM sqlite_master WHERE type = 'table'"`,
			state
		)
	) as [{ results: { name: string }[] }];

	// D1 / SQLite が内部で使う表（_cf_*, sqlite_*）と、適用済みマイグレーションの記録は残す。
	const tables = results
		.map(({ name }) => name)
		.filter((name) => !/^(_cf_|sqlite_)/.test(name) && name !== 'd1_migrations');

	const reset = [
		'PRAGMA defer_foreign_keys = true;',
		...tables.map((name) => `DELETE FROM "${name}";`)
	].join('\n');

	mkdirSync(state, { recursive: true });
	const file = join(state, 'seed.sql');
	writeFileSync(file, `${reset}\n\n${readFileSync(sqlFile, 'utf8')}`);
	wrangler(`d1 execute k-note --file ${file}`, state);
}

const HOUR_MS = 60 * 60 * 1000;
const DAY_MS = 24 * HOUR_MS;

/**
 * JST の 0 時まで、これ以下しか残っていないときは、0 時を過ぎるまで seed を待つ。
 *
 * 15 分にしたのは、seed のあとビルドとテストが 0 時をまたがないようにするため。
 * CI の E2E はビルド込みで約5分、手元はそれより遅いことがある。
 */
export const SEED_MIDNIGHT_MARGIN_MS = 15 * 60 * 1000;

/** 0 時ちょうどで流すと時計のずれで前日になりうるので、0 時を過ぎてから少し余分に待つ。 */
const SEED_MIDNIGHT_EXTRA_MS = 5 * 1000;

/**
 * seed を流す前に待つべきミリ秒（待たなくてよければ 0）。
 *
 * seed.sql の `date('now', '+9 hours')` は、流した瞬間の「今日」に固定される。
 * 一方サーバーの「今日」は実時刻で進む。seed とテストの間に JST の 0 時をまたぐと、
 * 日曜が月曜になるなど `currentWeek`（src/lib/utils/date.ts）が次の週へ切り替わり、
 * 「今日のレース」が /this-week や管理画面から消えてテストが落ちる。
 * サーバーの時計は偽れない（workerd では `Date` を差し替えられず、
 * サーバー側の `new Date()` / `Date.now()` は多数ある）ので、0 時の直前は 0 時を過ぎるまで待つ。
 */
export function waitBeforeSeed(now: Date): number {
	// JST は UTC+9 固定（夏時間なし）。JST のその日の経過ミリ秒から、0 時までの残りを出す。
	const elapsed = (now.getTime() + 9 * HOUR_MS) % DAY_MS;
	const remaining = DAY_MS - elapsed;
	return remaining <= SEED_MIDNIGHT_MARGIN_MS ? remaining + SEED_MIDNIGHT_EXTRA_MS : 0;
}

/** Playwright の webServer の起動待ちの既定値。 */
const WEB_SERVER_TIMEOUT_MS = 60 * 1000;

/**
 * webServer の `timeout`。seed が待つ日は、待ちの最大ぶんを足す（足さないと待っている間にタイムアウトする）。
 *
 * 設定を読む時刻と seed が待つかを決める時刻は別なので、`waitBeforeSeed(now)` をそのまま足すと
 * 23:45 の直前に設定を読み、直後に seed が始まった日に足りない。1 分先の時刻でも見て、
 * どちらかで待つなら最大ぶんを足す。
 */
export function webServerTimeout(now: Date): number {
	const mayWait =
		waitBeforeSeed(now) > 0 || waitBeforeSeed(new Date(now.getTime() + WEB_SERVER_TIMEOUT_MS)) > 0;
	return mayWait
		? WEB_SERVER_TIMEOUT_MS + SEED_MIDNIGHT_MARGIN_MS + SEED_MIDNIGHT_EXTRA_MS
		: WEB_SERVER_TIMEOUT_MS;
}

async function main() {
	const wait = waitBeforeSeed(new Date());
	if (wait > 0) {
		console.log(
			`JST の 0 時まで ${Math.ceil(wait / 60_000)} 分以内のため、日付をまたがないよう 0 時を過ぎるまで ${Math.ceil(wait / 1000)} 秒待ってから seed を流す`
		);
		await sleep(wait);
	}
	if (process.argv[2] === 'landing') seed(LANDING_STATE, LANDING_SEED);
	else seed(E2E_STATE, 'e2e/seed.sql');
}

// テストは定数を import するだけ。直接起動されたときだけ流す。
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
	// トップレベル await は使わない（Playwright が設定ファイル経由で import するとき CJS になりうる）。
	main().catch((error) => {
		console.error(error);
		process.exit(1);
	});
}

/** 共有中のメモ。`/notes/[id]` で開ける。 */
export const SHARED_NOTE_ID = '01JE2ESHAREDNOTE0000000000';
export const SHARED_RACE_ID = '01JE2ESHAREDRACE0000000000';
/** 共有の画像のキャプチャ用（別ユーザーの共有）。印が11頭以上 / 印が無く見立てだけ。 */
export const SHARED_MANY_MARKS_ID = '01JE2ESHAREDMANYMARKS00000';
export const SHARED_OUTLOOK_ID = '01JE2ESHAREDOUTLOOK0000000';
/**
 * Muse の共有ページ（Issue #340 T5）。架空の Muse の専用アカウントの共有（公開名30文字）・公開名が未設定の Muse の共有・
 * 公開名を「Muse」にした人の共有。
 */
export const MUSE_SHARE = {
	id: '01JE2ESHAREDMUSE0000000000',
	authorName: 'ながいなまえのミューズ予想家が三十文字ちょうどで折り返しを試',
	body: 'Muse の見立て。内枠の先行馬を重く見る。'
};
export const MUSE_ANON_SHARE_ID = '01JE2ESHAREDMUSEANON000000';
export const HUMAN_NAMED_MUSE_SHARE_ID = '01JE2ESHAREDHUMANMUSE00000';
/** Muse の行の内部の値。共有ページに出てはいけない。 */
export const MUSE_USER_ID = '01JE2EMUSEUSER000000000000';
export const SUMMARY_RACE_ID = '01JE2ERACESUMMARY000000000';
/** 候補のチェック（✓）をまとめに出す見本。◎・✓（本文あり）・✓（本文も札も無し）の3頭。 */
export const CANDIDATE_RACE_ID = '01JE2ERACECANDIDATE0000000';

/** 非公開のメモ。存在するが `/notes/[id]` では 404 になる。 */
export const PRIVATE_NOTE_ID = '01JE2EPRIVATENOTE000000000';

/** タイムラインを見る馬。出走3走のうち、メモが付いているのは1走だけ。 */
export const HORSE_ID = '01JE2EHORSE000000000000000';

/** 牝馬・栗東の馬。プロフィールの札の色を見せる（メモ・出走は無い）。 */
export const FILLY_HORSE_ID = '01JE2EHORSEFILLY0000000000';

/** ふりかえり画面を開くレース。出走1頭（着順まで入っている）。 */
export const REVIEW_RACE_ID = '01JE2ERACEPAST0000000000000';

/**
 * 馬の過去走として置いた条件戦（中山10R E2E師走特別・3勝クラス・芝2000・稍重・曇・14頭）。出走1頭。
 * ふりかえり画面の見出しの3行目（馬場・天候）を見せる。
 */
export const PAST_RUN_RACE_ID = '01JE2ERACEPASTRUN100000000';

/**
 * **出走馬が1頭も登録されていない未来のレース。**
 *
 * これから組まれる重賞は、出馬表が出る前に日付と格だけ先に登録される。
 * この状態で書けるのは予想画面の「レースの見立て」だけで、
 * ふりかえりは開けない（予想画面へ戻される）。
 */
export const EMPTY_RACE_ID = '01JE2ERACEEMPTY00000000000';

/** 中山の芝1200m（外回り）。コース図と高低断面を撮るためだけのレース。出走馬はいない。 */
export const SPRINT_RACE_ID = '01JE2ERACESPRINT0000000000';

/** 東京の芝1600m（向正面を延ばした引き込み線から出る）。コース図を撮るためだけのレース。出走馬はいない。 */
export const TOKYO_MILE_RACE_ID = '01JE2ERACETOKYOMILE0000000';

/** 東京のダート1600m。芝の内側に沿うダートの帯を撮るためだけのレース。出走馬はいない。 */
export const TOKYO_DIRT_RACE_ID = '01JE2ERACETOKYODIRT0000000';

/**
 * **出走馬が1頭も登録されていない開催済みのレース。**
 *
 * ふりかえりは開けるが、入力欄は「レースのメモ」1つだけ。
 * `EMPTY_RACE_ID` と分けてあるのは、**開催の前後で開ける画面が違う**ため。
 * 1つのレースで両方を見ようとすると、どちらかの日付が嘘になる。
 */
export const PAST_EMPTY_RACE_ID = '01JE2ERACEPASTEMPTY0000000';

/**
 * ダッシュボードのレース欄に出るレース名。**日付は seed を流した日から決まる**
 * （今日 / 10日前 / 40日前）。40日前のものは「直近3週」の窓の外に出る。
 */
export const DASHBOARD_RACES = {
	thisWeek: 'E2E今週賞',
	inWindow: 'E2E先週賞',
	outOfWindow: 'E2E昔賞'
} as const;

/**
 * 今週の重賞の行き先を見る2レース（どちらも今日）。
 * - `upcoming` — 着順が無い。予想画面へ行く（E2E今週賞）
 * - `settled` — 着順が入っている。ふりかえりへ行く（E2E結果確定賞）
 */
export const THIS_WEEK_RACES = {
	upcoming: { id: '01JE2ERACETHISWEEK00000000', name: 'E2E今週賞' },
	settled: { id: '01JE2ERACESETTLED000000000', name: 'E2E結果確定賞' }
} as const;

/** 今週（今日）のダートの重賞。今週の重賞には G1 だけが並ぶ（G3 は出ない）。 */
export const THIS_WEEK_DIRT_RACES = {
	g1: { id: '01JE2ERACEDIRTG10000000000', name: 'E2EダートG1' },
	g3: { id: '01JE2ERACEDIRTG30000000000', name: 'E2EダートG3' }
} as const;

/** 予想画面を開くレース。出走1頭に、出走前メモが1件だけ付いている。 */
export const PREVIEW_RACE_ID = '01JE2ERACEPREVIEW000000000';

/**
 * 着順が無い理由（seed.sql）。予想画面のレースの馬（E2Eプレビューホース）は除外、
 * ふりかえり画面のレース（REVIEW_RACE_ID）には取消の馬がもう1頭いる。
 */
export const CANCELED_HORSE_NAME = 'E2E取消ホース';

/** 出走馬の編集で「状態」を選んで保存するレース。出走1頭（E2E状態編集ホース）。保存で中身が変わるので他のテストと共有しない。 */
export const STATUS_EDIT_RACE_ID = '01JE2ERACESTATUSEDIT000000';

/** JS 無しで出走馬の編集を保存する。出走1頭（E2E状態無JSホース）は除外。保存で中身が変わるので他のテストと共有しない。 */
export const STATUS_NOJS_RACE_ID = '01JE2ERACESTATUSNOJS000000';

/** 行展開・非表示の一括保存を検証する独立したレース（他の保存テストと共有しない）。 */
export const ROW_RACE = {
	id: '01JE2ERACEROW0000000000000',
	entries: ['01JE2EENTRYROWA00000000000', '01JE2EENTRYROWB00000000000'],
	names: ['E2E行展開アカウマ', 'E2E行展開アオウマ']
};

/** WebMCP の保存 E2E 専用。他の予想テストが保存するレースと分ける。 */
export const WEBMCP_RACE_ID = '01JE2ERACEWEBMCP0000000000';
export const WEBMCP_ENTRY_IDS = [
	'01JE2EWEBMCPENTRY100000000',
	'01JE2EWEBMCPENTRY200000000'
] as const;

/** 枠の色を見るレース。出走2頭の枠は1枠（白）と8枠（桃）。 */
export const BRACKET_RACE_ID = '01JE2ERACEBRACKET000000000';

/** 今回の条件（騎手・斤量・ブリンカーと前走からの変化）を見る6頭のレース。 */
export const CONDITIONS_RACE_ID = '01JE2ERACECONDNOW000000000';

/**
 * 予想印の見本のレース。出走6頭に ◎ ○ ▲ △ ☆ × を1つずつ付け、着順も入れてある。
 * 7頭目（印なし）も含めてオッズがあり、人気順は ① → ②③（同じ2人気）→ ⑥ → ④ → ⑤ → ⑦（取消・人気なし）。
 */
export const MARKS_RACE_ID = '01JE2ERACEMARKS00000000000';

/** 展開の予想を保存するレース（右回り・2頭・メモなし）。印見本のレースの見立てには展開の見本が入っている。 */
export const FLOW_RACE_ID = '01JE2ERACEFLOW000000000000';
/** 展開の予想もメモも置いていない、全頭そろった開催済みのレース（ふりかえりの「実際の展開」）。 */
export const ACTUAL_FLOW_RACE_ID = '01JE2ERACEACTUALFLOW000000';
/** 同じく予想の無い、18頭立て・全頭そろった開催済みのレース（4角は同じ順位の列、ゴール前は着差で置く）。 */
export const ACTUAL_FLOW_18_RACE_ID = '01JE2ERACEACTUALFLOW180000';

/** 18頭・枠順前（馬番も枠も無い）。見立てに展開（ハイペース、3局面すべてに18頭）が入っている。 */
export const FLOW_CROWD_RACE_ID = '01JE2ERACEFLOW180000000000';
export const NATIVE_SHARE_RACE_ID = '01JE2ERACENATIVESHARE00000';

/**
 * 未保存の件数と保存の件数がそろうことを見るレース（開催済み。予想もふりかえりも開ける）。
 * 出走2頭で、E2Eカキズミには出走前メモ（○）が保存済み、E2Eコレカラにはまだ何も無い。
 */
export const COUNT_RACE_ID = '01JE2ERACECOUNT0000000000';

/**
 * ログイン済みで開くためのセッショントークン。**Cookie に入れる生の値。**
 *
 * DB には SHA-256 した値しか無い（`hashSessionToken`）ので、seed.sql の id と
 * この文字列は見た目が一致しない。ここを変えるなら両方を直すこと。
 *
 * 本番ビルドにモック認証は存在しない（`dev` ガードで消える）ため、
 * ログインが要る画面を E2E で見るにはセッションを1本置くしかない。
 */
export const SESSION_TOKEN = 'e2esessiontoken00000000000000000';

/**
 * サイト管理者（role='admin'）のセッショントークン。管理画面を開くためだけに使う。
 * `SESSION_TOKEN` と同じく、seed.sql の id はこれの SHA-256。
 */
export const ADMIN_SESSION_TOKEN = 'e2eadminsessiontoken000000000000';

/**
 * 馬タイムライン（`HORSE_ID`）の、メモを書かなかった2走。リンク先を見る。
 * - `quiet` — 着順が入っている（5着）。ふりかえりへ
 * - `future` — 2099年の出走予定。予想画面へ
 */
export const TIMELINE_RUN_RACES = {
	quiet: '01JE2ERACEQUIET000000000000',
	future: '01JE2ERACEFUTURE00000000000'
} as const;

/** 枠の色を見るレースの8枠の馬（E2Eソトワク）。タイムラインに出走前メモ（◎）が1件ある。 */
export const OUTER_HORSE_ID = '01JE2EHORSED00000000000000';

/** 答え合わせで見る、自分の出走前メモの本文（E2E枠色賞のソトワク、印は◎・2着）。 */
export const OUTER_PREVIEW_BODY = '外枠でも先行できれば。';

/** 別のユーザーが同じレースに書いた出走前メモ。**どの画面にも出てはいけない。** */
export const OTHER_USER_PREVIEW_BODY = '他人の見立て。見えてはいけない。';

/** 共有の切り替えを押して確かめる非公開メモ（E2Eウチワクの近況）。テストの最後に非公開へ戻す。 */
export const TOGGLE_SHARE_NOTE_ID = '01JE2ETOGGLESHARENOTE00000';
export const TOGGLE_SHARE_NOTE_BODY = '共有を切り替えて確かめるメモ。';

/**
 * ダッシュボードの「今週出走する注目馬」に出る／出ない馬（どれも E2E今週賞に出走）。
 * - `buy` — 一番新しい結論が次走買い
 * - `drop` — 買い → 消しと書き換えた。**消しで出る**（古い買いを拾っていたら壊れている）
 * - `others` — 別のユーザーが買いを付けた馬。**出てはいけない**
 */
export const WATCH_HORSES = {
	buy: 'E2Eチュウモク',
	drop: 'E2Eミカギリ',
	others: 'E2Eタニンノウマ'
} as const;

/** 10日前のレース（E2E先週賞）。着順が入っていて見立てだけ書いてあり、**ふりかえり待ち**に出る。 */
export const LAST_WEEK_RACE_ID = '01JE2ERACELASTWEEK00000000';

/**
 * ふりかえり待ちの一覧（/awaiting-review）用。どれも50日前後（日付は seed を流した日から決まる）。
 * - `old` — 見立てだけ書いた古い宿題。**書き込まない**
 * - `write` — 見立てだけ書いた。ふりかえりを保存して消えることを見る専用（最後に宿題へ戻す）
 * - `candidate` — 候補の ✓ だけ。**出てはいけない**
 * - `other` — 他人の印だけ。**出てはいけない**
 */
export const AWAITING_RACES = {
	old: { id: '01JE2ERACEAWAITOLD0000000', name: 'E2E古い宿題賞', daysAgo: 50 },
	write: { id: '01JE2ERACEAWAITWRITE000000', name: 'E2E書く宿題賞', daysAgo: 51 },
	candidate: { id: '01JE2ERACEAWAITCAND0000000', name: 'E2E候補だけ賞', daysAgo: 52 },
	other: { id: '01JE2ERACEAWAITOTHER000000', name: 'E2E他人の予想賞', daysAgo: 53 }
} as const;
export const AWAITING_OLD_RACE_ID = AWAITING_RACES.old.id;

/** 予想画面（E2E予想賞）と同じ条件（京都 芝2200m）の過去のレースに、自分が書いたふりかえり。 */
export const SAME_CONDITION_NOTE_BODY = '内が止まらない馬場だった。外差しは届かない。';

/**
 * 距離だけ違うレース（E2E別距離賞）。出走0頭（着順なし）で、自分のレースのメモが1件ある。
 * **ふりかえりのメモは結果の投入前でもふりかえりへ向ける**ことを見るのにも使う。
 */
export const OTHER_DISTANCE_RACE_ID = '01JE2ERACEOTHERDIST000000';

/** 距離だけ違うレース（京都 芝1800m）に自分が書いたふりかえり。予想画面には出ない。 */
export const OTHER_DISTANCE_NOTE_BODY = '距離が違うので出てはいけない。';

/** 同じ条件のレースに**別のユーザー**が書いたふりかえり。どこにも出てはいけない。 */
export const OTHER_USER_SAME_CONDITION_BODY = '他人のレースメモ。見えてはいけない。';

/**
 * 推しの馬（→ seed.sql の favorite_horse）。
 * - `running` / `idle` — 自分の推し。出走予定がある馬と、無い馬
 * - `others` — 別のユーザーの推し。**出てはいけない**
 * - `miss1` / `miss2` — 自分の推し。出走が無く、馬一覧の「推し馬のみ」から外す専用（名前順で `running` の後ろ）
 * - `toggle` — 誰の推しでもない、今週出走する馬（E2E今週賞）。E2E が推しにして外す
 */
export const FAVORITE_HORSES = {
	running: 'E2Eテストホース',
	idle: 'E2Eソトワク',
	others: 'E2Eタニンノウマ',
	miss1: 'E2Eハズシイチ',
	miss2: 'E2Eハズシニ',
	toggle: 'E2Eミカギリ'
} as const;

/** `FAVORITE_HORSES.others`（別のユーザーの推し）の馬の id。 */
export const OTHERS_FAVORITE_HORSE_ID = '01JE2EHORSEOTHERS000000000';

/** `FAVORITE_HORSES.toggle` の馬。 */
export const TOGGLE_FAVORITE_HORSE_ID = '01JE2EHORSEDROP00000000000';

/** 騎手の画面（/jockeys）。まとめは seed.sql の jockey_note。 */
export const JOCKEYS = {
	/** 出走のほとんどに乗っている騎手。自分のまとめがある。 */
	main: 'E2E騎手',
	mainSummary: '中山の内回りは前に行く。人気薄でも粘り込む。',
	/** 1騎乗だけの騎手。まとめは無い。 */
	rookie: 'E2Eワカテ騎手',
	/** 別のユーザーが「E2E騎手」に書いたまとめ。見えてはいけない。 */
	otherUserSummary: '他人の騎手のまとめ。見えてはいけない。'
} as const;

/**
 * 1ページ（100件）を超える一覧。`/races?year=2001` のレースと、名前が `E2E一覧ウマ` で始まる馬が
 * それぞれ 105 件ある（`E2E一覧レース001`〜`105` / `E2E一覧ウマ001`〜`105`）。
 */
export const PAGED_LIST = {
	raceYear: 2001,
	raceCount: 105,
	horsePrefix: 'E2E一覧ウマ',
	horseCount: 105
} as const;

/**
 * `/mcp` に載せるアクセストークン（seed.sql の oauth_token の id はこれの SHA-256）。
 * - `all` — 自分が races:read・notes:read・notes:write・reviews:write を許した連携
 * - `racesOnly` — 自分が races:read だけを許した連携
 * - `other` — 別のユーザー（`01JE2EOTHERUSER…`）が全部を許した連携
 */
export const MCP_TOKENS = {
	all: 'e2emcptoken000000000000000000000',
	racesOnly: 'e2emcpracesonlytoken000000000000',
	other: 'e2emcpothertoken0000000000000000'
} as const;

/**
 * MCP の save_my_race_preview で書くレース（E2E AI予想賞・出走2頭）。`MCP_TOKENS.other` で書き、
 * 自分の画面とキャプチャには混ぜない。`a` には別のユーザーの出走前メモ（`body`・札 不利・印 ○）がある。
 */
export const MCP_WRITE_RACE = {
	id: '01JE2ERACEMCPWRITE00000000',
	entryIds: { a: '01JE2EENTRYMCPWRITEA000000', b: '01JE2EENTRYMCPWRITEB000000' },
	body: 'MCPで消えてはいけない本文。'
} as const;

/**
 * MCP の save_my_race_review で書く、開催済みのレース（E2E AIふりかえり賞・出走2頭）。`MCP_TOKENS.other` で書き、
 * 自分の画面とキャプチャには混ぜない。`a` には別のユーザーのふりかえりメモ（`body`・札 不利）がある。
 * 日付は 2025 年（seed に既にある年。2001 は一覧のページ送りの件数を数えるので使わない）。
 */
export const MCP_REVIEW_RACE = {
	id: '01JE2ERACEMCPREVIEW0000000',
	entryIds: { a: '01JE2EENTRYMCPREVIEWA00000', b: '01JE2EENTRYMCPREVIEWB00000' },
	body: 'MCPのふりかえりで消えてはいけない本文。'
} as const;

/** seed の MCP クライアント。同意画面のキャプチャに使う（戻り先は登録どおり）。 */
export const MCP_CLIENT = {
	id: 'uma_client_e2eall',
	redirectUri: 'https://claude.ai/api/mcp/auth_callback'
} as const;

/** 別のユーザーの連携（seed.sql の oauth_grant）。自分の一覧に出ず、自分からは解除できない。 */
export const OTHER_GRANT = {
	id: '01JE2EGRANTOTHER0000000000',
	clientName: 'E2E 別ユーザーのクライアント'
} as const;

/**
 * 自分のメモ（TOGGLE_SHARE_NOTE_BODY・印○）と別のユーザーの出走前メモ（OTHER_USER_PREVIEW_BODY）の両方がある馬
 * （E2E枠色賞の内枠、E2Eウチワク）。
 */
export const BOTH_NOTED_HORSE_ID = '01JE2EHORSEC00000000000000';

/** Client ID Metadata Document のクライアント（seed.sql。文書は取りに行かず保存した内容を使う）。 */
export const MCP_METADATA_CLIENT = {
	id: 'https://client.example/uma-memo/client-metadata.json',
	redirectUri: 'https://claude.ai/api/mcp/auth_callback'
} as const;

/**
 * 重賞（/graded-races）。今年・一昨年は「オールカマー」、去年は別名の「産経賞オールカマー」で、同じ重賞に束ねられる。
 * 日付は seed を流した年の12/31。去年だけメモがある（見立て・ふりかえり・印2つ）。別のユーザーのメモと傾向は出てはいけない。
 */
export const GRADED_RACE = {
	key: 'オールカマー',
	aliasName: '産経賞オールカマー',
	thisYearRaceId: '01JE2ERACEGRADEDTHIS000000',
	lastYearRaceId: '01JE2ERACEGRADEDLAST000000',
	outlook: 'E2E重賞の見立て。内枠の先行馬が残る。',
	review: 'E2E重賞のふりかえり。スローで前が残った。',
	winner: 'E2E重賞イチバン',
	otherUserOutlook: '他人の重賞の見立て。見えてはいけない。',
	otherUserTrend: '他人の傾向のメモ。見えてはいけない。',
	/** 1頭ごとのメモの本文。年ごとのメモには出さない。 */
	horseNoteBody: 'E2E重賞の1頭ごとのメモ。出してはいけない。'
} as const;

/**
 * 過去の好走馬の見本（オールカマー。seed.sql）。去年（中山）は1〜3着がそろい、一昨年（中山）は1着だけ、
 * 3年前（新潟。「条件が違う」）は1〜3着がそろって、去年と同じ馬（イチバン）と同じ騎手（アルファ）が入る。4年前〜10年前は未登録。
 */
export const GRADED_PLACERS = {
	lastYearRaceId: GRADED_RACE.lastYearRaceId,
	prevYearRaceId: '01JE2ERACEGRADEDPREV000000',
	threeYearsAgoRaceId: '01JE2ERACEGRADED3YAGO0000',
	jockeyTwice: 'E2E重賞A',
	jockeyOnce: 'E2E重賞C',
	sireThrice: 'E2E父アルファ',
	horses: {
		first: 'E2E重賞イチバン',
		second: 'E2E重賞フタバ',
		third: 'E2E重賞ミツバ'
	}
} as const;

/**
 * 紹介の表（src/lib/utils/graded-race-profile.ts）に載っている重賞（今年の天皇賞（秋）。seed.sql）。
 * 前哨戦のオールカマーは GRADED_RACE の去年のレース（勝ち馬あり）が窓に入る。
 */
export const PROFILE_RACE = {
	key: '天皇賞（秋）',
	raceId: '01JE2ERACEGRADEDPROFILE000'
} as const;

/**
 * 一般ユーザーが傾向を書いた重賞（去年の毎日王冠。seed.sql）。予想画面・ふりかえり画面に傾向が出る。
 * 別のユーザーも同じ重賞に傾向を書いている（出てはいけない）。
 */
export const TREND_RACE = {
	key: '毎日王冠',
	raceId: '01JE2ERACEGRADEDTREND00000',
	trend: 'E2E重賞の傾向。天皇賞の前哨戦で、前走で好走した馬が人気でも崩れにくい。',
	otherUserTrend: '他人の毎日王冠の傾向。見えてはいけない。'
} as const;

/**
 * レース直後の気づき（Issue #236）。
 * - `view` — 保存済みの気づきが付いた2頭（シロウマ: 言葉2つ+メモ、クロウマ: 言葉1つ）。読む見本で、テストは書き換えない。シロウマの前走（`past`）にも保存済みの気づきがある
 * - `write` — 気づきを書くレース（出走2頭）。E2E が言葉を押し、メモを書く。見本には使わない
 * - `noResult` — 結果がまだ入っていない開催済みのレース。気づきを残していれば、一覧の行き先がふりかえりになる
 * 言葉を登録しているのは一般ユーザーだけ。`NO_WORDS_SESSION_TOKEN` のユーザーは言葉が0件で、`write` の1頭目に自分の気づきを1つ残している（一般ユーザーには見えてはいけない）。
 */
export const INSIGHT = {
	words: ['上がりが強い', '内詰まり', '前が壁', '距離延長○', '前残り', '途中で諦めた'],
	view: {
		raceId: '01JE2ERACEINSIGHTVIEW00000',
		horses: { shiro: '01JE2EHORSEINSIGHTV1000000', kuro: '01JE2EHORSEINSIGHTV2000000' },
		names: { shiro: 'E2E気づきシロウマ', kuro: 'E2E気づきクロウマ' },
		memo: '次はもう少し長い距離で。'
	},
	past: {
		raceId: '01JE2ERACEINSIGHTPAST00000',
		name: 'E2E気づき前走',
		memo: '直線で前が壁になった。2400 なら。'
	},
	write: {
		raceId: '01JE2ERACEINSIGHTWRITE0000',
		entries: { aka: '01JE2EENTRYINSIGHTW1000000', ao: '01JE2EENTRYINSIGHTW2000000' },
		names: { aka: 'E2E気づきアカウマ', ao: 'E2E気づきアオウマ' },
		/** 言葉無しユーザーが1頭目に残した気づき。一般ユーザーには見えてはいけない。 */
		otherMemo: '別のユーザーの気づき（見本）'
	},
	noResult: { raceId: '01JE2ERACEINSIGHTNORES0000', name: 'E2E結果前気づき賞' }
} as const;

/** 言葉を1つも登録していないユーザー（E2E 気づき無しユーザー）のセッショントークン。seed.sql の id はこれの SHA-256。 */
export const NO_WORDS_SESSION_TOKEN = 'e2enowordssessiontoken000000000';

/** 言葉の登録・削除を押して確かめる専用のユーザー（E2E 言葉登録ユーザー）のセッショントークン。seed.sql の id はこれの SHA-256。 */
export const WORDS_EDIT_SESSION_TOKEN = 'e2ewordseditsessiontoken000000';

/**
 * 馬の特徴メモ（Issue #255）。自分だけのもので、seed.sql の `horse_trait` に置いてある。
 * - 書いた状態: E2Eプレビューホース（`/horses/<id>`。予想画面では馬名の下の行のメモのアイコンから開く。馬名の Popover は基本情報だけ）
 * - 基本情報の無い馬: 印見本のレースの⑤アナウマスペシャル（改行入りの18行のメモ。フォントによらず枠からあふれる。全角9文字の馬名にアイコンが付く）
 * - 別のユーザーのメモ: 同じ2頭に置いてある。**どの画面にも出てはいけない。**
 * 書く・消す・下書き・失敗のテストは、メモを置いていない馬を使う。
 */
export const TRAIT_HORSE_ID = '01JE2EHORSEB00000000000000';
export const TRAIT_PREVIEW_BODY = ['東京の長い直線向き。', '右回りでは外に張るので割引。'] as const;
export const TRAIT_ONLY_BODY_HEAD = '距離延長で変わるタイプ。';
export const OTHER_USER_TRAIT_BODIES = [
	'他人の特徴メモ。見えてはいけない。',
	'他人のアナウマの特徴メモ。見えてはいけない。'
] as const;

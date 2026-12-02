<script lang="ts">
	import FinishTime from '#lib/components/FinishTime.svelte';
	import { gradedRaceKey, gradedRaceParam, isGraded } from '#lib/utils/graded-race.ts';
	import { deserialize, enhance } from '$app/forms';
	import { afterNavigate, pushState, refreshAll, replaceState } from '$app/navigation';
	import { page } from '$app/state';
	import { resolve } from '$app/paths';
	import ActualFlow from '#lib/components/ActualFlow.svelte';
	import AnswerCheck from '#lib/components/AnswerCheck.svelte';
	import FinishStatusLabel from '#lib/components/FinishStatusLabel.svelte';
	import HorseNumberBadge from '#lib/components/HorseNumberBadge.svelte';
	import DraftKeeper from '#lib/components/DraftKeeper.svelte';
	import InfoTip from '#lib/components/InfoTip.svelte';
	import HorseLink from '#lib/components/HorseLink.svelte';
	import HorseMemoRow from '#lib/components/HorseMemoRow.svelte';
	import JockeyLink from '#lib/components/JockeyLink.svelte';
	import JockeyTagBadges from '#lib/components/JockeyTagBadges.svelte';
	import RaceLaps from '#lib/components/RaceLaps.svelte';
	import Last3fBadge from '#lib/components/Last3fBadge.svelte';
	import MarkBadge from '#lib/components/MarkBadge.svelte';
	import RaceFlowDetails from '#lib/components/RaceFlowDetails.svelte';
	import RaceHeading from '#lib/components/RaceHeading.svelte';
	import SaveBar from '#lib/components/SaveBar.svelte';
	import SexAgeBadge from '#lib/components/SexAgeBadge.svelte';
	import TagPicker from '#lib/components/TagPicker.svelte';
	import { toast } from 'svelte-sonner';
	import { answerCheck } from '#lib/utils/answer.ts';
	import {
		currentEntry,
		EMPTY_LIVE,
		hasMemo,
		liveOf,
		withField,
		type LiveEntries
	} from '#lib/utils/entry-fields.ts';
	import { formatHorseWeight } from '#lib/utils/horse.ts';
	import { formatWinOdds } from '#lib/utils/odds.ts';
	import { horseNoteDigest, raceReviewSaveLabel, savedMessage } from '#lib/utils/note.ts';
	import { QuickSaver } from '#lib/utils/quick-save.svelte.ts';
	import { raceGoing, raceMeeting, raceSpec } from '#lib/utils/race-heading.ts';
	import { actualFlow, formatMargin, last3fRanks } from '#lib/utils/run-stats.ts';
	import { isAdmin } from '#lib/utils/role.ts';
	import RacePanels from '#lib/components/RacePanels.svelte';
	import RaceInformation from '#lib/components/RaceInformation.svelte';
	import EntryNoteEditor from '#lib/components/EntryNoteEditor.svelte';
	import QuickReview from '#lib/components/QuickReview.svelte';
	import InsightView from '#lib/components/InsightView.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import Zap from '@lucide/svelte/icons/zap';
	import EntryMemo from '#lib/components/EntryMemo.svelte';
	import HorseNoteContext from '#lib/components/HorseNoteContext.svelte';
	import PastRuns from '#lib/components/PastRuns.svelte';
	import PastRunsStrip from '#lib/components/PastRunsStrip.svelte';
	import PastRunsToggle from '#lib/components/PastRunsToggle.svelte';
	import { onMount, tick, untrack } from 'svelte';
	import { cn } from '#lib/utils.ts';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
	import { Textarea } from '#lib/components/ui/textarea/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	const admin = $derived(isAdmin(data.user));

	// 下書きの置き場。レースとユーザーで分ける（同じ端末を2人で使う場合に混ざらないように）。
	let formEl = $state<HTMLFormElement | null>(null);
	let keeper = $state<DraftKeeper | null>(null);
	/** 未保存の変更の件数（DraftKeeper が数える）。0 のあいだは保存ボタンを出さない。 */
	let dirtyCount = $state(0);
	/** 一括保存の送信中。保存ボタンを押せなくする。 */
	let saving = $state(false);
	const draftKey = $derived(`uma-memo:draft:review:${page.data.user?.id ?? '-'}:${data.race.id}`);

	const meeting = $derived(raceMeeting(data.race));
	// 頭数は予想画面と同じく、取得元の fieldSize があるときだけ末尾に足す（登録行数からは作らない）。
	const spec = $derived(
		raceSpec(data.race, data.race.fieldSize !== null ? [`${data.race.fieldSize}頭`] : [])
	);
	// 馬場状態・天候は条件の下の段に出す（ふりかえりだけ。予想の時点では決まらない）。
	const going = $derived(raceGoing(data.race));

	// 見出しの `⋯` メニューの項目。並びは予想画面の見出しと同じ（向こうの画面への導線が先、管理者の編集が後）。
	const links = $derived([
		{ href: resolve('/races/[id]/summary', { id: data.race.id }), label: '予想をまとめて見る' },
		...(isGraded(data.race.grade) && data.race.name
			? [
					{
						href: resolve('/graded-races/[name]', {
							name: gradedRaceParam(gradedRaceKey(data.race.name))
						}),
						label: '重賞のタイムライン'
					}
				]
			: []),
		{ href: resolve('/races/[id]/preview', { id: data.race.id }), label: '予想（過去メモを見る）' },
		...(admin
			? [{ href: resolve('/races/[id]/entries', { id: data.race.id }), label: '出走馬を編集' }]
			: [])
	]);

	// クイック入力の行。予想で付けた印を足す（読むだけ）。
	const quickRows = $derived(data.rows.map((r) => ({ ...r, mark: r.myPreview?.mark ?? null })));

	// 予想で付けた印と着順の突き合わせ。印の順（◎ → ×）に並べ直す。
	const answers = $derived(
		answerCheck(
			data.rows.map((r) => ({
				entryId: r.entryId,
				horseName: r.horseName,
				horseNumber: r.horseNumber,
				finishPosition: r.finishPosition,
				finishStatus: r.finishStatus,
				mark: r.myPreview?.mark ?? null
			}))
		)
	);

	// 上りの順位。走った全頭で数えるので、行ごとには出せない
	// （全頭の上りがそろっていないレースでは順位を出さない。→ last3fRanks）。
	const rows = $derived.by(() => {
		const ranks = last3fRanks(data.rows, data.race.fieldSize);
		return data.rows.map((r) => ({
			...r,
			last3fRank: ranks.get(r.entryId) ?? null,
			weightLabel: formatHorseWeight(r.horseWeight, r.horseWeightDiff),
			marginLabel: formatMargin(r.margin)
		}));
	});

	// 行の見出しの列（着順・札・オッズ）を出すかは、一覧全体で1つに決める（予想画面の badgeColumn と同じ）。
	// 行ごとに決めると、馬名の位置が行ごとにずれる。出すなら全行が同じ幅で取り、その行に値が無くても幅だけ取る。
	// 値が一覧の誰にも無いレースだけ、空の列で馬名を右へ押し出さないよう幅を取らない。
	const rankColumn = $derived(
		data.rows.some((r) => r.finishPosition !== null || r.finishStatus !== null)
	);
	const badgeColumn = $derived(data.rows.some((r) => r.bracket || r.horseNumber || r.sexAge));
	const oddsColumn = $derived(data.rows.some((r) => r.popularity !== null || r.odds !== null));

	// 4角とゴール前の実際の隊列。予想で展開を置いていなくても出す（走った全頭がそろったレースだけ）。
	const actual = $derived(actualFlow(data.rows, data.race));
	/** 実際の展開が予想の隊列を並べる局面。見立ての閉じた行には重ねて出さない。 */
	const shownInActual = $derived(
		(['corner4', 'finish'] as const).filter((p) => actual?.[p] && data.myRaceFlow?.[p].spots.length)
	);

	/**
	 * クイック入力（言葉を押すと、各馬のふりかえりメモの本文に入る）。同じページの中で画面を切り替える（浅いルーティング）。
	 * 履歴を1つ積み、`page.state.quickReview` が true のあいだ、ふりかえりのタブを隠してクイック入力を出す。
	 * 押した結果はふりかえりのフォームの欄（`body.{entryId}`）に書くので、戻った先にも最新が出て、下書きも今のまま効く。
	 * 保存はその馬の本文だけを自動で送る（`?/quick`。`QuickSaver` が馬ごとに1本にする）。**データは読み直さない**
	 * （`update`・`invalidateAll` を呼ぶと `page.state` が消えて、クイック入力が閉じ、履歴と食い違うため）。
	 */
	const quick = $derived(page.state.quickReview === true && data.rows.length > 0);
	let quickPanel = $state<QuickReview>();
	let quickWrap = $state<HTMLElement | null>(null);
	let quickEntry = $state<HTMLElement | null>(null);
	/** 自分で履歴を積んだか。積んだなら「戻る」は `history.back()`、深いリンクで開いたなら state を書き換えるだけ。 */
	let openedByPush = false;
	/** 開く前のスクロール位置。戻ったときに戻す。 */
	let scrollBefore = 0;

	function openQuick() {
		// 一括保存中は開かない。保存の update() が page.state を消すので、開いた直後に閉じて履歴と食い違う。
		if (saving) return;
		scrollBefore = window.scrollY;
		pushState('', { ...page.state, quickReview: true });
		openedByPush = true;
	}
	function closeQuick() {
		if (openedByPush) {
			openedByPush = false;
			history.back();
		} else {
			replaceState('', { ...page.state, quickReview: false });
		}
	}
	// 開いたら見出しへフォーカスしてクイック入力の上端へ。閉じたら（ブラウザの戻るも）控えた位置へ戻し、入口のボタンへフォーカス。
	let wasQuick = false;
	$effect(() => {
		const q = quick;
		untrack(() => {
			if (q === wasQuick) return;
			wasQuick = q;
			void tick().then(() => {
				if (q) {
					if (quickWrap) {
						window.scrollTo({
							top: quickWrap.getBoundingClientRect().top + window.scrollY,
							behavior: 'instant'
						});
					}
					quickPanel?.focusHeading();
				} else {
					window.scrollTo({ top: scrollBefore, behavior: 'instant' });
					quickEntry?.focus({ preventScroll: true });
				}
			});
		});
	});
	// 深いリンク（`?quick`）。予想画面の入口から来る。クエリを外した URL に置き換えて、クイック入力から始める。
	afterNavigate(({ from, to }) => {
		// 別のレースへ移ったら、積んだ履歴の控えを捨てる（state は SvelteKit が持つ）。
		if (from?.params?.id !== to?.params?.id) {
			openedByPush = false;
			// 別のレースで閉じたことにして、前のレースのスクロール位置を戻さない。
			wasQuick = page.state.quickReview === true;
		}
		if (!page.url.searchParams.has('quick')) return;
		const url = new URL(page.url.href);
		url.searchParams.delete('quick');
		openedByPush = false;
		replaceState(url, { ...page.state, quickReview: true });
	});

	/** いまのふりかえりメモの本文（入力中を含む）。クイック入力の行が、言葉が入っているかを決めるのに使う。 */
	const quickBodies = $derived(
		Object.fromEntries(
			data.rows.map((r) => [r.entryId, currentEntry(liveEntries, r.entryId, r.myNote).body])
		)
	);
	/** クイック入力で保存が通った本文（出走馬の id → 送った本文）。再読み込みするまで `data` は古いので、書きかけの判定に使う。 */
	let savedBodies = $state<Record<string, string>>({});
	/** 保存の応答がログイン切れ（ログイン画面への転送）だったか。次に保存が通ると false に戻す。 */
	let quickAuthExpired = $state(false);
	const loginHref = $derived(
		`${resolve('/login')}?redirect=${encodeURIComponent(page.url.pathname)}`
	);
	/** その馬の本文だけを `?/quick` へ送る。成功のときだけ true（失敗・例外・リダイレクトは false）。 */
	async function sendQuick(entryId: string, body: string): Promise<boolean> {
		try {
			const fd = new FormData();
			fd.set('entryId', entryId);
			fd.set('body', body);
			const res = await fetch(`${resolve('/races/[id]', { id: data.race.id })}?/quick`, {
				method: 'POST',
				body: fd,
				headers: { 'x-sveltekit-action': 'true' }
			});
			// ログイン切れは hooks が /login へ 302 するので、fetch が追ってログイン画面の HTML を受ける。
			if (res.redirected) return expired();
			let result;
			try {
				result = deserialize(await res.text());
			} catch {
				// JSON でない応答（ログイン画面など）。
				return expired();
			}
			if (result.type === 'redirect') return expired();
			if (result.type === 'success') quickAuthExpired = false;
			return result.type === 'success';
		} catch {
			return false;
		}
	}
	/** ログイン切れとして失敗を返す。入力は DraftKeeper の下書きに残る。 */
	function expired() {
		quickAuthExpired = true;
		return false;
	}
	const saver = new QuickSaver({
		send: sendQuick,
		onSaved: (entryId, body) => {
			// 送った本文を保存済みにする。送信中に書き足した分・ほかの欄は未保存のまま数える。
			keeper?.markSaved({ [`body.${entryId}`]: [body] });
			savedBodies[entryId] = body;
		}
	});
	/**
	 * ふりかえりで手で書いた未保存の本文がある馬（開いた中で先に知らせる）。言葉を選ぶと、書きかけも一緒に保存される。
	 * 保存中・失敗の馬は、言葉を選んだ結果なので書きかけとは言わない。
	 */
	const quickDrafts = $derived(
		Object.fromEntries(
			data.rows.map((r) => [
				r.entryId,
				quickBodies[r.entryId] !== (savedBodies[r.entryId] ?? r.myNote?.body ?? '') &&
					saver.status[r.entryId] !== 'saving' &&
					saver.status[r.entryId] !== 'error'
			])
		)
	);
	/**
	 * 失敗した馬（省けば全頭）を送り直す。送るのは**いまの本文**（失敗のあとにふりかえりで書き足していれば、それも入れる）。
	 * 最後に押した本文を控えて送り直すと、失敗のあとに書き足した分より古い本文で上書きしてしまうため。
	 */
	function retryQuick(entryId?: string) {
		const ids = entryId
			? [entryId]
			: Object.keys(saver.status).filter((id) => saver.status[id] === 'error');
		for (const id of ids) {
			if (saver.status[id] === 'error') saver.save(id, quickBodies[id] ?? '');
		}
	}
	/** 言葉を押した結果の本文を、ふりかえりのフォームの欄へ書く。`input` を投げて、件数・下書き・行のメモを今の経路で更新し、その馬の本文を保存する。 */
	function setBody(entryId: string, body: string) {
		const el = formEl?.elements.namedItem(`body.${entryId}`);
		if (!(el instanceof HTMLTextAreaElement)) return;
		el.value = body;
		el.dispatchEvent(new Event('input', { bubbles: true }));
		saver.save(entryId, body);
	}

	/**
	 * 言葉が0個のときの「おすすめの言葉をまとめて登録する」。設定画面の action（`?/addDefaults`）へ送る。
	 * ふりかえりの書きかけを消さないよう `update` は呼ばず、`refreshAll` で言葉だけ読み直す。
	 */
	const defaultsFormId = 'insight-defaults';
	let defaultsPending = $state(false);
	let defaultsError = $state<string | null>(null);

	const ta = 'mt-1 text-sm';

	/** 動くようになってから馬柱のトグルを出す（JS が無いと押しても何も起きない）。 */
	let hydrated = $state(false);
	onMount(() => {
		hydrated = true;
	});

	/**
	 * 馬柱の帯（PC・タブレットだけ。pages.md 4-2）を出すか。トグルが bind して、ブラウザに残した設定を読む。
	 * 見せる過去走がどの馬にも無ければ、トグルも帯も出さない。
	 */
	let strip = $state(false);
	const hasPastRuns = $derived(data.rows.some((r) => r.pastRuns.length > 0));
	const showStrip = $derived(strip && hasPastRuns);

	/**
	 * このレースで、画面で入力しているふりかえりの本文・札（保存前を含む）。行に出すメモを、
	 * 保存済みの値ではなくいま入力している値から出すために持つ（予想画面と同じ仕組み。pages.md 3）。
	 * 下書きの復元・hydration 前の入力の書き戻しも、欄に `input` / `change` を投げるので同じ経路で入る。
	 * 保存が通ったら空に戻し、保存済みの値（`data`）に任せる。別レースのものは無いものとして扱う。
	 */
	let live = $state<LiveEntries>(EMPTY_LIVE);
	/**
	 * いま入力欄を開いている行（出走馬の id → 開いているか）。入力欄は閉じていても DOM に残るので、これは見た目だけの状態。
	 * 保存が通ったら全部閉じて書いたメモの表示に戻し、別のレースへ移っても空に戻す（`live` と同じ扱い）。
	 */
	let editingRows = $state<Record<string, boolean>>({});
	/**
	 * 別のレースへ移ったら、入力の控えを空に戻す。フォームの中身は `{#key data.race.id}` で作り直され、
	 * 欄は保存済みの値に戻るため。戻さないと、A → B → A と戻ったときに、欄に無い古い入力が行に出る。
	 * 最初の1回は戻さない（hydration 前の入力の書き戻しを消さないため）。
	 */
	let liveFor = '';
	$effect.pre(() => {
		const id = data.race.id;
		if (liveFor && liveFor !== id) {
			live = EMPTY_LIVE;
			editingRows = {};
			saver.reset();
			savedBodies = {};
		}
		liveFor = id;
	});
	const liveEntries = $derived(liveOf(live, data.race.id));

	/**
	 * 本文・札の欄が変わったとき、いまの入力に反映する。**捕捉フェーズ（capture）で聞く。**
	 * 下書きの書き戻し（DraftKeeper）が欄に投げる `input` / `change` は泡立たないので、泡立ちを待つとフォームに届かない。
	 */
	function onField(e: Event) {
		const el = e.target;
		if (!formEl || !(el instanceof HTMLInputElement || el instanceof HTMLTextAreaElement)) return;
		live = withField(live, data.race.id, el.name, formEl.elements);
	}
</script>

<svelte:head><title>{data.race.name ?? data.race.course} — uma-memo</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-8 sm:px-6">
	<a
		href={resolve('/awaiting-review')}
		class="mb-2 inline-flex min-h-8 items-center text-sm text-muted-foreground hover:text-foreground hover:underline"
		>‹ ふりかえり待ち</a
	>
	<RaceHeading
		{meeting}
		name={data.race.name}
		grade={data.race.grade}
		startTime={data.race.startTime}
		{spec}
		{going}
		{links}
	/>

	<!-- 保存に失敗したときの文は、JS があれば保存ボタンの横に出す（SaveBar）。ここは JS が無いときだけ。 -->
	{#if form && 'message' in form && form.message}
		<noscript>
			<p
				class="mt-4 rounded-md border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-800"
				role="alert"
			>
				{form.message}
			</p>
		</noscript>
	{/if}

	<!-- 保存の知らせはトースト（下の use:enhance）。JS が無いときはトーストが出せないので、ここに出す。 -->
	{#if form && 'savedAt' in form}
		<noscript>
			<p
				class="mt-4 rounded-md border border-green-200 bg-green-50 px-3 py-2 text-sm text-green-800"
			>
				<!-- 件数は出さない。JS が無いと変えたメモを数えられず、未保存の件数も出ていない。 -->
				保存しました
			</p>
		</noscript>
	{/if}

	{#if data.rows.length === 0}
		<p class="mt-8 rounded-md border border-gray-200 p-4 text-sm text-gray-500">
			出走馬がまだ登録されていません。
			{#if admin}
				<a href={resolve('/races/[id]/entries', { id: data.race.id })} class="underline">
					出走馬を入力する
				</a>
			{/if}
		</p>
	{/if}

	<!-- 1画面・1送信でレース1本分のふりかえりが完結する（pages.md）。 -->
	<form
		method="POST"
		action="?/save"
		bind:this={formEl}
		use:enhance={() => {
			saving = true;
			// 送った値。送信中に書き足した分を「保存済み」に数えないため（DraftKeeper.clear）。
			const sent = keeper?.snapshot();
			return async ({ result, update }) => {
				try {
					// 送信中に書き足した分も入った、いまの値。update() で欄が描き直される前に取る。
					const late = keeper?.snapshot();
					// **reset: false が必須。** 既定の update() はフォームを reset() するが、
					// Svelte はテキストエリアを .value で更新するので defaultValue は空のまま。
					// リセットすると全欄が空になり、そのあとの再描画では値が変わっていない
					// メモが「変化なし」と判断されて描き直されない。
					// 結果、保存した直後に中身が消えたように見える。
					// このフォームは「空欄＝そのメモを消す」仕様なので、そこでもう一度
					// 保存すると本当に消える。表示はサーバーの data が正で、
					// フォームの初期値ではない。
					await update({ reset: false });
					// 保存が通ったら、入力した本文・札は保存済みの値になった。以降は data に任せる。
					// 送信中に書き足した分は、下の clear が欄へ書き戻すときの input / change で入り直す。
					if (result.type === 'success') {
						live = EMPTY_LIVE;
						editingRows = {};
						saver.reset();
						savedBodies = {};
					}
					// 保存が通ったときだけ下書きを捨てる。失敗したら残す
					// （電波が悪くて落ちた場合、書いたものを失わないため）。
					if (result.type === 'success') {
						const changed = (await keeper?.clear(sent, late)) ?? 0;
						toast.success(savedMessage(data.rows.length, changed));
					}
				} finally {
					saving = false;
				}
			};
		}}
		oninputcapture={onField}
		onchangecapture={onField}
		tabindex="-1"
		class="mt-8 outline-none"
	>
		<DraftKeeper
			bind:this={keeper}
			bind:dirtyCount
			busy={saver.busy}
			form={formEl}
			storageKey={draftKey}
		/>
		{#key data.race.id}
			<div hidden={quick}>
				<RacePanels label="ふりかえり">
					{#snippet information()}
						<RaceInformation
							race={data.race}
							graded={data.graded}
							today={data.today}
							sameCondition={data.sameCondition}
						/>
					{/snippet}
					<!-- クイック入力の入口。言葉を押すだけで各馬のふりかえりメモに入れる（戻るとここへ戻る）。JS が無いと動かないので出さない。 -->
					{#if hydrated && data.rows.length > 0}
						<div class="flex flex-col gap-1 sm:flex-row sm:items-center sm:gap-3">
							<Button
								bind:ref={quickEntry}
								type="button"
								variant="outline"
								aria-disabled={saving}
								class="min-h-11 w-full aria-disabled:opacity-50 sm:w-auto"
								onclick={openQuick}><Zap class="size-4" aria-hidden="true" />クイック入力</Button
							>
							<span class="text-xs text-muted-foreground">言葉を押すだけで、各馬のメモに入れる</span
							>
						</div>
					{/if}

					<!-- 答え合わせは書く欄より先に置く。何が外れたかを見てから書くほうが、
	     ふりかえりの中身が「次にどうするか」に向く。 -->
					{#if answers.length > 0}
						<div class="mt-6">
							<AnswerCheck {answers} />
						</div>
					{/if}

					<!-- 実際の展開は答え合わせのすぐ下。予想を置いていたら同じ欄で見比べる。 -->
					{#if actual}
						<div class="mt-6">
							<ActualFlow {actual} predicted={data.myRaceFlow} />
						</div>
					{/if}

					<!-- ラップは実際の展開の続き（どう流れたか → どんなペースだったか）。
	     出走馬がそろっていなくても出せる（レース全体の値）。 -->
					{#if data.race.laps && data.race.laps.length > 0}
						<!-- 実際の展開のすぐ下なら続きとして詰め、実際の展開が無いときはほかの欄と同じ間隔にする。 -->
						<div class={actual ? 'mt-3' : 'mt-6'}>
							<RaceLaps
								laps={data.race.laps}
								distance={data.race.distance}
								predictedPace={data.myRaceFlow?.pace ?? null}
							/>
						</div>
					{/if}

					<section
						class={(hydrated && data.rows.length > 0) ||
						answers.length > 0 ||
						actual ||
						(data.race.laps?.length ?? 0) > 0
							? 'mt-6'
							: undefined}
					>
						<!-- 開催前に書いた見立てを上に置く。**読むだけ。** 結果を見たあとで
			     書き換えられると、事前と事後を別の行にした意味が無くなる。
			     直したいときは予想画面へ戻る。 -->
						{#if data.myRacePreview?.body || data.myRaceFlow}
							<div class="mb-4 rounded-md border border-sky-200 bg-sky-50/60 px-3 py-2">
								<p class="text-xs font-semibold text-sky-900">開催前の見立て</p>
								{#if data.myRacePreview?.body}
									<p class="mt-0.5 text-sm leading-relaxed whitespace-pre-wrap text-sky-950">
										{data.myRacePreview.body}
									</p>
								{/if}
								<!-- 展開の予想は盤面が場所を取るので畳んでおく。結果と見比べたいときに開く。 -->
								{#if data.myRaceFlow}
									<!-- 白い面に載せる。空色の面の上だと、隊列の補足の灰色が 4.5:1 に届かない。 -->
									<div class="mt-1 rounded-md bg-background px-2 py-1">
										<!-- 実際の展開の欄が予想の隊列を並べている局面（4角・ゴール前）は、閉じた行に重ねて出さない。 -->
										<RaceFlowDetails
											flow={data.myRaceFlow}
											level="h3"
											titleClass="text-xs"
											hideDigest={shownInActual}
										/>
									</div>
								{/if}
								<a
									href={resolve('/races/[id]/preview', { id: data.race.id })}
									class="mt-1 inline-block text-xs text-sky-800 underline-offset-2 hover:underline"
								>
									予想画面で直す
								</a>
							</div>
						{/if}

						<div class="flex items-center gap-x-1">
							<h2 class="text-sm font-semibold text-gray-500">レースのメモ</h2>
							<InfoTip label="レースのメモ" text="ペース、馬場、展開など「レースの性質」" />
						</div>
						<Textarea
							name="raceNoteBody"
							rows={3}
							aria-label="レースのメモ"
							placeholder="前半緩くて上がり勝負。内有利。"
							class={ta}
							value={data.myRaceNote?.body ?? ''}
						/>
					</section>

					{#if data.rows.length > 0}
						<!-- 馬柱の帯を出すときは、この塊（見出しの行と一覧の枠）だけ左右へ広げる（lg 以上）。main とナビの幅は変えない。 -->
						<section class={cn('mt-8', showStrip && 'lg:-mx-28 xl:-mx-48')}>
							<!-- 馬柱のトグルは見出しの行の右端。出るのは JS が動いてからなので、高さ（min-h-8）を先に取っておく。 -->
							<div
								class={cn('flex items-center justify-between gap-2', hasPastRuns && 'md:min-h-8')}
							>
								<h2 class="text-sm font-semibold text-gray-500">出走馬</h2>
								{#if hydrated && hasPastRuns}
									<PastRunsToggle bind:pressed={strip} />
								{/if}
							</div>
							<!-- 予想画面の人気・オッズは取得時点の値。ここは結果として入った確定の値なので、見分けられるよう添える。 -->
							{#if oddsColumn}
								<p class="mt-1 text-xs text-muted-foreground">人気・単勝オッズは確定の値</p>
							{/if}

							<!-- 出走馬は1枚の枠に、区切り線で行を並べる（予想画面と同じ）。 -->
							<div class="mt-2 overflow-hidden rounded-xl border">
								<ul class="divide-y">
									{#each rows as r (r.entryId)}
										{@const digest = horseNoteDigest(r.history, r.pastRuns, data.race.date)}
										{@const preview = r.myPreview}
										{@const review = currentEntry(liveEntries, r.entryId, r.myNote)}
										{@const hasPreview = !!preview && hasMemo(preview)}
										{@const hasReview = hasMemo(review)}
										<li
											id="entry-{r.entryId}"
											class={cn(
												'scroll-mt-4 p-3',
												showStrip && 'lg:grid lg:grid-cols-12 lg:gap-x-3'
											)}
										>
											<!-- 馬柱の帯を出すとき、lg 以上は左（見出し・残り）と右（帯）の2列にする。
										     DOM の順は 見出し → 帯 → 残り（読む順を保つ）。 -->
											<div class={showStrip ? 'lg:col-span-5 lg:col-start-1' : undefined}>
												<!-- 見出しの行は、予想画面と同じ「縦に段を持つ列を横に並べた表」にする。
								     着順 | 札（枠・馬番 / 性齢）| 名前（1段目: 馬名・人気・単勝・印 / 2段目: 騎手・馬体重 / 騎手の札 / 走りの数字）。
								     予想画面の行と、札・馬名・人気・単勝・印が同じ位置に来るので、予想で見た並びのまま結果を読める。
								     - 列の幅は着順・札・オッズ・印を固定して、残りを馬名に渡す。着順が無い馬（取消・中止）や桁の違う馬でも、
								       上下の行と位置がずれない。
								     - 着順は左端の独立した列。スマホでは馬名の幅が狭くなり、長い馬名は … で切れる（承知のうえ）。
								     - **2段目から下は、オッズと印の列の下まで広げて行の右端まで使う。** ふりかえりのオッズの列は1段しか使わない
								       （複勝が無い）ので、その下は空いている。ここを使わないと、スマホ（390px）では名前の列が約124pxしかなく、
								       騎手・馬体重・着差・上りが折り返して段が増える。
								       左端は札の列の右のまま（2段目は性齢の札の高さにそろう）。
								     - 各段は高さ 24px（h-6 / leading-6 / min-h-6）、段の間は gap-1 にして、札の列の2段（枠・馬番 / 性齢）とそろえる。
								     - 騎手の札（芝巧者）は騎手の下の段に置く（人が選んだ）。札がある騎手だけ段が増える。
								     - 最後の段は上りと着差などの数字。人気は右のオッズの列にある。
								     - DOM の順は読む順（着順 → 札 → 馬名 → 人気 → 単勝 → 印 → 騎手 → 馬体重 → 騎手の札 → 着差・上り・通過順・タイム）。
								       1段目を左から右へ読み、次の段へ進む。 -->
												<div class="flex items-start gap-x-1.5">
													<!-- 着順の列。出すかは一覧全体で1つに決める（rankColumn）。出すなら全行が w-8 で取り、
								     着順の無い馬も幅だけ取る。行ごとに決めると、馬名の位置が行ごとにずれる。 -->
													{#if rankColumn}
														<span
															class="w-8 shrink-0 text-sm leading-6 font-bold whitespace-nowrap"
														>
															{#if r.finishPosition}{r.finishPosition}着{:else}<FinishStatusLabel
																	status={r.finishStatus}
																	class="font-normal"
																/>{/if}
														</span>
													{/if}

													<!-- 札の列（w-11 は枠・馬番の札の幅）。予想画面と同じ札で、枠と馬番は1つの札、その下に性齢の札。
								     枠の色が無いと「内の馬で決まったのか」がひと目で読めない。
								     札の列を出すかは一覧全体で1つに決める（badgeColumn。理由は着順の列と同じ）。 -->
													{#if badgeColumn}
														<span class="flex w-11 shrink-0 flex-col items-start gap-1">
															<HorseNumberBadge bracket={r.bracket} horseNumber={r.horseNumber} />
															<span class="flex h-6 items-center">
																<SexAgeBadge sex={r.sex} label={r.sexAge} />
															</span>
														</span>
													{/if}

													<div class="flex min-w-0 flex-1 flex-col gap-1">
														<!-- 1段目。馬名の幅は札の列からオッズの列までの間（予想画面と同じ）。 -->
														<div class="flex items-start gap-x-1.5">
															<!-- 馬名の幅の取り方（flex-1）は外側の要素に持たせ、ボタンは馬名の幅だけにする。
										     ボタンが伸びると、基本情報の枠がその幅の中央に付いて馬名から離れ、右の空白を押しても開いてしまう。 -->
															<div class="flex min-w-0 flex-1">
																<HorseLink
																	horseId={r.horseId}
																	name={r.horseName}
																	profile={r}
																	class="flex max-w-full leading-6 font-medium hover:underline"
																/>
															</div>

															<!-- オッズ。列の幅は予想画面と同じ（w-21）。確定の人気（w-10）と単勝（w-9）を右に寄せる。
										     予想画面の2段目（複勝）は置かない：確定の複勝はデータに無い。
										     出すかは一覧全体で1つ（oddsColumn）。取消の馬（人気も値も無い）も空のセルで幅を保つ。 -->
															{#if oddsColumn}
																<div
																	class="flex w-21 shrink-0 flex-col items-end gap-1 text-xs leading-6 font-medium text-foreground"
																>
																	<span class="flex justify-end gap-x-1.5">
																		<span class="w-10 text-right">
																			{#if r.popularity}{r.popularity}人気{/if}
																		</span>
																		<span class="w-9 text-right font-mono">
																			<span class="sr-only">単勝</span>{formatWinOdds(r.odds)}
																		</span>
																	</span>
																</div>
															{/if}

															<!-- 印の場所は、印が無くても取っておく。印の有無でオッズの位置が変わらないように。 -->
															<span class="flex size-6 shrink-0">
																<MarkBadge mark={r.myPreview?.mark ?? null} />
															</span>
														</div>

														<!-- 馬名の下の1行。自分のメモのアイコンと、このレースに合う札（前回の札はふりかえりには出さない）。どちらも無い馬は行ごと出さない。 -->
														<HorseMemoRow
															horseId={r.horseId}
															name={r.horseName}
															trait={r.horseTrait}
															matches={r.horseTraitMatches}
														/>

														<!-- 2段目。騎手と馬体重。騎手の画面へのリンクは、予想画面と同じく下線（点線）を常に出してリンクと分かるようにする。
									     幅が足りなければ折り返す。 -->
														{#if r.jockey || r.weightLabel}
															<span class="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
																{#if r.jockey}
																	<JockeyLink
																		name={r.jockey}
																		summary={r.jockeySummary}
																		class="inline-flex min-h-6 max-w-full items-center text-sm leading-6 text-muted-foreground underline decoration-dotted underline-offset-2 hover:decoration-solid"
																	/>
																{/if}
																{#if r.weightLabel}
																	<span
																		class="inline-flex min-h-6 items-center font-mono text-xs text-muted-foreground"
																	>
																		<span class="sr-only">馬体重</span>{r.weightLabel}
																	</span>
																{/if}
															</span>
														{/if}

														<!-- 騎手の札（芝巧者）。騎手の下に段を作って出す（人が選んだ）。騎手の隣に置くと、
									     スマホで馬体重が次の行へ押し出される。このレースに合う札が無い騎手は段ごと出さない。 -->
														{#if r.jockey && r.jockeyCourseTags.length > 0}
															<JockeyTagBadges tags={r.jockeyCourseTags} class="min-h-6" />
														{/if}

														<!-- 走りを読むための数字。着順と上りのタイムだけでは「前で粘ったのか、
									     後ろから届いたのか」「上りが速かったのか」が読めない。着差で「どれだけ負けたか」を足す。
									     上りの1〜3位は色の札で強調する（Last3fBadge）。位置取りはコーナーの通過順（`5-5-4-2`）を
									     取得元の表記のまま出す（人が選んだ。4角だけでなく道中の動きも読める）。
									     どれも無い馬（取消）は段ごと出さない。 -->
														{#if r.marginLabel || r.last3f !== null || r.passing || r.finishTime}
															<p
																class="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-muted-foreground"
															>
																{#if r.marginLabel}<span class="whitespace-nowrap"
																		><span class="sr-only">着差</span>{r.marginLabel}</span
																	>{/if}
																<Last3fBadge last3f={r.last3f} rank={r.last3fRank} />
																{#if r.passing}<span class="font-mono whitespace-nowrap"
																		><span class="sr-only">通過順</span>{r.passing}</span
																	>{/if}
																{#if r.finishTime}<FinishTime
																		time={r.finishTime}
																		record={r.record}
																	/>
																{/if}
															</p>
														{/if}
													</div>
												</div>
											</div>

											{#if showStrip}
												<div
													class="mt-2 hidden md:block lg:col-span-7 lg:col-start-6 lg:row-span-2 lg:row-start-1 lg:mt-0"
												>
													<PastRunsStrip runs={r.pastRuns} horseName={r.horseName} />
												</div>
											{/if}

											<div class={showStrip ? 'lg:col-span-5 lg:col-start-1' : undefined}>
												<!-- 詳細情報は予想画面と同じ。行の直下に畳む。 -->
												<details class="group/detail mt-1">
													<summary
														class="flex min-h-11 cursor-pointer list-none items-center justify-between gap-2 rounded-md text-xs text-muted-foreground focus-visible:ring-2 focus-visible:ring-ring focus-visible:outline-none [&::-webkit-details-marker]:hidden"
														><span
															><span class="sr-only">{r.horseName}の</span
															>詳細情報（メモ・直近5走）</span
														><ChevronDown
															class="size-4 shrink-0 group-open/detail:rotate-180"
														/></summary
													>
													<div class="grid gap-3 pb-2">
														<HorseNoteContext
															horseId={r.horseId}
															notes={digest.recent}
															moreCount={digest.moreCount}
															jockey={r.jockey}
															summary={r.jockeySummary}
														/>
														<div class="rounded-lg bg-muted/50 p-3">
															<PastRuns runs={r.pastRuns} />
														</div>
													</div>
												</details>

												<!-- 走る前にこの馬をどう見ていたか。**読むだけ**（直すのは予想画面）。
									     印は見出しにある。本文も札も無いときは出さない。 -->
												{#if hasPreview && preview}
													<div class="mt-1">
														<EntryMemo kind="出走前" body={preview.body} tags={preview.tags} />
													</div>
												{/if}

												<!-- 以前に残した気づき（いまは新しく作らない）。**読むだけ**。残した馬にだけ出し、無い馬には何も出さない。 -->
												{#if r.insight}
													<div class="mt-2">
														<InsightView
															words={r.insight.words.map((word) => ({ word }))}
															memo={r.insight.memo}
															clamp
														/>
													</div>
												{/if}

												<!-- いま入力しているふりかえりのメモを、札付きでそのまま出す。押すとその場で入力欄が開く（見出しで折りたためる）。 -->
												{#snippet memo()}
													<EntryMemo kind="ふりかえり" body={review.body} tags={review.tags} />
												{/snippet}

												<EntryNoteEditor
													label="ふりかえりメモ"
													horseName={r.horseName}
													hasMemo={hasReview}
													bind:editing={
														() => !!editingRows[r.entryId], (v) => (editingRows[r.entryId] = v)
													}
													{memo}
												>
													<Textarea
														name="body.{r.entryId}"
														rows={2}
														aria-label="{r.horseName}のメモ"
														placeholder="直線で外に出してから一完歩が速い。"
														class="text-sm"
														value={r.myNote?.body ?? ''}
													/>
													<TagPicker name="tags.{r.entryId}" values={r.myNote?.tags ?? []} />
												</EntryNoteEditor>
											</div>
										</li>
									{/each}
								</ul>
							</div>
						</section>
					{/if}
				</RacePanels>
			</div>
			{#if quick}
				<div bind:this={quickWrap} class="mt-6">
					<QuickReview
						bind:this={quickPanel}
						rows={quickRows}
						bodies={quickBodies}
						registered={data.insightWords}
						onchange={setBody}
						onclose={closeQuick}
						{defaultsFormId}
						{defaultsPending}
						{defaultsError}
						status={saver.status}
						drafts={quickDrafts}
						failed={saver.failed}
						busy={saver.busy}
						onretry={retryQuick}
						authExpired={quickAuthExpired}
						{loginHref}
					/>
				</div>
			{/if}
		{/key}
		<!-- クイック入力のあいだは出さない。保存はクイック入力の中で済み、状態は下の帯に出るため
		     （一括保存の update() は invalidateAll で page.state を消し、開いたまま保存すると履歴と食い違う）。 -->
		{#if !quick}
			<SaveBar
				{dirtyCount}
				label={raceReviewSaveLabel(data.rows.length)}
				pending={saving || saver.busy}
				message={form && 'message' in form ? form.message : null}
			/>
		{/if}
	</form>

	<!-- おすすめの言葉の送り先。これも大きいフォームの**外**に置く（入れ子にしない）。 -->
	<form
		id={defaultsFormId}
		method="POST"
		action="{resolve('/settings/insight-words')}?/addDefaults"
		use:enhance={({ cancel }) => {
			if (defaultsPending) {
				cancel();
				return;
			}
			defaultsPending = true;
			defaultsError = null;
			return async ({ result }) => {
				try {
					if (result.type === 'success') {
						// invalidateAll は page.state を消す（クイック入力が閉じる）ので、state を残す refreshAll で読み直す。
						try {
							await refreshAll();
						} catch {
							defaultsError =
								'言葉の登録は済みましたが、読み直せませんでした。ページを読み込み直してください。';
						}
						const n = (result.data?.addedDefaults as string[] | undefined)?.length ?? 0;
						toast.success(
							`おすすめの言葉を${n}個登録しました` +
								(result.data?.limited ? '。上限に達したため、残りは登録していません' : '')
						);
					} else if (result.type === 'failure') {
						defaultsError =
							(result.data?.message as string | undefined) ??
							'おすすめの言葉の登録を確認できませんでした。時間をおいてもう一度試してください。';
					} else {
						defaultsError =
							'おすすめの言葉の登録を確認できませんでした。時間をおいてもう一度試してください。';
					}
				} finally {
					defaultsPending = false;
				}
			};
		}}
	></form>
</main>

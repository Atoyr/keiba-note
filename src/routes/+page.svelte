<script lang="ts">
	import { resolve } from '$app/paths';
	import GradeBadge from '#lib/components/GradeBadge.svelte';
	import AwaitingReviewRow from '#lib/components/AwaitingReviewRow.svelte';
	import InfoTip from '#lib/components/InfoTip.svelte';
	import LandingPage from '#lib/components/LandingPage.svelte';
	import NoteMenu from '#lib/components/NoteMenu.svelte';
	import RacePlace from '#lib/components/RacePlace.svelte';
	import ShareControl from '#lib/components/ShareControl.svelte';
	import SharedBadge from '#lib/components/SharedBadge.svelte';
	import KindBadge from '#lib/components/KindBadge.svelte';
	import TagBadges from '#lib/components/TagBadges.svelte';
	import { isReviewNote, noteHeading, noteHeadingParts } from '#lib/utils/note.ts';
	import { raceProgress, type ProgressTone } from '#lib/utils/dashboard.ts';
	import { formatDateShort, opensReview } from '#lib/utils/date.ts';
	import { ALL_RACES_QUERY } from '#lib/utils/race-filter.ts';
	import { isAdmin } from '#lib/utils/role.ts';
	import type { PageData, PageProps } from './$types';

	let { data }: PageProps = $props();

	/** 今週・過去のレースの1行。ログイン時の `data` から取る（画面はサーバーの型を import しない）。 */
	type RaceRow = Extract<PageData, { landing: false }>['thisWeek'][number];

	const admin = $derived(isAdmin(data.user));

	/*
	 * 未ログインなら紹介ページだけを出し、下のダッシュボードは描かない（`load` も何も引いていない）。
	 * スクリプトと snippet からは `data.landing` で絞れないので、使う値をここで取り出しておく。
	 */
	const today = $derived(data.landing ? '' : data.today);

	const weekLabel = $derived(
		data.landing ? '' : `${formatDateShort(data.week.start)} 〜 ${formatDateShort(data.week.end)}`
	);

	/**
	 * レースの行き先。結果が出たもの・ふりかえりを書いたものはふりかえりへ、
	 * それ以外は予想画面へ（→ `opensReview`）。
	 */
	const raceHref = (id: string, race: { date: string; resultCount: number }, reviewed = false) =>
		opensReview(race, today, reviewed)
			? resolve('/races/[id]', { id })
			: resolve('/races/[id]/preview', { id });

	/** 進み具合の札の色。済んだものは緑、残っている宿題は黄、手つかずは地の色。 */
	const PROGRESS_TONE: Record<ProgressTone, string> = {
		done: 'border-emerald-200 bg-emerald-50 text-emerald-900',
		todo: 'border-amber-300 bg-amber-50 text-amber-900',
		none: 'border-gray-200 text-gray-500'
	};

	/** 本文の1行目。注目馬の行では「なぜ買い（消し）か」を一言だけ思い出せればよい。 */
	const firstLine = (body: string) => body.trim().split(/\r?\n/)[0];
</script>

<!-- 今週も過去も同じ行。違うのは並び順と、どの窓から取ってくるかだけ。 -->
{#snippet raceList(races: RaceRow[])}
	<ul class="mt-2 divide-y divide-gray-200 border-y border-gray-200">
		{#each races as r (r.id)}
			<li>
				<!-- 今週の枠には開催前・結果待ちのレースが普通に入る。結果が出るまでは予想画面へ送る。
				     ふりかえりを書いたレースは、札（ふりかえり済）と行き先をそろえてふりかえりへ。 -->
				<a
					href={raceHref(r.id, r, r.reviewCount > 0 || r.insightCount > 0)}
					class="flex flex-wrap items-baseline gap-x-2 gap-y-1 py-2.5 text-sm hover:bg-gray-50"
				>
					<span class="font-mono text-gray-500">{r.date}</span>
					<RacePlace course={r.course} raceNumber={r.raceNumber} />
					<!-- 名前だけでは格が分からない重賞がある。名前を読む前に格が目に入るよう、前に置く。 -->
					<GradeBadge grade={r.grade} />
					<span class="font-medium">{r.name ?? ''}</span>
					<!-- 「メモ 3」では何が済んで何が残っているかが読めないので、種類で言う。 -->
					{#each raceProgress(r, today) as p (p.label)}
						<span class="rounded border px-1.5 text-[11px] leading-5 {PROGRESS_TONE[p.tone]}">
							{p.label}
						</span>
					{/each}
				</a>
			</li>
		{/each}
	</ul>
{/snippet}

<svelte:head>
	{#if data.landing}
		<title>uma-memo — 競馬の観戦メモ</title>
		<meta
			name="description"
			content="競馬の観戦メモを、レース単位／馬単位でふりかえる。出馬表に印とメモ、展開の予想、レース後の答え合わせ、馬ごとのタイムライン。書いたメモは既定で非公開です。"
		/>
	{:else}
		<title>uma-memo</title>
	{/if}
</svelte:head>

{#if data.landing}
	<LandingPage />
{:else}
	<main class="mx-auto max-w-3xl px-6 py-8">
		<!-- トップを開けばここに来るのは自明なので、画面には出さない。見出しの段は読み上げのために残す。 -->
		<h1 class="sr-only">ダッシュボード</h1>

		<!-- 予想したのに答え合わせをしていないレース。開いて最初に見つけられるよう先頭に置き、
		     今週・先週に絞る。古い宿題は「すべて見る」の一覧で週の行を開く。枠は無くても出す（入口を消さない）。 -->
		<section aria-labelledby="awaiting-heading">
			<div class="flex flex-wrap items-center gap-x-1 gap-y-1">
				<h2 id="awaiting-heading" class="text-sm font-semibold text-muted-foreground">
					ふりかえり待ち
				</h2>
				<InfoTip label="ふりかえり待ち" text="予想したレースの答え合わせ" />
				<a
					href={resolve('/awaiting-review')}
					class="ms-auto py-1 text-sm text-muted-foreground hover:underline"
				>
					<span class="sr-only">ふりかえり待ちを</span>すべて見る →
				</a>
			</div>

			{#if data.awaiting.thisWeek || data.awaiting.lastWeek}
				{#each [{ label: '今週', group: data.awaiting.thisWeek }, { label: '先週', group: data.awaiting.lastWeek }] as g (g.label)}
					{#if g.group}
						<h3 class="mt-3 text-xs font-semibold text-muted-foreground">
							{g.label}
							{formatDateShort(g.group.week.start)} 〜 {formatDateShort(g.group.week.end)}
						</h3>
						<ul class="mt-2 grid gap-2">
							{#each g.group.races as r (r.id)}
								<li><AwaitingReviewRow {...r} /></li>
							{/each}
						</ul>
					{/if}
				{/each}
			{:else}
				<p class="mt-2 text-sm text-muted-foreground">今週・先週のふりかえり待ちはありません。</p>
			{/if}

			{#if data.awaiting.olderCount > 0 && data.awaiting.olderWeekStart}
				<p class="mt-2 text-sm">
					<!-- 押して1回で、いちばん新しい古い週の宿題が出る。 -->
					<!-- eslint-disable svelte/no-navigation-without-resolve -- パスは resolve() で組み、クエリを足しているだけ（frontend.md 第3章） -->
					<a
						href={`${resolve('/awaiting-review')}?week=${data.awaiting.olderWeekStart}`}
						class="text-muted-foreground underline"
					>
						それより前のふりかえり待ちが {data.awaiting.olderCount} 件あります →
					</a>
					<!-- eslint-enable svelte/no-navigation-without-resolve -->
				</p>
			{/if}
		</section>

		<!-- 次に知りたいのは「今週どの馬を狙うか」。自分が付けた結論の札から組む。 -->
		<section class="mt-8">
			<div class="flex flex-wrap items-center gap-x-1 gap-y-1">
				<h2 class="text-sm font-semibold text-gray-500">今週出走する注目馬</h2>
				<InfoTip label="今週出走する注目馬" text="次走買い・次走消しを付けた馬" />
			</div>

			{#if data.watchlist.length === 0}
				<p class="mt-2 text-sm text-gray-500">
					ふりかえりや近況メモで「次走買い」「次走消し」を付けた馬が今週出走すると、ここに並びます。
				</p>
			{:else}
				<ul class="mt-2 grid gap-2">
					{#each data.watchlist as w (w.entryId)}
						<li
							class="rounded-lg border p-3 {w.verdict === 'buy'
								? 'border-red-200 bg-red-50/40'
								: 'border-gray-200'}"
						>
							<div class="flex flex-wrap items-baseline gap-x-2 gap-y-1 text-sm">
								<TagBadges tags={[w.verdict === 'buy' ? '次走買い' : '次走消し']} />
								<a
									href={resolve('/horses/[id]', { id: w.horseId })}
									class="font-medium hover:underline"
								>
									{w.horseName}
								</a>
								<a
									href={raceHref(w.raceId, { date: w.raceDate, resultCount: w.resultCount })}
									class="text-gray-600 hover:underline"
								>
									{formatDateShort(w.raceDate)}
									{w.course}{w.raceNumber ?? ''}R {w.raceName ?? ''}
									{#if w.horseNumber}<span class="font-mono">{w.horseNumber}番</span>{/if}
								</a>
							</div>
							<!-- 札を付けたときのメモ。なぜ買い（消し）と判断したかを1行だけ。 -->
							<p class="mt-1 flex flex-wrap items-baseline gap-x-2 text-xs text-gray-600">
								<span class="font-mono text-gray-500">{w.noteOccurredAt}</span>
								{#if w.noteBody.trim()}
									<span class="line-clamp-1">{firstLine(w.noteBody)}</span>
								{/if}
								<TagBadges tags={w.reasons} />
							</p>
						</li>
					{/each}
				</ul>
			{/if}
		</section>

		<!-- 推しの馬の、まだ走り終えていない出走。今週に限らず、登録済みの先のレースまで出す。
		     推しにする・外すのは馬の画面。推しがいないうちは、どこで推しにするかを案内する。 -->
		<section class="mt-8">
			<div class="flex flex-wrap items-center gap-x-1 gap-y-1">
				<h2 class="text-sm font-semibold text-muted-foreground">推しの出走予定</h2>
				<InfoTip label="推しの出走予定" text="推しにした馬の、登録済みのレース" />
			</div>

			{#if data.favorites.runs.length === 0 && data.favorites.idle.length === 0}
				<p class="mt-2 text-sm text-muted-foreground">
					<a href={resolve('/horses')} class="underline">馬</a>
					の画面で星のボタンを押すと、その馬の出走予定がここに並びます。
				</p>
			{:else}
				{#if data.favorites.runs.length === 0}
					<p class="mt-2 text-sm text-muted-foreground">推しの馬の出走予定はまだありません。</p>
				{:else}
					<ul class="mt-2 divide-y border-y">
						{#each data.favorites.runs as f (f.entryId)}
							<li class="flex flex-wrap items-baseline gap-x-2 gap-y-1 py-2.5 text-sm">
								<!-- 今週に限らない枠なので年まで出す（年をまたぐ登録があっても読み違えない）。 -->
								<span class="font-mono text-muted-foreground">{f.raceDate}</span>
								<a
									href={resolve('/horses/[id]', { id: f.horseId })}
									class="font-medium hover:underline"
								>
									{f.horseName}
								</a>
								<a
									href={raceHref(f.raceId, { date: f.raceDate, resultCount: f.resultCount })}
									class="flex flex-wrap items-baseline gap-x-2 hover:underline"
								>
									<RacePlace course={f.course} raceNumber={f.raceNumber} />
									<GradeBadge grade={f.grade} />
									<span>{f.raceName ?? ''}</span>
								</a>
								{#if f.horseNumber}
									<span class="font-mono text-muted-foreground">{f.horseNumber}番</span>
								{/if}
							</li>
						{/each}
					</ul>
				{/if}
				<!-- 出走予定の無い推しの名前は並べない。推しの一覧（馬一覧の「推し馬のみ」）で探せる。 -->
				<p class="mt-2">
					<a
						href="{resolve('/horses')}?favorite=1"
						class="text-sm text-muted-foreground hover:underline">推しの馬をすべて見る →</a
					>
				</p>
			{/if}
		</section>

		<section id="this-week-races" class="mt-8">
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
				<h2 class="text-sm font-semibold text-gray-500">今週のレース</h2>
				<span class="text-xs text-gray-500">{weekLabel}</span>
				<span class="flex-1"></span>
				{#if admin}
					<a href={resolve('/races/new')} class="text-sm text-gray-600 hover:underline">＋ 登録</a>
				{/if}
			</div>

			{#if data.thisWeek.length === 0}
				<p class="mt-2 text-sm text-gray-500">今週のレースはまだ登録されていません。</p>
			{:else}
				{@render raceList(data.thisWeek)}
			{/if}
		</section>

		<section class="mt-8">
			<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
				<h2 class="text-sm font-semibold text-gray-500">過去のレース</h2>
				<span class="text-xs text-gray-500">直近{data.pastWeeks}週</span>
			</div>

			{#if data.past.length === 0}
				<p class="mt-2 text-sm text-gray-500">
					直近{data.pastWeeks}週に終わったレースはありません。
				</p>
			{:else}
				{@render raceList(data.past)}
			{/if}
		</section>

		<p class="mt-4 text-sm">
			<!-- 「すべて」と名乗るので、一覧の既定（今年の重賞）ではなく全件へ。 -->
			<!-- eslint-disable svelte/no-navigation-without-resolve -- パスは resolve() で組み、クエリを足しているだけ（frontend.md 第3章） -->
			<a href={`${resolve('/races')}${ALL_RACES_QUERY}`} class="text-gray-600 hover:underline">
				すべてのレースを見る →
			</a>
			<!-- eslint-enable svelte/no-navigation-without-resolve -->
		</p>

		<section class="mt-10" aria-labelledby="recent-notes-heading">
			<h2 id="recent-notes-heading" class="text-sm font-semibold text-gray-500">最近のメモ</h2>

			{#if data.notes.length === 0}
				<div class="mt-6 rounded-md border border-gray-200 p-4">
					<p class="text-sm text-gray-600">まだメモがありません。</p>
					{#if admin}
						<p class="mt-2 text-sm text-gray-500">
							<a href={resolve('/races/new')} class="underline">レースを登録</a>
							→ 出走馬を入力 → ふりかえり、の順で書けます。
						</p>
					{:else}
						<p class="mt-2 text-sm text-gray-500">
							<a href={resolve('/races')} class="underline">レース</a>
							から書きたいレースを開くと、その場でメモを書けます。
						</p>
					{/if}
				</div>
			{:else}
				<ol class="mt-6 space-y-5">
					{#each data.notes as n (n.id)}
						{@const h = noteHeading(n)}
						<li class="border-l-2 border-gray-200 pl-4">
							<div class="flex flex-wrap items-baseline gap-x-2 text-sm">
								<span class="font-mono text-gray-500">{n.occurredAt}</span>
								<KindBadge label={h.kindLabel} />
								{#if n.raceId}
									{@const p = noteHeadingParts(n)}
									<!-- レース紐付きのメモは occurred_at がレース日なので、それと結果の有無で振り分けられる。
									     ふりかえりのメモは、それが書いてあるふりかえりへ。
									     格は「(G2)」の文字ではなく札で、上のレース欄と同じくレース名の前に出す（pages.md）。 -->
									<a
										href={raceHref(
											n.raceId,
											{ date: n.occurredAt, resultCount: n.resultCount },
											isReviewNote(n.kind)
										)}
										class="hover:underline"
									>
										{#if n.horseName}{n.horseName}{/if}
										{p.place ?? ''}
										<GradeBadge grade={p.grade} />
										{p.raceName ?? ''}
										{p.result ?? ''}
									</a>
								{:else}
									<span>{h.label}</span>
								{/if}
								<SharedBadge visibility={n.visibility} />
								<!-- 共有は脇役なので畳む。共有中かどうかは左の札で分かる。 -->
								<div class="ms-auto self-center">
									<NoteMenu>
										<ShareControl noteId={n.id} visibility={n.visibility} redirectTo="/" />
									</NoteMenu>
								</div>
							</div>
							{#if n.body}
								<p class="mt-1 text-sm leading-relaxed whitespace-pre-wrap">{n.body}</p>
							{/if}
							<TagBadges tags={n.tags} class="mt-1" />
						</li>
					{/each}
				</ol>
			{/if}
		</section>
	</main>
{/if}

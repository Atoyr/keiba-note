<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Card from '#lib/components/ui/card/index.ts';
	import AwaitingReviewRow from '#lib/components/AwaitingReviewRow.svelte';
	import InfoTip from '#lib/components/InfoTip.svelte';
	import { formatDateShort } from '#lib/utils/date.ts';
	import type { PageProps } from './$types';

	let { data }: PageProps = $props();

	const range = (w: { start: string; end: string }) =>
		`${formatDateShort(w.start)} 〜 ${formatDateShort(w.end)}`;
</script>

<svelte:head><title>ふりかえり待ち — uma-memo</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-6 sm:px-6 sm:py-8">
	<div class="flex flex-wrap items-center gap-x-1 gap-y-1">
		<h1 class="text-xl font-bold tracking-tight sm:text-2xl">ふりかえり待ち</h1>
		<InfoTip
			label="ふりかえり待ち"
			text="予想した（見立てか印を付けた）のに、ふりかえりを書いていないレース"
		/>
	</div>

	{#if data.weeks.length === 0}
		<Card.Root class="mt-6">
			<Card.Header>
				<Card.Title class="text-base">ふりかえり待ちのレースはありません</Card.Title>
				<Card.Description>
					予想（見立てか印）を書いて結果が出たあと、ふりかえりを書いていないレースがここに並びます。
				</Card.Description>
			</Card.Header>
			<Card.Footer>
				<Button href={resolve('/this-week')} variant="outline" size="sm">今週の重賞を見る</Button>
			</Card.Footer>
		</Card.Root>
	{:else}
		<!-- 週の選択はリンクの並び。1タップで開け、URL のクエリで戻れて、JS が無くても動く。 -->
		<nav aria-label="開催週" class="mt-4">
			<ul class="flex flex-wrap gap-2">
				{#each data.weeks as w (w.start)}
					{@const current = w.start === data.selected?.week.start}
					<li>
						<!-- eslint-disable svelte/no-navigation-without-resolve -- パスは resolve() で組み、クエリを足しているだけ（frontend.md 第3章） -->
						<a
							href={`${resolve('/awaiting-review')}?week=${w.start}`}
							aria-current={current ? 'page' : undefined}
							class="inline-flex min-h-11 items-center gap-1 rounded-md border px-3 text-sm outline-none hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 {current
								? 'border-foreground bg-muted font-semibold'
								: ''}"
						>
							{formatDateShort(w.start)}〜{formatDateShort(w.end)}
							<span class="text-xs text-muted-foreground">{w.count}件</span>
						</a>
						<!-- eslint-enable svelte/no-navigation-without-resolve -->
					</li>
				{/each}
			</ul>
		</nav>

		{#if data.selected}
			<h2 class="mt-6 text-sm font-semibold text-muted-foreground">{range(data.selected.week)}</h2>
			<ul class="mt-2 grid gap-2">
				{#each data.selected.races as r (r.id)}
					<li><AwaitingReviewRow {...r} /></li>
				{/each}
			</ul>
		{:else}
			<Card.Root class="mt-6">
				<Card.Header>
					<Card.Title class="text-base">この週のふりかえり待ちはありません</Card.Title>
					<Card.Description
						>書き終えたか、その週にふりかえり待ちのレースがありません。</Card.Description
					>
				</Card.Header>
				<Card.Footer>
					<Button href={resolve('/awaiting-review')} variant="outline" size="sm">
						最新の週を見る
					</Button>
				</Card.Footer>
			</Card.Root>
		{/if}
	{/if}
</main>

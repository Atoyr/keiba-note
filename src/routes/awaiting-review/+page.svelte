<script lang="ts">
	import { resolve } from '$app/paths';
	import ChevronDown from '@lucide/svelte/icons/chevron-down';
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
		{#if data.requested !== null && data.openWeek === null}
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

		<!-- 週ごとの畳み。ネイティブの details なので JS が無くても開け閉めでき、複数の週を同時に開ける。
		     式の `open={…}` は書かない（hydration が要素に書き込み、JS が届く前に開いた週が閉じる。frontend.md）。
		     直に書いた属性は触られないので、属性の有無で2つに分ける。 -->
		<section aria-label="開催週" class="mt-4 grid gap-3">
			<!-- クエリだけが変わる移動でも、手で開いた週を残さないよう、開く週が変わったら作り直す。 -->
			{#key `${data.openWeek}|${data.requested ?? ''}`}
				{#each data.weeks as w (w.start)}
					{#snippet weekBody()}
						<summary
							class="flex min-h-11 w-full cursor-pointer list-none items-center gap-2 rounded-md border px-3 text-sm outline-none group-open:font-semibold hover:bg-muted focus-visible:ring-3 focus-visible:ring-ring/50 [&::-webkit-details-marker]:hidden"
						>
							<span>{range(w)}</span>
							<span class="ml-auto text-xs font-normal text-muted-foreground">{w.count}件</span>
							<ChevronDown
								class="size-4 shrink-0 text-muted-foreground transition-transform group-open:rotate-180"
								aria-hidden="true"
							/>
						</summary>
						<ul class="mt-1 grid gap-2 pl-4">
							{#each w.races as r (r.id)}
								<li><AwaitingReviewRow {...r} /></li>
							{/each}
						</ul>
					{/snippet}
					{#if w.start === data.openWeek}
						<details class="group" open>{@render weekBody()}</details>
					{:else}
						<details class="group">{@render weekBody()}</details>
					{/if}
				{/each}
			{/key}
		</section>
	{/if}
</main>

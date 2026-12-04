<script lang="ts">
	import { cn } from '#lib/utils.ts';
	import type { ConditionItem } from '#lib/utils/entry-conditions.ts';
	import {
		recordLabel,
		recordSpoken,
		type JockeyHorseRecord
	} from '#lib/utils/jockey-horse-record.ts';

	/**
	 * 予想画面の出走馬の行に出す、今回の条件（乗り替わり・騎手変更・斤量）と前走からの変化。
	 * 並べるだけ（組み立ては `entryConditions`）。変化のある項目（乗り替わり・騎手変更・斤量の増減・着用開始/外す）は項目ごと太めに、
	 * ほかは控えめに出し、色ではなく語で区別する。項目単位で折り返す。
	 * `record` を渡すと、先頭に今回の騎手とこの馬のコンビ成績（1着-2着-3着-着外。数えられなければ —）を出す。
	 * 見える数は読み上げに任せず（`aria-hidden`）、sr-only の文で読ませる。
	 */
	let {
		items,
		record,
		class: className
	}: { items: ConditionItem[]; record?: JockeyHorseRecord; class?: string } = $props();
</script>

{#if record !== undefined || items.length > 0}
	<ul
		class={cn(
			'flex flex-wrap gap-x-2.5 gap-y-0.5 text-xs leading-5 text-muted-foreground',
			className
		)}
		aria-label="今回の条件"
	>
		{#if record !== undefined}
			<li>
				<span aria-hidden="true">コンビ {recordLabel(record)}</span>
				<span class="sr-only">コンビ {recordSpoken(record)}</span>
			</li>
		{/if}
		{#each items as item (item.lead)}
			<li>
				<span class={item.strong ? 'font-medium text-foreground' : undefined}
					>{item.lead}{item.rest}</span
				>
			</li>
		{/each}
	</ul>
{/if}

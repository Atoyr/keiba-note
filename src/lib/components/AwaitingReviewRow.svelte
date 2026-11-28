<script lang="ts">
	import { resolve } from '$app/paths';
	import GradeBadge from '#lib/components/GradeBadge.svelte';
	import RacePlace from '#lib/components/RacePlace.svelte';

	/**
	 * ふりかえり待ちの1行。押すとふりかえり（`/races/[id]`）へ。
	 * ホームの「ふりかえり待ち」と `/awaiting-review` が使う。行の色（黄＝残っている宿題）はここに閉じる。
	 */
	let {
		id,
		date,
		course,
		raceNumber,
		name,
		grade
	}: {
		id: string;
		date: string;
		course: string;
		raceNumber: number | null;
		name: string | null;
		grade: string | null;
	} = $props();
</script>

<a
	href={resolve('/races/[id]', { id })}
	class="flex min-h-11 flex-wrap items-baseline gap-x-2 gap-y-1 rounded-lg border border-amber-300 bg-amber-50/60 px-3 py-2.5 text-sm hover:bg-amber-50"
>
	<span class="font-mono text-muted-foreground">{date}</span>
	<RacePlace {course} {raceNumber} />
	<GradeBadge {grade} />
	<span class="font-medium">{name ?? ''}</span>
	<span class="ms-auto text-xs text-amber-900">ふりかえりを書く →</span>
</a>

<script lang="ts">
	import {
		recordLabel,
		recordSpoken,
		type JockeyHorseRecord
	} from '#lib/utils/jockey-horse-record.ts';

	/**
	 * 予想画面の騎手名の右に出す、今回の騎手とこの馬の成績（1着-2着-3着-着外。数えられなければ —）。数だけで、率は出さない。
	 * 見える数は `aria-hidden`、読み上げは sr-only の文（「（この馬との成績 1着1回、…）」）。
	 * 縮まない（長い騎手名の側が縮む）。リンクの外に置くので下線は付かない。
	 */
	let { record }: { record: JockeyHorseRecord } = $props();
</script>

<span class="shrink-0 text-xs text-muted-foreground tabular-nums" aria-hidden="true"
	>{recordLabel(record)}</span
>
<span class="sr-only">（{recordSpoken(record)}）</span>

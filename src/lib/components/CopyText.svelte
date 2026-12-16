<script lang="ts">
	import { onMount } from 'svelte';
	import { toast } from 'svelte-sonner';
	import { Button } from '#lib/components/ui/button/index.ts';

	/**
	 * 文字列（URL・指示文・参加トークン）を枠に出し、コピーのボタンを添える。`McpUrl` と `/muse/join` で使う。
	 * コピーできたらトーストで知らせる（design-system.md 第3章）。できなければ（クリップボードの許可が無いなど）
	 * 枠の文字を選んだ状態にし、手でのコピーを頼む文を画面に残す。
	 * ボタンは JS が動いてから出す（JS が無いと押しても何も起きない。文字は枠に見えていて、選んで写せる）。
	 * `multiline` は改行をそのまま見せる（指示文）。ふだんは折り返すだけ（URL・トークン）。
	 */
	let {
		value,
		buttonLabel = 'コピー',
		copiedLabel = 'コピーしました',
		toastText,
		failText,
		multiline = false,
		id
	}: {
		value: string;
		buttonLabel?: string;
		copiedLabel?: string;
		toastText: string;
		failText: string;
		multiline?: boolean;
		/** 枠の id。見出しから `aria-labelledby` で指すときに使う。 */
		id?: string;
	} = $props();

	let ready = $state(false);
	let status = $state<'idle' | 'copied' | 'manual'>('idle');
	let box = $state<HTMLElement>();
	let timer: ReturnType<typeof setTimeout> | undefined;

	onMount(() => {
		ready = true;
		return () => clearTimeout(timer);
	});

	function selectText() {
		if (!box) return;
		const range = document.createRange();
		range.selectNodeContents(box);
		const sel = window.getSelection();
		sel?.removeAllRanges();
		sel?.addRange(range);
	}

	async function copy() {
		clearTimeout(timer);
		try {
			await navigator.clipboard.writeText(value);
			status = 'copied';
			toast.success(toastText);
			timer = setTimeout(() => (status = 'idle'), 2000);
		} catch {
			selectText();
			status = 'manual';
		}
	}
</script>

<div>
	<div class="flex flex-col gap-2 {multiline ? '' : 'sm:flex-row sm:items-center'}">
		<p
			bind:this={box}
			{id}
			class="flex-1 rounded-md bg-muted px-3 py-2 font-mono text-sm {multiline
				? 'break-words whitespace-pre-wrap'
				: 'break-all'}"
		>
			{value}
		</p>
		{#if ready}
			<Button
				type="button"
				variant="outline"
				size="sm"
				onclick={copy}
				class={multiline ? 'self-start' : 'self-start sm:self-auto'}
			>
				{status === 'copied' ? copiedLabel : buttonLabel}
			</Button>
		{/if}
	</div>
	{#if status === 'manual'}
		<p role="alert" class="mt-2 text-sm text-destructive">{failText}</p>
	{/if}
</div>

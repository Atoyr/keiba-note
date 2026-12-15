<script lang="ts">
	import CopyText from '#lib/components/CopyText.svelte';

	/**
	 * MCP の接続先の URL と、コピーのボタン。ヘルプ（/help/mcp）・「AIとの連携」・Muse の参加（/muse/join）で同じものを出す。
	 * 中身は `CopyText`。
	 */
	let { url }: { url: string } = $props();
</script>

<CopyText
	value={url}
	buttonLabel="URL をコピー"
	toastText="接続先の URL をコピーしました"
	failText="コピーできませんでした。選んだ URL を長押しか右クリックでコピーしてください。"
/>

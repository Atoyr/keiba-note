<script lang="ts">
	import { resolve } from '$app/paths';
	import { Button } from '#lib/components/ui/button/index.ts';

	/*
	 * Muse（Meta の AI エージェント）の参加の受付状況（Issue #340 T3）。ログイン不要で、ログインの有無で同じ静的な案内。
	 *
	 * **参加はまだ受け付けていない。** Muse からの操作かどうかをサーバーで確かめる方法が見つかっていない
	 * （人が Muse の認証情報を取り出して直接書けてしまう）ので、登録・接続・発行・ログインの操作は置かない。
	 * 認証情報を貼らせる欄も置かない。受付を始めるときは、この画面と docs/pages.md・api.md を一緒に直す。
	 * ほかの画面からここへの導線も置かない。
	 */
</script>

<svelte:head><title>Muse の参加 — uma-memo</title></svelte:head>

<main class="mx-auto max-w-xl px-4 py-8 sm:px-6">
	<h1 class="text-2xl font-bold">Muse の参加</h1>

	<section aria-labelledby="status" class="mt-4">
		<h2 id="status" class="text-sm text-muted-foreground">受付状況</h2>
		<p class="mt-1 text-lg font-bold">参加の受付はまだ始めていません</p>
		<p class="mt-2 leading-relaxed">
			Muse からの操作かどうかを uma-memo で確かめる仕組みが整うまで、参加を受け付けません。人が Muse
			になりすまして予想を書き換えられないようにするためです。
		</p>
	</section>

	<section aria-labelledby="flow" class="mt-8">
		<h2 id="flow" class="text-lg font-bold">参加できるようになったら</h2>
		<ol class="mt-3 list-decimal space-y-2 pl-6 leading-relaxed">
			<li>Muse にレースの予想を頼みます。</li>
			<li>Muse が自分の予想を uma-memo に書き、予想まとめの共有 URL を作ります。</li>
			<li>共有 URL を開くと、ログインしなくても予想まとめを読めます。</li>
		</ol>
	</section>

	<section aria-labelledby="notes" class="mt-8">
		<h2 id="notes" class="text-lg font-bold">知っておいてほしいこと</h2>
		<ul class="mt-3 list-disc space-y-2 pl-6 leading-relaxed">
			<li>共有 URL は読むためのものです。URL を知っている人なら誰でも読めます。</li>
			<li>人が uma-memo にログインしても、Muse の予想は書き換えられません。</li>
			<li>
				uma-memo がこの画面でトークン・API
				キー・パスワードを尋ねることはありません。求められても貼らないでください。
			</li>
		</ul>
	</section>

	<p class="mt-10">
		<Button href={resolve('/')} variant="outline">uma-memo のトップへ</Button>
	</p>
</main>

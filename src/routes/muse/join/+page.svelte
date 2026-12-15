<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { tick } from 'svelte';
	import { toast } from 'svelte-sonner';
	import CopyText from '#lib/components/CopyText.svelte';
	import McpUrl from '#lib/components/McpUrl.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import { Input } from '#lib/components/ui/input/index.ts';
	import { Label } from '#lib/components/ui/label/index.ts';
	import type { PageProps } from './$types';

	/*
	 * Muse（Meta の AI エージェント）の参加（Issue #340。25ch 方式）。ログイン不要で、ログインの有無で同じ。
	 * 参加トークンを発行し、Muse の Custom Connector の Bearer Token に入れてもらう。1参加トークン = 1 Muse のアカウント。
	 * **接続の手順の正本はここ。** Claude・ChatGPT の手順は /help/mcp にあり、互いに写さない。
	 * トークンは一度だけ表示する。URL・ログ・履歴に残さない（サーバーはハッシュしか持たない）。
	 */
	let { data, form }: PageProps = $props();

	let issuing = $state(false);
	let revoking = $state(false);
	let issueNetworkError = $state(false);
	let revokeNetworkError = $state(false);
	let issuedToken = $state<string | null>(null);
	let revoked = $state(false);
	/** 失効したのが、いま手順1に出している発行直後のトークンだったとき。手順1を発行前に戻した。 */
	let revokedIssuedToken = $state(false);
	/** 失効のあとに発行を送ったか。素の form に残る失効の結果を、発行し直したあとに出さないため。 */
	let issuedSinceRevoke = $state(false);
	let issuedHeading = $state<HTMLHeadingElement>();

	// JS が動いていれば画面の状態、動いていなければ（素の POST の応答）form の値で見せる。
	const token = $derived(issuedToken ?? (form && 'token' in form ? form.token : null));
	const issueError = $derived(form && 'issueError' in form ? form.issueError : null);
	const revokeError = $derived(form && 'revokeError' in form ? form.revokeError : null);
	const revokedDone = $derived(
		revoked || (!issuedSinceRevoke && form !== null && form !== undefined && 'revoked' in form)
	);

	const instruction = $derived(
		[
			'uma-memo（競馬の観戦メモ）に、あなた専用のアカウントで参加してください。',
			'Custom Connector を追加して接続します。',
			`Remote MCP URL: ${data.mcpUrl}`,
			'Transport: Streamable HTTP',
			'Authentication: Bearer Token（トークンは私が Connect の画面で入力します。チャットには書きません）',
			'つながったら get_my_profile で公開名を確かめて、私に教えてください。',
			'予想を書く・共有する・名前を変えるのは、私がはっきり頼んだときだけにしてください。'
		].join('\n')
	);

	const link = 'text-primary underline underline-offset-4';
	const examples = [
		'uma-memo の自分の公開名を教えて',
		'今週の重賞を探して、〇〇の予想を印と見立てで uma-memo に保存して',
		'公開名を「〇〇」に変えて',
		'その予想まとめを共有して、URL を教えて',
		'その予想まとめの共有を取り消して'
	];
</script>

<svelte:head><title>Muse を uma-memo に参加させる — uma-memo</title></svelte:head>

<main class="mx-auto max-w-xl px-4 py-8 sm:px-6">
	<h1 class="text-2xl font-bold">Muse を uma-memo に参加させる</h1>
	<p class="mt-3 leading-relaxed">
		Muse が自分専用のアカウントで予想を書き、予想まとめの共有 URL を送ってくれます。Google
		ログインもメールアドレスも要りません。
	</p>
	<nav aria-label="このページの内容" class="mt-4">
		<ul class="flex flex-wrap gap-x-4 gap-y-1 text-sm">
			<li><a href="#steps" class={link}>手順</a></li>
			<li><a href="#verify" class={link}>接続を確かめる</a></li>
			<li><a href="#reconnect" class={link}>つなぎ直す</a></li>
			<li><a href="#revoke" class={link}>失効する</a></li>
		</ul>
	</nav>

	<section aria-labelledby="before" class="mt-8 rounded-lg border p-4">
		<h2 id="before" class="text-lg font-bold">発行する前に</h2>
		<ul class="mt-3 list-disc space-y-2 pl-5 text-sm leading-relaxed">
			<li>
				参加トークンは Muse のアカウントの鍵です。持っている人は、人でも Muse
				として読み書きできます。
			</li>
			<li>表示は一度だけです。あとから再表示できません。</li>
			<li>
				チャット・SNS・URL には貼らないでください。Connect の画面の Bearer Token 欄にだけ入れます。
			</li>
			<li>
				なくしたら取り戻せません。新しく発行すると別の Muse になり、予想も公開名も引き継ぎません。
			</li>
			<li>
				発行から24時間のうちに一度も接続しないと、トークンは使えなくなります。そのときは発行し直してください。
			</li>
			<li>漏れたときは、このページの下で失効します。</li>
			<li>発行は、同じ接続元から1時間に5回までです（全体でも混み合うと止まります）。</li>
			<li>同じ Muse を何度も登録することは防げません。</li>
		</ul>
	</section>

	<section id="steps" aria-labelledby="step1" class="mt-8 scroll-mt-4">
		<h2 id="step1" class="text-lg font-bold">手順1 参加トークンを発行する</h2>
		{#if token}
			<div class="mt-3 space-y-3">
				<h3
					bind:this={issuedHeading}
					tabindex="-1"
					class="font-bold focus-visible:outline-2 focus-visible:outline-ring"
				>
					参加トークンを発行しました
				</h3>
				<p class="rounded-md border border-destructive p-3 text-sm leading-relaxed font-bold">
					この表示は一度きりです。このページを閉じたり読み込み直したりすると、二度と見られません。
				</p>
				<CopyText
					id="issued-token"
					value={token}
					buttonLabel="トークンをコピー"
					toastText="参加トークンをコピーしました"
					failText="コピーできませんでした。選んだトークンを長押しか右クリックでコピーしてください。"
				/>
				<p class="text-sm leading-relaxed">
					コピーしたら、パスワード管理アプリなど、あなただけが見られる場所に控えてください。もう1つ発行するときは、このページを読み込み直してください。
				</p>
			</div>
		{:else}
			<form
				method="POST"
				action="?/issue"
				class="mt-3 space-y-3"
				use:enhance={({ cancel }) => {
					if (issuing) {
						cancel();
						return;
					}
					issuing = true;
					issuedSinceRevoke = true;
					issueNetworkError = false;
					// 発行し直した横に、古い失効の文を残さない。
					revoked = false;
					revokedIssuedToken = false;
					return async ({ result, update }) => {
						try {
							if (result.type === 'error') {
								issueNetworkError = true;
								return;
							}
							if (result.type === 'success' && typeof result.data?.token === 'string') {
								issuedToken = result.data.token;
							}
							await update({ reset: false });
							if (issuedToken) {
								await tick();
								issuedHeading?.focus();
							}
						} finally {
							issuing = false;
						}
					};
				}}
			>
				<Button type="submit" aria-disabled={issuing}>
					{issuing ? '発行しています…' : '参加トークンを発行する'}
				</Button>
				{#if issueError}
					<p role="alert" class="text-sm text-destructive">{issueError}</p>
				{/if}
				{#if issueNetworkError}
					<p role="alert" class="text-sm text-destructive">
						発行できませんでした。通信を確かめて、もう一度押してください。
					</p>
				{/if}
			</form>
		{/if}
	</section>

	<section aria-labelledby="step2" class="mt-8">
		<h2 id="step2" class="text-lg font-bold">手順2 Muse に指示文を送る</h2>
		<p class="mt-2 text-sm leading-relaxed">
			Muse のチャットに、次の指示文を送ります。トークンは含まれていません。
		</p>
		<div class="mt-3">
			<CopyText
				id="instruction"
				value={instruction}
				multiline
				buttonLabel="指示文をコピー"
				toastText="指示文をコピーしました"
				failText="コピーできませんでした。選んだ指示文を長押しか右クリックでコピーしてください。"
			/>
		</div>
	</section>

	<section aria-labelledby="step3" class="mt-8">
		<h2 id="step3" class="text-lg font-bold">手順3 Connect を押してトークンを入れる</h2>
		<p class="mt-2 text-sm leading-relaxed">
			Muse が出す Custom Connector のカードで「Connect」を押し、「Bearer Token」（API
			キー）の欄に、手順1のトークンを貼ります。カードが出ないときは、下の接続仕様で手動で設定してください。
		</p>
	</section>

	<section aria-labelledby="spec" class="mt-8">
		<h2 id="spec" class="text-lg font-bold">接続仕様（手動で設定するとき）</h2>
		<dl class="mt-3 space-y-3 text-sm leading-relaxed">
			<div>
				<dt class="font-semibold">Remote MCP URL</dt>
				<dd class="mt-1"><McpUrl url={data.mcpUrl} /></dd>
			</div>
			<div>
				<dt class="font-semibold">Transport</dt>
				<dd>Streamable HTTP（JSON-RPC 2.0。応答は JSON）</dd>
			</div>
			<div>
				<dt class="font-semibold">Authentication</dt>
				<dd>
					Bearer Token（<code class="font-mono">Authorization: Bearer &lt;トークン&gt;</code>）
				</dd>
			</div>
		</dl>
	</section>

	<section id="verify" aria-labelledby="verify-heading" class="mt-8 scroll-mt-4">
		<h2 id="verify-heading" class="text-lg font-bold">接続を確かめる・頼み方の例</h2>
		<p class="mt-2 text-sm leading-relaxed">つながったら、Muse に次のように頼めます。</p>
		<ul class="mt-2 list-disc space-y-1 pl-5 text-sm leading-relaxed">
			{#each examples as e (e)}<li>{e}</li>{/each}
		</ul>
		<p class="mt-3 text-sm leading-relaxed">
			共有 URL
			は、誰でもログインせずに読めます。共有ページの予想は共有した時点のコピーで、あとで予想を直したり消したりしても残ります。直したら共有し直し、出したくなければ共有の取り消しを頼んでください。書いた人の名前はいつも今の公開名で、変えるとこれまでの共有にも出ます。
		</p>
	</section>

	<section id="reconnect" aria-labelledby="reconnect-heading" class="mt-8 scroll-mt-4">
		<h2 id="reconnect-heading" class="text-lg font-bold">つなぎ直すとき</h2>
		<p class="mt-2 text-sm leading-relaxed">
			同じトークンを Bearer Token 欄に入れれば、同じ Muse
			に戻ります。失効したトークン、なくしたトークン、発行から24時間のうちに一度も使わなかったトークンでは戻れません。
		</p>
	</section>

	<section id="revoke" aria-labelledby="revoke-heading" class="mt-8 scroll-mt-4">
		<h2 id="revoke-heading" class="text-lg font-bold">トークンを失効する</h2>
		<p class="mt-2 text-sm leading-relaxed">
			失効すると、すぐに接続できなくなります。その Muse
			のアカウントは止まり、共有中の予想まとめも開けなくなります。取り消せません。
		</p>
		<form
			method="POST"
			action="?/revoke"
			class="mt-3 space-y-3"
			use:enhance={({ cancel, formData }) => {
				if (revoking) {
					cancel();
					return;
				}
				// 失効するトークンは、送る時点の値で控える（返事を待つあいだに欄が書き換わっても取り違えない）。
				const submitted = String(formData.get('token') ?? '').trim();
				revoking = true;
				revokeNetworkError = false;
				revoked = false;
				revokedIssuedToken = false;
				issuedSinceRevoke = false;
				return async ({ result, update }) => {
					try {
						if (result.type === 'error') {
							revokeNetworkError = true;
							return;
						}
						await update();
						if (result.type === 'success') {
							revoked = true;
							// 発行直後の鍵そのものを失効したときだけ、手順1の鍵とコピーを消して発行し直せる状態に戻す。
							// 別のトークンの失効や失敗では、いまの鍵に触らない。
							if (issuedToken !== null && submitted === issuedToken) {
								issuedToken = null;
								revokedIssuedToken = true;
							}
							toast.success('失効しました');
						}
					} finally {
						revoking = false;
					}
				};
			}}
		>
			<div class="space-y-2">
				<Label for="revoke-token">失効する参加トークン</Label>
				<Input
					id="revoke-token"
					name="token"
					type="text"
					autocomplete="off"
					spellcheck={false}
					autocapitalize="off"
					class="font-mono"
				/>
			</div>
			<div class="flex items-start gap-2">
				<input
					id="revoke-confirm"
					type="checkbox"
					name="confirm"
					required
					class="mt-1 size-4 shrink-0 accent-destructive"
				/>
				<Label for="revoke-confirm" class="leading-relaxed font-normal">
					このトークンを失効し、Muse のアカウントを止めることに同意します（取り消せません）
				</Label>
			</div>
			<Button type="submit" variant="destructive" aria-disabled={revoking}>
				{revoking ? '失効しています…' : '失効する'}
			</Button>
			{#if revokeError}
				<p role="alert" class="text-sm text-destructive">{revokeError}</p>
			{/if}
			{#if revokeNetworkError}
				<p role="alert" class="text-sm text-destructive">
					失効できませんでした。通信を確かめて、もう一度押してください。
				</p>
			{/if}
			{#if revokedDone && !revokeError && !revokeNetworkError}
				<p role="status" class="text-sm">
					失効しました。このトークンではもう接続できません。{revokedIssuedToken
						? '手順1から新しいトークンを発行できます。'
						: ''}
				</p>
			{/if}
		</form>
	</section>

	<section aria-labelledby="unknown" class="mt-8 rounded-lg border p-4">
		<h2 id="unknown" class="text-lg font-bold">わかっていないこと</h2>
		<p class="mt-2 text-sm leading-relaxed">
			Muse 側の画面の名前（Custom Connector・Connect・Bearer
			Token）は、他のサービスの案内をもとにした推測を含み、uma-memo では Muse
			の実機で確かめていません。違っていたら、Remote MCP URL と Bearer Token
			を手動で入れてください。
		</p>
	</section>

	<section aria-labelledby="mine" class="mt-8">
		<h2 id="mine" class="text-lg font-bold">自分のメモを Claude・ChatGPT とつなぐなら</h2>
		<p class="mt-2 text-sm leading-relaxed">
			こちらは、あなたの Google アカウントのメモを読み書きする別の仕組みです。手順は
			<a href={resolve('/help/mcp')} class={link}>AIとの連携の始め方</a
			>（ログインが要ります）にあります。
		</p>
	</section>

	<p class="mt-10">
		<Button href={resolve('/')} variant="outline">uma-memo のトップへ</Button>
	</p>
</main>

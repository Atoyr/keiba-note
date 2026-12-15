<script lang="ts">
	import { enhance } from '$app/forms';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { tick } from 'svelte';
	import GradeBadge from '#lib/components/GradeBadge.svelte';
	import RacePlace from '#lib/components/RacePlace.svelte';
	import { Badge } from '#lib/components/ui/badge/index.ts';
	import { Button } from '#lib/components/ui/button/index.ts';
	import type { PageProps } from './$types';

	let { data, form }: PageProps = $props();

	/**
	 * 取得を頼んでいる最中のレース。二度押しで Actions を2本起こさないよう、返事が来るまで次の送信を止める。
	 * ボタンは disabled にしない（押したボタンからフォーカスが外れ、キーボードの位置が迷子になる）。
	 */
	let pendingRaceId = $state<string | null>(null);
	/** 利用量をリセットしている最中のユーザー。二度押しを止める（押したボタンは disabled にしない）。 */
	let pendingResetId = $state<string | null>(null);
	let usersHeading = $state<HTMLHeadingElement>();

	const USER_TYPE_LINKS = [
		{ type: 'all', label: 'すべて' },
		{ type: 'human', label: '人' },
		{ type: 'muse', label: 'Muse' }
	] as const;

	/** 今の絞り込み（type）と位置（beforeAt・beforeId）。凍結・利用量のフォームが、送ったあとも同じ画面に戻るために付ける。 */
	const enc = encodeURIComponent;
	const listHref = (opts: { type?: string; at?: number; id?: string }) => {
		const parts: string[] = [];
		if (opts.type && opts.type !== 'all') parts.push(`type=${enc(opts.type)}`);
		if (opts.at !== undefined && opts.id !== undefined) {
			parts.push(`beforeAt=${opts.at}`, `beforeId=${enc(opts.id)}`);
		}
		return `${resolve('/settings/admin')}${parts.length ? `?${parts.join('&')}` : ''}`;
	};
	/**
	 * フォームの action。SvelteKit は `/` で始まる search param を action 名として読むので、
	 * 今の絞り込みとページを残したまま `/freeze` などを名指しできる（素の POST でも同じ画面に戻る）。
	 */
	const userAction = (name: string) => {
		const parts: string[] = [];
		for (const key of ['type', 'beforeAt', 'beforeId']) {
			const value = page.url.searchParams.get(key);
			if (value !== null) parts.push(`${key}=${enc(value)}`);
		}
		return `?${parts.map((p) => `${p}&`).join('')}/${name}`;
	};

	const fmtDate = (unix: number) =>
		new Date(unix * 1000).toLocaleDateString('ja-JP', { timeZone: 'Asia/Tokyo' });

	const entryStatus = (r: (typeof data.races)[number]) =>
		r.entryCount === 0
			? '出走馬なし'
			: r.numberedCount > 0
				? `枠順あり（${r.entryCount}頭）`
				: `候補 ${r.entryCount}頭（枠順前）`;

	/** 出走馬の取得の結果は、押した行の下に出す。凍結の失敗だけが画面の上に出る。 */
	const fetchResult = $derived(form?.raceId ? form : null);
	const pageMessage = $derived(form && !form.raceId && 'message' in form ? form.message : null);
	/** 利用量をリセットしたユーザー。成功の文を「ユーザー」の見出しの下に出す。 */
	const resetUser = $derived(
		form && 'mcpReset' in form ? data.users.find((u) => u.id === form.mcpReset) : undefined
	);
</script>

<svelte:head><title>管理 — uma-memo</title></svelte:head>

<main class="mx-auto max-w-3xl px-4 py-8 sm:px-6">
	<h1 class="text-xl font-bold tracking-tight">管理</h1>
	<p class="mt-1 text-sm text-gray-600">
		メンテ用の画面です。<strong>ここから他人のメモは読めません。</strong>
	</p>

	{#if pageMessage}
		<p class="mt-4 rounded border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-900">
			{pageMessage}
		</p>
	{/if}

	<h2 class="mt-8 text-sm font-bold">出走馬の取得</h2>
	<p class="mt-1 text-xs text-muted-foreground">
		netkeiba の出馬表を GitHub Actions が取り、data/races の YAML を書き換える PR を作ります。
		その時点の出馬表に合わせて、候補 → 出走馬 →
		枠・馬番の順に入ります。重賞は日曜（候補）・木曜（出走馬）・金曜（枠順）の決まった時刻に Cron
		でも取りに行きます。
	</p>
	{#if !data.entriesFetch.configured}
		<p class="mt-2 rounded border bg-muted px-3 py-2 text-xs text-muted-foreground">
			GitHub のトークン（GITHUB_DISPATCH_TOKEN）が設定されていないため、取得できません。
		</p>
	{/if}
	{#if data.races.length === 0}
		<p class="mt-2 text-sm text-muted-foreground">これから2週間のレースは登録されていません。</p>
	{:else}
		<ul class="mt-2 divide-y rounded-lg border">
			{#each data.races as r (r.id)}
				{@const label = `${r.date} ${r.course}${r.raceNumber ?? ''}R ${r.name ?? ''}`.trim()}
				<li class="px-4 py-3">
					<div class="flex flex-wrap items-center gap-x-3 gap-y-1">
						<span class="font-mono text-xs text-muted-foreground">{r.date}</span>
						<RacePlace course={r.course} raceNumber={r.raceNumber} class="text-sm" />
						{#if r.grade}
							<GradeBadge grade={r.grade} />
						{:else if r.className}
							<Badge variant="secondary">{r.className}</Badge>
						{/if}
						<a
							href={resolve('/races/[id]/preview', { id: r.id })}
							class="text-sm font-medium hover:underline"
						>
							{r.name ?? '（レース名未設定）'}
						</a>
						<span class="flex-1"></span>
						<span class="text-xs text-muted-foreground">{entryStatus(r)}</span>
						<form
							method="POST"
							action="?/fetchEntries"
							use:enhance={({ cancel }) => {
								if (pendingRaceId !== null) return cancel();
								pendingRaceId = r.id;
								return async ({ update }) => {
									await update();
									pendingRaceId = null;
								};
							}}
						>
							<input type="hidden" name="raceId" value={r.id} />
							<Button
								type="submit"
								variant="outline"
								size="sm"
								disabled={!data.entriesFetch.configured || r.blocker !== null}
								aria-label={pendingRaceId === r.id ? undefined : `${label} の出走馬を取得する`}
							>
								{pendingRaceId === r.id ? '頼んでいます…' : '出走馬を取得する'}
							</Button>
						</form>
					</div>
					{#if fetchResult?.raceId === r.id}
						{#if fetchResult.requested}
							<p
								class="mt-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
								role="status"
							>
								GitHub Actions に取得を頼みました。数分で PR
								ができます（前と変わりが無ければできません）。 PR をマージすると本番に入ります。
								<!-- リポジトリは wrangler.toml の GITHUB_REPOSITORY と同じ（利用規約・プライバシーの画面も直書き）。 -->
								<a
									href="https://github.com/Atoyr/keiba-note/actions/workflows/race-data-fetch.yml"
									class="underline"
									target="_blank"
									rel="noreferrer"
								>
									実行の状況を見る
								</a>
							</p>
						{:else}
							<!-- 赤は枠と地だけ。文字まで text-destructive にすると、14px に要る 4.5:1 に届かない。 -->
							<p
								class="mt-2 rounded border border-destructive/50 bg-destructive/5 px-3 py-2 text-sm text-foreground"
								role="alert"
							>
								{fetchResult.message}
							</p>
						{/if}
					{:else if data.entriesFetch.configured && r.blocker}
						<p class="mt-1 text-xs text-muted-foreground">{r.blocker}</p>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}

	<h2
		bind:this={usersHeading}
		tabindex="-1"
		class="mt-8 text-sm font-bold focus-visible:outline-2 focus-visible:outline-ring"
	>
		ユーザー
	</h2>
	<nav aria-label="ユーザーの種別" class="mt-2 flex flex-wrap gap-2">
		{#each USER_TYPE_LINKS as l (l.type)}
			<Button
				href={listHref({ type: l.type })}
				variant={data.userFilter.type === l.type ? 'default' : 'outline'}
				size="sm"
				aria-current={data.userFilter.type === l.type ? 'page' : undefined}
			>
				{l.label}
			</Button>
		{/each}
	</nav>
	<p class="mt-2 text-xs text-muted-foreground">作成の新しい順に200件ずつ出します。</p>
	{#if resetUser}
		<p
			class="mt-2 rounded border border-emerald-200 bg-emerald-50 px-3 py-2 text-sm text-emerald-900"
			role="status"
		>
			{resetUser.displayName} の AI の利用量を 0% に戻しました。
		</p>
	{/if}
	{#if data.users.length === 0}
		<p class="mt-2 text-sm text-muted-foreground">この種別のユーザーはいません。</p>
	{:else}
		<ul class="mt-2 divide-y divide-gray-100 rounded-lg border border-gray-200">
			{#each data.users as u (u.id)}
				<li class="flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-3">
					<span class="text-sm font-medium">{u.displayName}</span>
					<span class="text-xs text-gray-500">{u.email}</span>
					{#if u.accountType === 'muse'}
						<Badge variant="secondary">Muse</Badge>
					{/if}
					{#if u.role === 'admin'}
						<span class="rounded bg-gray-900 px-1.5 py-0.5 text-[11px] text-white">admin</span>
					{/if}
					{#if u.deletedAt}
						<span class="rounded bg-gray-200 px-1.5 py-0.5 text-[11px] text-gray-700">凍結済み</span
						>
					{/if}
					<span class="flex-1"></span>
					<span class="text-xs text-gray-400">{fmtDate(u.createdAt)}</span>
					{#if !u.deletedAt}
						<form
							method="POST"
							action={userAction('freeze')}
							use:enhance={({ cancel }) => {
								// 確かめは enhance の中で。onsubmit の preventDefault は enhance が見ずに送ってしまう。
								if (
									!confirm(
										`${u.displayName} を凍結します。ログインできなくなり、共有中のメモも非公開に戻ります。`
									)
								)
									return cancel();
								return ({ update }) => update();
							}}
						>
							<input type="hidden" name="userId" value={u.id} />
							<Button type="submit" variant="outline" size="sm">凍結</Button>
						</form>
					{/if}
					{#if u.mcpUsage}
						<!-- 利用量は名前の行の下に1行で置く。同じ行に並べると、凍結のボタンと日付が折り返す。 -->
						<div class="flex w-full flex-wrap items-center gap-x-3 gap-y-1">
							<span class="text-xs text-muted-foreground">
								AI 読み取り {u.mcpUsage.read}%・書き込み {u.mcpUsage.write}%
							</span>
							<form
								method="POST"
								action={userAction('resetMcpUsage')}
								use:enhance={({ cancel }) => {
									if (pendingResetId !== null) return cancel();
									// 確かめは enhance の中で。onsubmit の preventDefault は enhance が見ずに送ってしまう。
									if (
										!confirm(
											`${u.displayName} の今週の AI の利用量（読み取り・書き込み）を 0% に戻します。`
										)
									)
										return cancel();
									pendingResetId = u.id;
									return async ({ result, update }) => {
										try {
											await update();
											await tick();
											// 成功したときだけ。失敗の文は画面の上に出るので、フォーカスを動かさない。
											if (result.type === 'success') usersHeading?.focus();
										} finally {
											pendingResetId = null;
										}
									};
								}}
							>
								<input type="hidden" name="userId" value={u.id} />
								<Button
									type="submit"
									variant="outline"
									size="sm"
									aria-label={pendingResetId === u.id
										? undefined
										: `${u.displayName} の AI の利用量を 0% に戻す`}
								>
									{pendingResetId === u.id ? '戻しています…' : 'AI の利用量を 0% に戻す'}
								</Button>
							</form>
						</div>
					{/if}
				</li>
			{/each}
		</ul>
	{/if}
	{#if data.nextCursor || data.userFilter.hasCursor}
		<div class="mt-3 flex flex-wrap gap-2">
			{#if data.nextCursor}
				<Button
					href={listHref({
						type: data.userFilter.type,
						at: data.nextCursor.beforeAt,
						id: data.nextCursor.beforeId
					})}
					variant="outline"
					size="sm"
				>
					次の200件
				</Button>
			{/if}
			{#if data.userFilter.hasCursor}
				<Button href={listHref({ type: data.userFilter.type })} variant="outline" size="sm">
					最初のページに戻る
				</Button>
			{/if}
		</div>
	{/if}
</main>

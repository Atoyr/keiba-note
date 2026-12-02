<script lang="ts">
	import type { Component, Snippet } from 'svelte';
	import { afterNavigate } from '$app/navigation';
	import { resolve } from '$app/paths';
	import AccountMenu from '#lib/components/AccountMenu.svelte';
	import { Button } from '#lib/components/ui/button/index.ts';
	import * as Sheet from '#lib/components/ui/sheet/index.ts';
	import { EXPLORE_NAV, isInputScreen, navCurrent, PRIMARY_NAV } from '#lib/utils/app-nav.ts';
	import CalendarDays from '@lucide/svelte/icons/calendar-days';
	import House from '@lucide/svelte/icons/house';
	import Menu from '@lucide/svelte/icons/menu';
	import NotebookPen from '@lucide/svelte/icons/notebook-pen';

	/**
	 * 共通ナビ。スマホ・タブレット（< lg）は上に細いバーと、下に固定の帯（親指の届く端）。
	 * PC（≥ lg）は左に固定のサイド。ページの中身（`children`）を包むのもここで、
	 * サイドぶんの左の余白と、下の帯ぶんの下の余白を持つ。
	 *
	 * 入力画面（`isInputScreen`）では下の帯を出さない。下端は `SaveBar` の場所で、重ねると保存ボタンが隠れる。
	 * 代わりに上のバーに「メニュー」を出し、Sheet の先頭に「よく使う」を足す。
	 *
	 * 移動はすべて `<a>`。`DraftKeeper` の `beforeNavigate`（未保存の確認）がそのまま効く。
	 * JS が無いときは下の帯とサイドのリンクがそのまま使え、開かない Sheet のかわりに
	 * `<noscript>` でページの末尾に全部の行き先を並べる。
	 */
	let {
		pathname,
		user,
		canLogout,
		children
	}: {
		pathname: string;
		// AccountMenu と同じ構造（SessionUser は server 限定なので型は使えない）。
		user: { displayName: string; avatarUrl: string | null; role: string };
		canLogout: boolean;
		children: Snippet;
	} = $props();

	const input = $derived(isInputScreen(pathname));

	let open = $state(false);

	// 戻る操作・アバターのメニューから移ったときも、開いたままにしない。
	afterNavigate(() => {
		open = false;
	});

	const icons: Record<(typeof PRIMARY_NAV)[number]['href'], Component> = {
		'/': House,
		'/this-week': CalendarDays,
		'/awaiting-review': NotebookPen
	};

	/** 現在地の見た目。色だけに頼らず、太字と aria-current も付ける。 */
	const here = 'bg-muted font-bold text-foreground';
	const idle = 'text-muted-foreground hover:bg-muted hover:text-foreground';
	const ring = 'outline-none focus-visible:ring-3 focus-visible:ring-ring/50';
	const row = 'flex min-h-11 items-center gap-2 rounded-lg px-3 py-2 text-sm';
</script>

{#snippet link(item: { label: string; href: string }, extra: string = row)}
	{@const current = navCurrent(pathname, item.href)}
	<a
		href={resolve(item.href as '/')}
		aria-current={current}
		class="{extra} {ring} {current ? here : idle}"
		onclick={() => (open = false)}
	>
		{#if item.href in icons}
			{@const Icon = icons[item.href as keyof typeof icons]}
			<Icon class="size-4" aria-hidden="true" />
		{/if}
		{item.label}
	</a>
{/snippet}

<Sheet.Root bind:open>
	<!-- PC: ページの中身と並ぶ左のサイド。流れの中に置き、ステージング・モック認証の帯の下から始める。
	     スクロールしても貼り付く（sticky）。 -->
	<div class="lg:flex">
		<aside
			class="hidden w-56 shrink-0 flex-col gap-4 border-r bg-background p-3 lg:sticky lg:top-0 lg:flex lg:h-dvh"
		>
			<a href={resolve('/')} class="{ring} rounded-lg px-3 py-2 font-bold tracking-tight"
				>uma-memo</a
			>
			<nav aria-label="メインメニュー" class="flex flex-1 flex-col gap-4 overflow-y-auto">
				<ul class="flex flex-col gap-1">
					{#each PRIMARY_NAV as item (item.href)}
						<li>{@render link(item)}</li>
					{/each}
				</ul>
				<section>
					<h2 class="px-3 pb-1 text-xs font-medium text-muted-foreground">探す</h2>
					<ul class="flex flex-col gap-1">
						{#each EXPLORE_NAV as item (item.href)}
							<li>{@render link(item)}</li>
						{/each}
					</ul>
				</section>
			</nav>
			<div class="px-3"><AccountMenu {user} {canLogout} /></div>
		</aside>

		<div class="min-w-0 flex-1 {input ? '' : 'pb-16 lg:pb-0'}">
			<!-- < lg: 上の細いバー。入力画面では「メニュー」をアバターの左に置く。 -->
			<header class="flex items-center gap-2 border-b px-4 py-2 lg:hidden">
				<a href={resolve('/')} class="{ring} rounded-lg font-bold tracking-tight">uma-memo</a>
				<span class="flex-1"></span>
				{#if input}
					<Sheet.Trigger>
						{#snippet child({ props })}
							<Button {...props} variant="ghost" size="sm" class="min-h-11">
								<Menu aria-hidden="true" />
								メニュー
							</Button>
						{/snippet}
					</Sheet.Trigger>
				{/if}
				<AccountMenu {user} {canLogout} />
			</header>

			{@render children()}
		</div>
	</div>

	<!-- < lg: 下に固定の4つ。親指の届く端。入力画面では出さない。 -->
	{#if !input}
		<nav
			aria-label="主な画面"
			class="fixed inset-x-0 bottom-0 z-30 border-t bg-background lg:hidden"
		>
			<ul class="grid grid-cols-4">
				{#each PRIMARY_NAV as item (item.href)}
					<li>
						{@render link(
							item,
							'flex min-h-12 flex-col items-center justify-center gap-0.5 px-1 text-xs'
						)}
					</li>
				{/each}
				<li>
					<Sheet.Trigger>
						{#snippet child({ props })}
							<Button
								{...props}
								variant="ghost"
								class="flex h-auto min-h-12 w-full flex-col gap-0.5 rounded-none px-1 text-xs font-normal text-muted-foreground"
							>
								<Menu class="size-4" aria-hidden="true" />
								メニュー
							</Button>
						{/snippet}
					</Sheet.Trigger>
				</li>
			</ul>
		</nav>
	{/if}

	<Sheet.Content side="bottom" showCloseButton={false} class="rounded-t-xl">
		<Sheet.Header>
			<Sheet.Title>メニュー</Sheet.Title>
		</Sheet.Header>
		<nav aria-label="メニュー" class="flex flex-col gap-4 overflow-y-auto px-4 pb-4">
			{#if input}
				<section>
					<h2 class="px-3 pb-1 text-xs font-medium text-muted-foreground">よく使う</h2>
					<ul class="flex flex-col gap-1">
						{#each PRIMARY_NAV as item (item.href)}
							<li>{@render link(item)}</li>
						{/each}
					</ul>
				</section>
			{/if}
			<section>
				<h2 class="px-3 pb-1 text-xs font-medium text-muted-foreground">探す</h2>
				<ul class="flex flex-col gap-1">
					{#each EXPLORE_NAV as item (item.href)}
						<li>{@render link(item)}</li>
					{/each}
				</ul>
			</section>
		</nav>
		<!-- 閉じるは親指の近く（シートの末尾）に、日本語で置く。 -->
		<div class="px-4 pb-4">
			<Sheet.Close>
				{#snippet child({ props })}
					<Button {...props} variant="outline" class="min-h-11 w-full">閉じる</Button>
				{/snippet}
			</Sheet.Close>
		</div>
	</Sheet.Content>
</Sheet.Root>

<!-- JS が無いと Sheet は開かない。< lg では、ページの末尾に全部の行き先を並べる。 -->
<noscript>
	<nav aria-label="すべての画面" class="border-t p-4 pb-20 lg:hidden">
		<ul class="flex flex-wrap gap-x-4 gap-y-2 text-sm">
			{#each [...PRIMARY_NAV, ...EXPLORE_NAV] as item (item.href)}
				<li><a href={resolve(item.href as '/')} class="underline">{item.label}</a></li>
			{/each}
		</ul>
	</nav>
</noscript>

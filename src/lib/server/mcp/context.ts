import { OAUTH_SCOPES, type OAuthScope } from '#lib/schemas/oauth.ts';
import type { Db } from '#lib/server/db/index.ts';
import { isActiveMuse } from '#lib/server/services/profile.ts';

/**
 * MCP の呼び出しの文脈（誰として・どの権限で）。
 *
 * - `McpContext` — 人の連携。`/mcp` のルートが Bearer（OAuth）の持ち主とトークンのスコープから作る
 * - `MuseMcpContext` — Muse の専用アカウント（Issue #340 T4）。**`createMuseMcpContext` でしか作れない。**
 *   持ち主・専用の権限・共有 URL の公開オリジンはサーバーの内部で決め、MCP の引数やメタデータからは取らない
 *
 * Muse の本人性をサーバーで確かめる方法が決まっていないので、いまは **HTTP・OAuth のどの口も Muse の文脈を作らない**
 * （docs/mcp.md 第8章）。作るのはテストだけ。
 */

export type McpContext = { db: Db; viewerId: string; scopes: readonly OAuthScope[] };

/**
 * Muse の文脈だけで扱う権限。OAuth のスコープ（`OAUTH_SCOPES`）には足さない（同意画面・メタデータに出さない）。
 * 人の連携のトークンがこの値を持っていても、`knownScopes` で落ちる。
 */
export const MUSE_SCOPES = [
	'profile:read',
	'profile:write',
	'shares:read',
	'shares:write'
] as const;
export type MuseScope = (typeof MUSE_SCOPES)[number];
export type McpScope = OAuthScope | MuseScope;

declare const museBrand: unique symbol;

export type MuseMcpContext = Readonly<{
	db: Db;
	viewerId: string;
	/** 既存の tool の権限（OAuth のスコープと同じ名前）と Muse 専用の権限。 */
	scopes: readonly McpScope[];
	/** 共有 URL を組む公開オリジン（`https://example.com` の形）。サーバーの設定から渡す。 */
	publicOrigin: string;
	[museBrand]: true;
}>;

/** `createMuseMcpContext` が作ったものだけを覚える。同じ形のオブジェクトを外で組んでも Muse の文脈にならない。 */
const issued = new WeakSet<object>();

export function isMuseMcpContext(ctx: object): ctx is MuseMcpContext {
	return issued.has(ctx);
}

const KNOWN_SCOPES: readonly string[] = [...OAUTH_SCOPES, ...MUSE_SCOPES];

/** `https://host[:port]` だけ（パス・クエリ・認証情報なし）。テスト用に http の localhost も受ける。 */
function normalizeOrigin(value: string): string | null {
	let url: URL;
	try {
		url = new URL(value);
	} catch {
		return null;
	}
	if (url.origin !== value) return null;
	if (url.protocol === 'https:') return url.origin;
	if (url.protocol === 'http:' && (url.hostname === 'localhost' || url.hostname === '127.0.0.1')) {
		return url.origin;
	}
	return null;
}

/**
 * Muse の文脈を作る。持ち主の行が、種別 `muse`・一般権限・凍結していないときだけ作る（1クエリ）。
 * 人・凍結・存在しない ID、形の崩れた公開オリジンなら null。知らない権限は捨てる。
 * 作ったあとで凍結されることもあるので、`handleMcpMessage` も呼ばれるたびに確かめ直す。
 */
export async function createMuseMcpContext(
	db: Db,
	input: { userId: string; scopes: readonly string[]; publicOrigin: string }
): Promise<MuseMcpContext | null> {
	const publicOrigin = normalizeOrigin(input.publicOrigin);
	if (!publicOrigin) return null;
	if (!(await isActiveMuse(db, input.userId))) return null;
	const scopes = input.scopes.filter((s): s is McpScope => KNOWN_SCOPES.includes(s));
	const ctx = Object.freeze({
		db,
		viewerId: input.userId,
		scopes: Object.freeze([...new Set(scopes)]),
		publicOrigin
	}) as MuseMcpContext;
	issued.add(ctx);
	return ctx;
}

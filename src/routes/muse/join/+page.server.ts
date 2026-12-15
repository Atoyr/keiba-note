import { error, fail } from '@sveltejs/kit';
import { dev } from '$app/env';
import * as v from 'valibot';
import {
	issueMuseToken,
	MuseIssueConfigError,
	MuseIssueLimitError,
	museIssueSourceKey,
	revokeMuseToken
} from '#lib/server/auth/muse.ts';
import { MCP_PATH } from '#lib/server/auth/oauth-metadata.ts';
import { createDb } from '#lib/server/db/index.ts';
import { publicOriginOf } from '#lib/server/public-origin.ts';
import { appEnv } from '#lib/server/platform.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * Muse の参加（25ch 方式）。ログイン不要で、ログインの有無で同じ。**人のアカウントには紐付けない**
 * （user を読まない・書かない）。トークンは一度だけ画面に返し、URL・ログ・リダイレクトに入れない。
 */

const REVOKE_NOT_FOUND =
	'このトークンは見つからないか、すでに失効しています。発行したときに表示されたトークンを、前後の空白なしで貼ってください。';

const ISSUE_BUSY = 'いまは発行が混み合っています。1時間ほどおいてからもう一度試してください。';
const ISSUE_SOURCE_LIMIT =
	'この接続元からの発行は1時間に5回までです。発行済みのトークンがあればそれを使うか、1時間ほどおいてからもう一度試してください。';

const ISSUE_UNAVAILABLE = 'いまは発行できません。時間をおいてもう一度試してください。';

const REVOKE_UNCONFIRMED = '失効するには、確認のチェックを入れてください。';

const revokeInput = v.object({
	token: v.pipe(v.string(), v.trim(), v.minLength(1), v.maxLength(200))
});

/** トークンを含む応答をキャッシュさせない。 */
const NO_STORE = { 'cache-control': 'no-store' };

function openDb(locals: App.Locals) {
	const env = appEnv();
	if (!env.DB) error(503, 'データベースに接続できません');
	return createDb(env, locals.monitor.onQuery);
}

export const load: PageServerLoad = ({ url, request, setHeaders }) => {
	// POST のあとの描画は、action がすでに付けている（同じ項目を2回 setHeaders すると SvelteKit が例外を投げる）。
	if (request.method === 'GET') setHeaders(NO_STORE);
	return { mcpUrl: `${publicOriginOf(url)}${MCP_PATH}` };
};

export const actions: Actions = {
	issue: async ({ locals, setHeaders, getClientAddress }) => {
		setHeaders(NO_STORE);
		const db = openDb(locals);
		// 発行元は Cloudflare が付ける接続元（getClientAddress）だけを見る。ほかの header は読まない。
		// 生の IP は鍵付きハッシュにして渡す。IP もハッシュも、ログ・monitor には出さない。
		let address: string | null;
		try {
			address = getClientAddress();
		} catch {
			address = null;
		}
		let sourceKey: string;
		try {
			// 固定の開発用の鍵は vite dev だけ。ビルド済みで鍵が無ければ、発行せずに断る。
			sourceKey = await museIssueSourceKey(address, appEnv().GOOGLE_CLIENT_SECRET, {
				allowDevSecret: dev
			});
		} catch (e) {
			if (!(e instanceof MuseIssueConfigError)) throw e;
			// IP・ハッシュは載せない。
			locals.monitor.log({
				level: 'error',
				event: 'muse.issue.misconfigured',
				message: '参加トークンの発行元の鍵（GOOGLE_CLIENT_SECRET）が無い'
			});
			return fail(503, { issueError: ISSUE_UNAVAILABLE });
		}
		try {
			const { token } = await issueMuseToken(db, { sourceKey });
			return { issued: true as const, token };
		} catch (e) {
			if (e instanceof MuseIssueLimitError) {
				return fail(429, {
					issueError: e.reason === 'source' ? ISSUE_SOURCE_LIMIT : ISSUE_BUSY
				});
			}
			throw e;
		}
	},
	revoke: async ({ request, locals, setHeaders }) => {
		setHeaders(NO_STORE);
		const form = await request.formData();
		if (form.get('confirm') !== 'on') return fail(400, { revokeError: REVOKE_UNCONFIRMED });
		const parsed = v.safeParse(revokeInput, { token: form.get('token') });
		if (!parsed.success) return fail(400, { revokeError: REVOKE_NOT_FOUND });
		const db = openDb(locals);
		if (!(await revokeMuseToken(db, parsed.output.token))) {
			return fail(404, { revokeError: REVOKE_NOT_FOUND });
		}
		return { revoked: true as const };
	}
};

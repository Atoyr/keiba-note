import { error, fail } from '@sveltejs/kit';
import * as v from 'valibot';
import { issueMuseToken, MuseIssueLimitError, revokeMuseToken } from '#lib/server/auth/muse.ts';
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
	issue: async ({ locals, setHeaders }) => {
		setHeaders(NO_STORE);
		const db = openDb(locals);
		try {
			const { token } = await issueMuseToken(db);
			return { issued: true as const, token };
		} catch (e) {
			if (e instanceof MuseIssueLimitError) {
				return fail(429, {
					issueError: 'いまは発行が混み合っています。1時間ほどおいてからもう一度試してください。'
				});
			}
			throw e;
		}
	},
	revoke: async ({ request, locals, setHeaders }) => {
		setHeaders(NO_STORE);
		const form = await request.formData();
		if (!form.get('confirm')) return fail(400, { revokeError: REVOKE_UNCONFIRMED });
		const parsed = v.safeParse(revokeInput, { token: form.get('token') });
		if (!parsed.success) return fail(400, { revokeError: REVOKE_NOT_FOUND });
		const db = openDb(locals);
		if (!(await revokeMuseToken(db, parsed.output.token))) {
			return fail(404, { revokeError: REVOKE_NOT_FOUND });
		}
		return { revoked: true as const };
	}
};

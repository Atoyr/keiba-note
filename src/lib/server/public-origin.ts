/**
 * 利用者に見せる公開オリジン（Muse の指示文の Remote MCP URL と、共有 URL の元）。
 * 公開は https だけ。E2E の `wrangler dev` は独自ドメインの route のため、リクエストの URL が `http://uma-memo.com` で届く。
 * localhost 以外は https に揃える（Muse の文脈が http を断るため）。画面の URL と共有 URL のオリジンがずれないよう、同じ関数で組む。
 */
export function publicOriginOf(url: URL): string {
	return url.hostname === 'localhost' || url.hostname === '127.0.0.1'
		? url.origin
		: `https://${url.host}`;
}

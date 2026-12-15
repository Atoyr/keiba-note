import { ulid } from 'ulidx';
import type { Db } from '#lib/server/db/index.ts';
import { user, type User } from '#lib/server/db/schema.ts';

/**
 * Muse（Meta の AI エージェント）の専用アカウント（Issue #340 T2）。1 Muse = 1行の一般ユーザー。
 *
 * **ここではアカウントの行を作るだけ。** 参加の口・認証情報の発行・Muse の本人の識別子との紐付けは
 * まだ決まっていない（T1 の調査で、Muse の本人性をサーバーで確かめる方法が見つかっていない）ので持たない。
 * ルートからは呼ばない。
 *
 * - 種別（`account_type`）と ID はサーバーが決める。外部の入力からは受けない
 * - `user.google_sub`・`user.email` は NOT NULL UNIQUE のまま、実際の認証に使えない予約値を入れる。
 *   Google の `sub` は `muse:` で始まらず、`.invalid` は RFC 2606 で予約された配信されないドメイン。
 *   値が偶然一致しても、Google・Cookie・OAuth・`/mcp` の経路は `human` の行しか引かない（session.ts・oauth.ts・mock.ts）
 * - 権限は一般（`user`）で固定。名前（表示名・公開名）は「匿名のmuse」から始める
 */

export const MUSE_DEFAULT_NAME = '匿名のmuse';

const MUSE_GOOGLE_SUB_PREFIX = 'muse:';
const MUSE_EMAIL_DOMAIN = 'users.invalid';

/** Muse の行の `google_sub`（予約値）。 */
export function museGoogleSub(userId: string): string {
	return `${MUSE_GOOGLE_SUB_PREFIX}${userId}`;
}

/** Muse の行の `email`（予約値。配信されない）。 */
export function museEmail(userId: string): string {
	return `muse-${userId}@${MUSE_EMAIL_DOMAIN}`;
}

/**
 * Muse の予約値の形か。Google のログインで来た値がこの形なら、Muse の行を作らせない・引かせないために使う。
 * email は大文字小文字を区別しない比較にする（UNIQUE は区別するが、送り先としては同じなので）。
 */
export function isReservedMuseIdentity(input: { googleSub: string; email: string }): boolean {
	return (
		input.googleSub.startsWith(MUSE_GOOGLE_SUB_PREFIX) ||
		input.email.toLowerCase().endsWith(`@${MUSE_EMAIL_DOMAIN}`)
	);
}

/**
 * Muse の専用アカウントを1つ作る。呼ぶたびに別の行（ID はサーバーが振る ULID）。
 * セッション・OAuth の連携・トークンは作らない。
 */
export async function createMuseUser(db: Db, now = new Date()): Promise<User> {
	const id = ulid();
	const t = Math.floor(now.getTime() / 1000);
	const row: User = {
		id,
		googleSub: museGoogleSub(id),
		email: museEmail(id),
		displayName: MUSE_DEFAULT_NAME,
		publicName: MUSE_DEFAULT_NAME,
		avatarUrl: null,
		role: 'user',
		accountType: 'muse',
		deletedAt: null,
		createdAt: t,
		updatedAt: t
	};
	await db.insert(user).values(row);
	return row;
}

import { and, desc, eq, lt, or } from 'drizzle-orm';
import type { Db } from '#lib/server/db/index.ts';
import { note, oauthGrant, session, user } from '#lib/server/db/schema.ts';

/**
 * サイト管理者の画面が使うユーザーの一覧と凍結。
 * **権限は見ない**（呼ぶルートが ctxAdmin と「自分自身は凍結できない」を確かめる。api.md 第5章のマスタの書き込みと同じ流儀）。
 */

export type UserListType = 'all' | 'human' | 'muse';
/** 一覧のページ送りの位置。直前のページの最後の行（作成時刻と ID）。 */
export type UserListCursor = { createdAt: number; id: string };

/**
 * 一覧に出すのはアカウントの素性だけ。メモの件数すら出さない
 * （本文を見せなくても「何か書いている」ことは漏れる）。
 *
 * 作成の新しい順に、同時刻は ID の降順で一意に並べ、`before`（直前のページの最後の行）より後ろを `limit` 件返す
 * （keyset。OFFSET は使わない）。`next` は続きがあるときだけ入る。種別（`type`）で絞れる。
 * 並べ替えと keyset は `user_created_id`（created_at, id）の索引で引く（Muse が増えても全件を並べ直さない）。
 */
export async function listUsersForAdmin(
	db: Db,
	opts: { type?: UserListType; before?: UserListCursor | null; limit?: number } = {}
) {
	const { type = 'all', before = null, limit = 200 } = opts;
	const where = and(
		type === 'all' ? undefined : eq(user.accountType, type),
		before
			? or(
					lt(user.createdAt, before.createdAt),
					and(eq(user.createdAt, before.createdAt), lt(user.id, before.id))
				)
			: undefined
	);
	const rows = await db
		.select({
			id: user.id,
			email: user.email,
			displayName: user.displayName,
			role: user.role,
			accountType: user.accountType,
			deletedAt: user.deletedAt,
			createdAt: user.createdAt
		})
		.from(user)
		.where(where)
		.orderBy(desc(user.createdAt), desc(user.id))
		.limit(limit + 1);
	const users = rows.slice(0, limit);
	const last = users.at(-1);
	const next: UserListCursor | null =
		rows.length > limit && last ? { createdAt: last.createdAt, id: last.id } : null;
	return { users, next };
}

/**
 * 凍結＝論理削除。行は消さない（note.author_id が NOT NULL のため）。
 *
 * セッションを全削除してログイン不能にし、**同時に共有中のメモを private に倒す。**
 * 退会した人の共有リンクがいつまでも開けるのは筋が悪い（product.md 第4章 #8）。
 * 触るのは可視性だけで、本文は読みも書きもしない。4文は1つの batch（途中で止まって半端に凍らせない）。
 * 行が無い userId でも成功のまま（何も起きない）。
 */
export async function freezeUser(db: Db, targetId: string, now: Date = new Date()): Promise<void> {
	const sec = Math.floor(now.getTime() / 1000);

	await db.batch([
		db.update(user).set({ deletedAt: sec, updatedAt: sec }).where(eq(user.id, targetId)),
		db.delete(session).where(eq(session.userId, targetId)),
		// AI との連携（MCP）も切る。トークンは退会で止まるが、凍結を戻したときに生き返らせない。
		db.delete(oauthGrant).where(eq(oauthGrant.userId, targetId)),
		db
			.update(note)
			.set({ visibility: 'private', updatedAt: sec })
			.where(and(eq(note.authorId, targetId), eq(note.visibility, 'unlisted')))
	]);
}

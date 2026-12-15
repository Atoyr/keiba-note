import { and, eq, isNull } from 'drizzle-orm';
import type { Db } from '#lib/server/db/index.ts';
import { user } from '#lib/server/db/schema.ts';
import { MUSE_DEFAULT_NAME } from '#lib/server/auth/muse.ts';

export async function getPublicName(db: Db, viewerId: string): Promise<string | null> {
	const [row] = await db
		.select({ publicName: user.publicName })
		.from(user)
		.where(eq(user.id, viewerId));
	return row?.publicName ?? null;
}

export async function setPublicName(db: Db, viewerId: string, publicName: string): Promise<void> {
	await db
		.update(user)
		.set({ publicName: publicName || null, updatedAt: Math.floor(Date.now() / 1000) })
		.where(eq(user.id, viewerId));
}

/**
 * MCP の Muse 用の文脈（`mcp/context.ts`）が、持ち主が使える Muse の行かを確かめる。
 * 種別が `muse`・権限が一般（`user`）・凍結していない行だけ true。人・凍結・存在しない ID は false。
 */
export async function isActiveMuse(db: Db, userId: string): Promise<boolean> {
	const rows = await db
		.select({ id: user.id })
		.from(user)
		.where(
			and(
				eq(user.id, userId),
				eq(user.accountType, 'muse'),
				eq(user.role, 'user'),
				isNull(user.deletedAt)
			)
		)
		.limit(1);
	return rows.length > 0;
}

/** Muse の公開名。未設定なら初期値「匿名のmuse」（人の「匿名」とは別）。MCP の `get_my_profile` が使う。 */
export async function getMusePublicName(db: Db, viewerId: string): Promise<string> {
	return (await getPublicName(db, viewerId)) ?? MUSE_DEFAULT_NAME;
}

/**
 * Muse の公開名を変える。`publicName` は検証済み（前後の空白を除いた30文字以内）を渡す。空欄なら初期値に戻す。
 * 変えた名前を返す。
 */
export async function setMusePublicName(
	db: Db,
	viewerId: string,
	publicName: string
): Promise<string> {
	const name = publicName || MUSE_DEFAULT_NAME;
	await setPublicName(db, viewerId, name);
	return name;
}

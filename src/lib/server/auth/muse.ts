import { encodeBase32LowerCaseNoPadding, encodeHexLowerCase } from '@oslojs/encoding';
import { and, eq, gt, inArray, isNotNull, isNull, lte, notExists, or, sql } from 'drizzle-orm';
import { ulid } from 'ulidx';
import type { Db } from '#lib/server/db/index.ts';
import { museIssueSource, museToken, note, user, type User } from '#lib/server/db/schema.ts';
import { hashSessionToken, type SessionUser } from './session';

/**
 * Muse の専用アカウントと参加トークン（Issue #340。25ch 方式）。1 Muse = 1行の一般ユーザー = 1つの参加トークン。
 *
 * **誰でも `/muse/join` でトークンを発行できる。** 発行したトークンを持つ人が、そのアカウントとして `/mcp` に入れる
 * （トークンは Bearer として `/mcp` でだけ効く。Google ログイン・Cookie・Web の編集には使えない）。
 * Muse 本人かどうかは確かめない（人が自分でトークンを使うことも、1個体が複数登録することも防げない。product.md「決めたこと」）。
 *
 * - 生トークンは DB に入れない。`muse_token.id` は SHA-256 のハッシュだけ（session と同じ）
 * - 種別（`account_type`）と ID はサーバーが決める。外部の入力からは受けない
 * - `user.google_sub`・`user.email` は NOT NULL UNIQUE のまま、実際の認証に使えない予約値を入れる。
 *   Google の `sub` は `muse:` で始まらず、`.invalid` は RFC 2606 で予約された配信されないドメイン。
 *   値が偶然一致しても、Google・Cookie・OAuth の経路は `human` の行しか引かない（session.ts・oauth.ts・mock.ts）
 * - 権限は一般（`user`）で固定。名前（表示名・公開名）は「匿名のmuse」から始める
 * - 失効したアカウントは戻さない（凍結する）。同じ Muse として続けたいなら、失効しない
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
 * セッション・OAuth の連携・トークンは作らない（トークン付きで作るのは `issueMuseToken`）。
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

// --- 参加トークン -------------------------------------------------------------

/** 参加トークンの頭の印。`/mcp` の Bearer がこれで始まれば Muse の経路、それ以外は OAuth の経路（hooks.server.ts）。 */
export const MUSE_TOKEN_PREFIX = 'uma_muse_';
/** 発行の濫用を止める窓と上限。窓の中に作られたトークンの数がこれに届いたら、新しい発行を断る。 */
export const MUSE_ISSUE_WINDOW_SEC = 60 * 60;
export const MUSE_ISSUE_LIMIT = 30;
/** 発行元（接続元）ごとの上限。同じ窓の中で、1つの接続元がこの数に届いたら断る。 */
export const MUSE_ISSUE_SOURCE_LIMIT = 5;
/** 一度も使われず失効もしていない Muse を、発行から何秒で掃除するか。 */
export const MUSE_UNUSED_TTL_SEC = 24 * 60 * 60;
/** `last_used_at` を書き直す間隔。呼び出しのたびには書かない。 */
export const MUSE_LAST_USED_INTERVAL_SEC = 60 * 60;

/** 断った理由。`source` は接続元ごとの上限、`global` は全体の上限。 */
export class MuseIssueLimitError extends Error {
	constructor(
		message: string,
		readonly reason: 'source' | 'global'
	) {
		super(message);
	}
}

/** 時刻を含まない行 ID（ULID だと時刻がそのまま user の作成時刻と一致する。挿入の順番は rowid に残る。docs/mcp.md 第8章）。 */
function randomRowId(): string {
	return encodeHexLowerCase(crypto.getRandomValues(new Uint8Array(16)));
}

const sec = (now: Date) => Math.floor(now.getTime() / 1000);

/** 種類が見て分かるように頭に印を付ける（漏れたときに探しやすい）。中身は 32 バイトの乱数。 */
function generateMuseToken(): string {
	const buf = new Uint8Array(32);
	crypto.getRandomValues(buf);
	return `${MUSE_TOKEN_PREFIX}${encodeBase32LowerCaseNoPadding(buf)}`;
}

// --- 発行元 -------------------------------------------------------------------

/** 接続元が取れない・形が変なときにまとめる発行元の名前。 */
const UNKNOWN_SOURCE = 'unknown';
/** 秘密が無い手元の開発（vite dev）だけで使う固定の鍵。公開の値なので、ビルド済みの環境では使わない。 */
const DEV_SOURCE_SECRET = 'uma-memo-dev-muse-issue-source';

/** 発行元の鍵（GOOGLE_CLIENT_SECRET）が無く、固定の開発用の鍵も許されない。発行を断る。 */
export class MuseIssueConfigError extends Error {}

/**
 * 接続元のアドレスを、発行元として数える単位にそろえる。
 * IPv4 はそのまま、IPv6 は /64（先頭4グループ。1回線に配られる単位。末尾を変えて回避されないように）。
 * IPv4 射影（::ffff:a.b.c.d）は IPv4 として扱う。取れない・形が変なものは `unknown` の1つにまとめる。
 */
export function normalizeMuseIssueSource(address: string | null | undefined): string {
	const raw = address?.trim();
	if (!raw) return UNKNOWN_SOURCE;
	const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(raw);
	if (v4) {
		const parts = v4.slice(1).map(Number);
		return parts.every((n) => n <= 255) ? `v4:${parts.join('.')}` : UNKNOWN_SOURCE;
	}
	if (!/^[0-9a-fA-F:.]+$/.test(raw) || !raw.includes(':')) return UNKNOWN_SOURCE;
	let host: string;
	try {
		// URL の解析で IPv6 の書き方（省略・大文字小文字・埋め込みの IPv4）をそろえる。
		host = new URL(`http://[${raw}]/`).hostname.slice(1, -1);
	} catch {
		return UNKNOWN_SOURCE;
	}
	let groups: string[];
	if (host.includes('::')) {
		const [head, tail] = host.split('::');
		const h = head ? head.split(':') : [];
		const t = tail ? tail.split(':') : [];
		groups = [...h, ...Array<string>(8 - h.length - t.length).fill('0'), ...t];
	} else {
		groups = host.split(':');
	}
	if (groups.length !== 8 || !groups.every((g) => /^[0-9a-f]{1,4}$/.test(g))) return UNKNOWN_SOURCE;
	const nums = groups.map((g) => parseInt(g, 16));
	if (nums.slice(0, 5).every((n) => n === 0) && nums[5] === 0xffff) {
		return `v4:${nums[6] >> 8}.${nums[6] & 255}.${nums[7] >> 8}.${nums[7] & 255}`;
	}
	return `v6:${nums
		.slice(0, 4)
		.map((n) => n.toString(16).padStart(4, '0'))
		.join(':')}`;
}

/**
 * 発行元の鍵。正規化した接続元の HMAC-SHA256（hex）。**生の IP は DB にもログにも入れない**ので、入れるのはこの値だけ。
 * 鍵は既存の秘密（GOOGLE_CLIENT_SECRET）を使い、用途は本文の接頭辞で分ける。
 * 秘密が空のとき、固定の開発用の鍵に逃がしてよいのは `allowDevSecret`（vite dev）のときだけ。
 * そうでなければ `MuseIssueConfigError`（公開の固定鍵では、IP のハッシュから元の IP を総当たりで割り出せてしまう）。
 */
export async function museIssueSourceKey(
	address: string | null | undefined,
	secret: string | undefined,
	opts: { allowDevSecret: boolean } = { allowDevSecret: false }
): Promise<string> {
	if (!secret && !opts.allowDevSecret) {
		throw new MuseIssueConfigError('発行元の鍵（GOOGLE_CLIENT_SECRET）が無い');
	}
	const enc = new TextEncoder();
	const key = await crypto.subtle.importKey(
		'raw',
		enc.encode(secret || DEV_SOURCE_SECRET),
		{ name: 'HMAC', hash: 'SHA-256' },
		false,
		['sign']
	);
	const sig = await crypto.subtle.sign(
		'HMAC',
		key,
		enc.encode(`muse-issue-source:v1:${normalizeMuseIssueSource(address)}`)
	);
	return encodeHexLowerCase(new Uint8Array(sig));
}

/**
 * Muse のアカウントと参加トークンを1組作る。**生トークンを返すのはこのときだけ**（DB にはハッシュしか入れない）。
 *
 * 1つの `batch` で、(1) 発行から24時間たち、一度も使われず、失効もしておらず、メモを持たない Muse を最大100件掃除し、
 * (2) 窓を過ぎた発行元の記録を消し、
 * (3) 全体の直近の発行が上限未満で、かつこの発行元の直近の発行も上限未満のときだけ user を入れ、
 * (4) その user があるときだけ token と発行元の記録を入れる。
 * user だけが残ることはない。同時に発行されても INSERT の条件で上限を超えない（batch は1つのトランザクション）。
 */
export async function issueMuseToken(
	db: Db,
	opts: { sourceKey: string; now?: Date }
): Promise<{ token: string; userId: string }> {
	const { sourceKey } = opts;
	const t = sec(opts.now ?? new Date());
	const userId = ulid();
	const token = generateMuseToken();

	const expired = db
		.select({ id: user.id })
		.from(user)
		.innerJoin(museToken, eq(museToken.userId, user.id))
		.where(
			and(
				eq(user.accountType, 'muse'),
				isNull(museToken.lastUsedAt),
				isNull(museToken.revokedAt),
				lte(museToken.createdAt, t - MUSE_UNUSED_TTL_SEC),
				// note.author_id には cascade が無く、メモを持つ行を消すと FK 違反で発行ごと失敗する。
				notExists(db.select({ id: note.id }).from(note).where(eq(note.authorId, user.id)))
			)
		)
		.limit(100);
	const recent = db
		.select({ id: museToken.id })
		.from(museToken)
		.where(gt(museToken.createdAt, t - MUSE_ISSUE_WINDOW_SEC))
		.limit(MUSE_ISSUE_LIMIT);
	const recentFromSource = db
		.select({ id: museIssueSource.id })
		.from(museIssueSource)
		.where(
			and(
				eq(museIssueSource.sourceKey, sourceKey),
				gt(museIssueSource.createdAt, t - MUSE_ISSUE_WINDOW_SEC)
			)
		)
		.limit(MUSE_ISSUE_SOURCE_LIMIT);

	const [, , insertedUser, insertedToken] = await db.batch([
		db.delete(user).where(and(eq(user.accountType, 'muse'), inArray(user.id, expired))),
		db.delete(museIssueSource).where(lte(museIssueSource.createdAt, t - MUSE_ISSUE_WINDOW_SEC)),
		db
			.insert(user)
			.select(
				// 列は schema.ts の user の並び（id・google_sub・email・display_name・public_name・avatar_url・role・account_type・deleted_at・created_at・updated_at）。
				sql`SELECT ${userId}, ${museGoogleSub(userId)}, ${museEmail(userId)}, ${MUSE_DEFAULT_NAME}, ${MUSE_DEFAULT_NAME}, NULL, 'user', 'muse', NULL, ${t}, ${t}
			WHERE (SELECT count(*) FROM (${recent})) < ${MUSE_ISSUE_LIMIT}
			AND (SELECT count(*) FROM (${recentFromSource})) < ${MUSE_ISSUE_SOURCE_LIMIT}`
			)
			.returning({ id: user.id }),
		db
			.insert(museToken)
			.select(
				// 列は schema.ts の muse_token の並び（id・user_id・created_at・last_used_at・revoked_at）。
				sql`SELECT ${hashSessionToken(token)}, ${userId}, ${t}, NULL, NULL
			WHERE EXISTS (SELECT 1 FROM ${user} WHERE ${user.id} = ${userId})`
			)
			.returning({ id: museToken.id }),
		db.insert(museIssueSource).select(
			// 列は schema.ts の muse_issue_source の並び（id・source_key・created_at）。
			// 時刻をそのまま持たないよう、id は時刻を含まない乱数、created_at は分に切り捨てる（挿入の順番は rowid に残る。docs/mcp.md 第8章）
			// （user・muse_token の秒とは一致しない。窓から最大59秒早く外れるのは許容する）。
			sql`SELECT ${randomRowId()}, ${sourceKey}, ${t - (t % 60)}
			WHERE EXISTS (SELECT 1 FROM ${user} WHERE ${user.id} = ${userId})`
		)
	]);
	if (insertedUser.length === 0 || insertedToken.length === 0) {
		// 理由は、この発行元がすでに上限に届いているかで分ける（両方なら発行元を先に伝える）。
		const [{ n }] = await db
			.select({ n: sql<number>`count(*)` })
			.from(museIssueSource)
			.where(
				and(
					eq(museIssueSource.sourceKey, sourceKey),
					gt(museIssueSource.createdAt, t - MUSE_ISSUE_WINDOW_SEC)
				)
			);
		throw new MuseIssueLimitError(
			'参加トークンの発行の上限です',
			n >= MUSE_ISSUE_SOURCE_LIMIT ? 'source' : 'global'
		);
	}
	return { token, userId };
}

/**
 * `/mcp` の Bearer（参加トークン）を確かめる。hooks.server.ts だけが呼ぶ。
 * prefix が違えば DB に行かず null。失効・凍結・人の行・管理者の行、一度も使われずに発行から24時間たったものも null。
 * `last_used_at` は初めてか1時間以上たっているときだけ書く（1〜2クエリ）。
 */
export async function validateMuseToken(
	db: Db,
	token: string,
	now = new Date()
): Promise<SessionUser | null> {
	if (!token.startsWith(MUSE_TOKEN_PREFIX)) return null;
	const id = hashSessionToken(token);
	const t = sec(now);
	const rows = await db
		.select({
			id: user.id,
			email: user.email,
			displayName: user.displayName,
			avatarUrl: user.avatarUrl,
			role: user.role,
			lastUsedAt: museToken.lastUsedAt
		})
		.from(museToken)
		.innerJoin(user, eq(museToken.userId, user.id))
		.where(
			and(
				eq(museToken.id, id),
				isNull(museToken.revokedAt),
				// 一度も使われないまま発行から24時間たったトークンは、掃除を待たずにここで弾く（掃除の条件と同じ境目）。
				or(isNotNull(museToken.lastUsedAt), gt(museToken.createdAt, t - MUSE_UNUSED_TTL_SEC)),
				eq(user.accountType, 'muse'),
				eq(user.role, 'user'),
				isNull(user.deletedAt)
			)
		)
		.limit(1);
	const row = rows.at(0);
	if (!row) return null;
	if (row.lastUsedAt === null || row.lastUsedAt <= t - MUSE_LAST_USED_INTERVAL_SEC) {
		await db
			.update(museToken)
			.set({ lastUsedAt: t })
			.where(
				and(
					eq(museToken.id, id),
					or(
						isNull(museToken.lastUsedAt),
						lte(museToken.lastUsedAt, t - MUSE_LAST_USED_INTERVAL_SEC)
					)
				)
			);
	}
	const { id: userId, email, displayName, avatarUrl, role } = row;
	return { id: userId, email, displayName, avatarUrl, role };
}

/**
 * 参加トークンを失効する。1つの `batch` で、そのユーザーを凍結し（共有中の予想まとめも開かなくなる）、
 * トークンに失効の印を付ける。無い・失効済み・形が違うは区別せず false。取り消せない。
 */
export async function revokeMuseToken(db: Db, token: string, now = new Date()): Promise<boolean> {
	if (!token.startsWith(MUSE_TOKEN_PREFIX)) return false;
	const id = hashSessionToken(token);
	const t = sec(now);
	// 凍結を先にする（失効の印を先に付けると、「未失効のトークンの持ち主」を引けなくなる）。
	const live = db
		.select({ userId: museToken.userId })
		.from(museToken)
		.where(and(eq(museToken.id, id), isNull(museToken.revokedAt)));
	const [, revoked] = await db.batch([
		db
			.update(user)
			.set({ deletedAt: t, updatedAt: t })
			.where(and(eq(user.accountType, 'muse'), isNull(user.deletedAt), inArray(user.id, live))),
		db
			.update(museToken)
			.set({ revokedAt: t })
			.where(and(eq(museToken.id, id), isNull(museToken.revokedAt)))
			.returning({ id: museToken.id })
	]);
	return revoked.length > 0;
}

import { and, desc, eq, inArray, isNull, sql } from 'drizzle-orm';
import { ulid } from 'ulidx';
import { MUSE_DEFAULT_NAME } from '#lib/server/auth/muse.ts';
import type { Db } from '#lib/server/db/index.ts';
import { horse, note, raceEntry, raceShare, user } from '#lib/server/db/schema.ts';
import { raceMeeting, raceSpec } from '#lib/utils/race-heading.ts';
import { resolveFlow, hasResolvedFlow } from '#lib/utils/race-flow.ts';
import { hasSummary, type RaceSummary } from '#lib/utils/race-summary.ts';
import { getRace, listEntriesForPreview } from './races';

/** 本人用のまとめ。メモは必ず viewerId で絞り、共有用の項目だけを組み立てる。 */
export async function getRaceSummary(
	db: Db,
	raceId: string,
	viewerId: string
): Promise<RaceSummary | null> {
	const [race, notes] = await Promise.all([
		getRace(db, raceId),
		db
			.select({
				kind: note.kind,
				body: note.body,
				mark: note.mark,
				tags: note.tags,
				flow: note.flow,
				horseName: horse.name,
				horseNumber: raceEntry.horseNumber,
				bracket: raceEntry.bracket
			})
			.from(note)
			.leftJoin(raceEntry, eq(note.raceEntryId, raceEntry.id))
			.leftJoin(horse, eq(note.horseId, horse.id))
			.where(
				and(
					eq(note.authorId, viewerId),
					eq(note.raceId, raceId),
					inArray(note.kind, ['race_preview', 'preview'])
				)
			)
	]);
	if (!race) return null;
	const outlook = notes.find((n) => n.kind === 'race_preview');
	// 展開の盤面は出走馬の id で持つので、馬番・枠・馬名に引き当てる。出走前メモを書いていない馬も
	// 盤面には置けるので、メモ側の JOIN では足りない。展開があるときだけ引く。
	// 取り下げで出走馬から外れた馬は、引き当てられないので盤面から落ちる。
	const flow = outlook?.flow
		? resolveFlow(
				outlook.flow,
				new Map((await listEntriesForPreview(db, raceId)).map((e) => [e.entryId, e])),
				race
			)
		: null;
	return {
		race: { name: race.name, meeting: raceMeeting(race), spec: raceSpec(race), grade: race.grade },
		body: outlook?.body ?? '',
		...(hasResolvedFlow(flow) ? { flow } : {}),
		rows: notes
			.filter((n) => n.kind === 'preview')
			.sort(
				(a, b) =>
					(a.horseNumber ?? 99) - (b.horseNumber ?? 99) ||
					(a.horseName ?? '').localeCompare(b.horseName ?? '', 'ja')
			)
			.flatMap((n) => {
				// 候補のチェック（✓）も印として持つ。✓ だけで本文も札も無い馬も、行としては出す。
				if (!n.horseName) return [];
				return [
					{
						horseName: n.horseName,
						horseNumber: n.horseNumber,
						bracket: n.bracket,
						body: n.body,
						mark: n.mark,
						tags: n.tags
					}
				];
			})
	};
}

export async function getOwnRaceShare(db: Db, raceId: string, viewerId: string) {
	const [row] = await db
		.select({ id: raceShare.id, content: raceShare.content })
		.from(raceShare)
		.where(and(eq(raceShare.raceId, raceId), eq(raceShare.authorId, viewerId)));
	return row ?? null;
}

/** 入力された本文を共有しない。保存済みの本人の予想からコピーを作る。 */
export async function publishRaceSummary(db: Db, raceId: string, viewerId: string) {
	const content = await getRaceSummary(db, raceId, viewerId);
	if (!content || !hasSummary(content)) return null;
	const [row] = await db
		.insert(raceShare)
		.values({ id: ulid(), authorId: viewerId, raceId, content })
		.onConflictDoUpdate({
			target: [raceShare.authorId, raceShare.raceId],
			set: { content, updatedAt: Math.floor(Date.now() / 1000) }
		})
		.returning({ id: raceShare.id });
	return row;
}

export async function revokeRaceShare(db: Db, raceId: string, viewerId: string) {
	await db
		.delete(raceShare)
		.where(and(eq(raceShare.raceId, raceId), eq(raceShare.authorId, viewerId)));
}

/**
 * 公開の読みは共有用コピーだけ。アカウントの識別子・Google名・画像・メールは選ばない。
 *
 * `isMuse` は書いた人の種別（`user.account_type`）が Muse かどうかの真偽だけ（Issue #340 T5）。公開名に「Muse」と
 * 書いた人では立たない。本人性を確かめたという意味は持たない（種別の表示だけ）。
 * 公開名が未設定なら、人は「匿名」、Muse は「匿名のmuse」。
 */
export async function getSharedRaceSummary(db: Db, shareId: string) {
	const [row] = await db
		.select({
			content: raceShare.content,
			updatedAt: raceShare.updatedAt,
			authorName: sql<string>`coalesce(${user.publicName}, case when ${user.accountType} = 'muse' then ${MUSE_DEFAULT_NAME} else '匿名' end)`,
			isMuse: sql<boolean>`${user.accountType} = 'muse'`.mapWith(Boolean)
		})
		.from(raceShare)
		.innerJoin(user, eq(raceShare.authorId, user.id))
		.where(and(eq(raceShare.id, shareId), isNull(user.deletedAt)));
	return row ?? null;
}

export async function listRaceShares(db: Db, viewerId: string) {
	return db
		.select({ id: raceShare.id, raceId: raceShare.raceId, content: raceShare.content })
		.from(raceShare)
		.where(eq(raceShare.authorId, viewerId))
		.orderBy(desc(raceShare.updatedAt));
}

import { error, fail } from '@sveltejs/kit';
import * as v from 'valibot';
import { previewNotesSchema } from '#lib/schemas/note.ts';
import { FLOW_PHASES, restrictFlowTo } from '#lib/schemas/race-flow.ts';
import {
	listRaceMemoContext,
	listSameConditionRaceNotes,
	savePreviewNotes
} from '#lib/server/services/notes.ts';
import {
	buildGradedProfileView,
	buildGradedRaceTimeline,
	currentGrade,
	readGradedRaceSeries
} from '#lib/server/services/graded-races.ts';
import { listRaceJockeySummaries } from '#lib/server/services/jockeys.ts';
import { getRaceOdds } from '#lib/server/services/odds.ts';
import { listPastRunsWithRides } from '#lib/server/services/races.ts';
import { isUpcoming, todayJst } from '#lib/utils/date.ts';
import { entryConditions } from '#lib/utils/entry-conditions.ts';
import { jockeyHorseRecord } from '#lib/utils/jockey-horse-record.ts';
import { gradedRaceKey, gradedRaceNames, isGraded } from '#lib/utils/graded-race.ts';
import { gradedRaceProfile } from '#lib/utils/graded-race-profile.ts';
import { raceHorseTraitTags, sexAgeLabel } from '#lib/utils/horse.ts';
import { raceJockeyTags } from '#lib/utils/jockey.ts';
import { popularityByNumber } from '#lib/utils/odds.ts';
import { noteSaveError } from '#lib/utils/note.ts';
import {
	buildGradedRacePlacers,
	placersWindow,
	summarizeGradedRacePlacers
} from '#lib/server/services/graded-race-placers.ts';
import { ctx, raceFormData } from '#lib/server/util.ts';
import type { Actions, PageServerLoad } from './$types';

/**
 * ★ 予想画面。出馬表の形で、各馬の過去メモを横に並べる。
 *
 * ふりかえり（/races/[id]）とは別画面。あちらは結果を見て書く場、こちらは
 * **結果を見る前に書く場**。開催前に書けるのはこの画面だけで、
 * ふりかえりは開催前には開けない（→ /races/[id] の load）。
 *
 * 書けるのは2つ。レース全体の見立て（kind='race_preview'）と、
 * 1頭ごとの出走前メモ（kind='preview'）。
 * **見立ては出走馬が1頭もいなくても書ける。** これから組まれる重賞は
 * 日付と格だけ先に登録され、出馬表はその後に入る（README「出走馬データ」）。
 * その段階で「このレースを狙う」と書き留める先がこれまで無かった。
 *
 * 読みは最大6往復（race+entriesのbatch / 馬柱 / 同条件メモ / オッズ / 騎手のまとめ / 今回・過去メモのbatch）。
 * 2段目の5つは互いに待たず並べて読む。
 * 重賞のときだけ、自分の傾向（重賞の画面で書くもの）と重賞のタイムライン（1 batch）で+1。レース情報に読むだけで出す。
 * GETはセッションのSELECTと更新のUPDATEを含め最大9往復。
 * JS無効のPOST後のloadでは、actionで読んだ共通マスタをlocalsから再利用する。保存1回を含め最大10往復。
 * 16頭いても N+1 にしない。過去メモも馬柱も horse_id の IN で一度に引く
 * （設計上の上限は1リクエスト10往復。architecture.md 7-1）。
 */
export const load: PageServerLoad = async ({ locals, params }) => {
	const { db, user } = ctx(locals);

	const { race, entries } = await raceFormData(db, locals, params.id, 'preview');
	if (!race) error(404, 'レースが見つかりません');

	const horseIds = entries.map((e) => e.horseId);

	const { surface, distance } = race;
	const today = todayJst();

	// 重賞の傾向を引く鍵。別名で走った年のレースでも、重賞の画面と同じ名前になる。
	const gradedKey = isGraded(race.grade) && race.name ? gradedRaceKey(race.name) : null;
	// 表に紹介がある重賞だけ、条件・優先出走権・前哨戦・コースの特徴を出す。
	const profile = gradedKey ? gradedRaceProfile(gradedKey, race.date) : null;

	const [{ pastRuns, rides }, sameCondition, odds, series, jockeySummaries, memos] =
		await Promise.all([
			// 馬柱と、コンビ成績の材料（全走）。このレースより前の出走歴だけを見る。同じ batch の1往復。
			listPastRunsWithRides(db, horseIds, race.date),
			// 見立ての材料。同じ舞台で前に自分が何を見たか。馬場か距離が未定なら「同じ条件」が決まらない。
			surface && distance
				? listSameConditionRaceNotes(
						db,
						{
							course: race.course,
							surface,
							distance,
							before: race.date,
							// 重賞のタイムラインに出るレースは、同じ条件の欄に重ねない（SQL で除く）。
							excludeRaceNames: gradedKey ? gradedRaceNames(gradedKey) : undefined
						},
						user.id
					)
				: Promise.resolve([]),
			// GitHub Actions が30分おきに取ってきた最新のオッズ（D1 の値）。ここから取得元へは行かない。
			getRaceOdds(db, params.id),
			// 重賞ごとの傾向と、重賞のタイムライン。読むだけで出す（直すのは重賞の画面）。重賞でなければ引かない。
			gradedKey
				? readGradedRaceSeries(
						db,
						gradedKey,
						user.id,
						profile ? { keys: [...profile.steps], before: race.date } : undefined,
						// 過去の好走馬の要約。同じ batch に足す（往復は増えない）。窓は重賞の画面と同じ（今日基準）。
						placersWindow(today)
					)
				: Promise.resolve(null),
			// 行展開や騎手名を押したときに読む、自分のまとめ（このレースの出走馬の騎手だけ）。
			listRaceJockeySummaries(db, params.id, user.id),
			// 今回の本人メモ・馬ごとの履歴・各走メモ。過去走の結果を待たずに読む（出走IDは履歴から引く）。
			listRaceMemoContext(db, params.id, horseIds, user.id)
		]);
	const { raceNotes: thisRaceNotes, pastRunNotes: runNotes, history, pastRunInsights } = memos;

	// オッズは馬番に付く。馬番が決まっていない馬（枠順確定前）には付かない。
	const oddsByNumber = new Map(odds?.horses.map((h) => [h.horseNumber, h]) ?? []);
	// 人気は単勝オッズの順で付ける（取得元の人気は票数で決まるが、持っているのはオッズだけ）。
	const popularity = popularityByNumber(odds?.horses ?? []);

	// 読めるのは自分のメモだけなので、著者での選り分けは要らない。
	const myPreview = new Map(
		thisRaceNotes.filter((n) => n.kind === 'preview').map((n) => [n.raceEntryId, n])
	);

	// ふりかえりの `race` ではなく `race_preview`。開催後にふりかえりを保存しても、
	// ここで書いた見立ては別の行として残る（schema.ts の kind 別の部分ユニーク）。
	const myRaceNote = thisRaceNotes.find((n) => n.kind === 'race_preview') ?? null;

	return {
		race,
		myRaceNote,
		// 取り下げで出走馬から外れた馬は盤面から落とす。
		myFlow: restrictFlowTo(myRaceNote?.flow ?? null, new Set(entries.map((e) => e.entryId))),
		sameCondition,
		// このレース自身の行は除く（このレースの見立てと印は入力側にあり、重ねると入力中の値と食い違って見える）。
		graded:
			gradedKey && series
				? {
						key: gradedKey,
						trend: series.trend?.body ?? null,
						timeline: buildGradedRaceTimeline(
							series.races.filter((r) => r.id !== race.id),
							series.notes,
							series.marks,
							today,
							series.entryNoteCounts,
							series.entryReviewCounts
						),
						profile: profile ? buildGradedProfileView(profile, series.stepRaces) : null,
						placers: summarizeGradedRacePlacers(
							buildGradedRacePlacers(series.races, series.placerRows, {
								...placersWindow(today),
								base: currentGrade(series.races, today.slice(0, 4))?.race ?? race
							})
						)
					}
				: null,
		today,
		// 開催前はふりかえりへの導線を出さない（開いても戻されるだけなので）。
		upcoming: isUpcoming(race.date, today),
		// 取れた時点。1度も取れていなければ null で、オッズの欄ごと出さない。
		oddsAsOf: odds?.asOf ?? null,
		rows: entries.map((e) => {
			const horseTrait = memos.horseTraits.get(e.horseId) ?? null;
			const jockeySummary = e.jockey ? (jockeySummaries.get(e.jockey) ?? null) : null;
			return {
				...e,
				// 出走馬の行の性齢。馬齢はこのレースの日付で数える（出馬表と同じ）。
				sexAge: sexAgeLabel(e.sex, e.birthYear, race.date),
				// `...e` の確定の単勝・人気（結果の値）を、発売中のオッズとそこから出した人気で上書きする。
				// 予想画面に出すのは発売中の値。`...e` より後ろに置くこと。
				odds: e.horseNumber === null ? null : (oddsByNumber.get(e.horseNumber) ?? null),
				popularity: e.horseNumber === null ? null : (popularity.get(e.horseNumber) ?? null),
				// 騎手名を押したときに開く、自分のまとめ。無ければ null。
				jockeySummary,
				// 騎手名の下の段に出す、このレースに合う札だけ（東京のレースなら東京巧者）。
				jockeyCourseTags: jockeySummary ? raceJockeyTags(jockeySummary.tags, race) : [],
				// 今回の騎手・斤量と前走からの変化（乗り替わり・騎手変更・斤量の差）。馬柱の材料（クエリは増やさない）から組む。
				conditions: entryConditions(e, pastRuns.get(e.horseId) ?? []),
				// 今回の騎手とこの馬のコンビ成績（このレースより前の収録走だけ）。数えられなければ null。
				jockeyRecord: jockeyHorseRecord(e.jockey, rides.get(e.horseId) ?? []),
				myPreview: myPreview.get(e.entryId) ?? null,
				// 馬名の下の行のアイコンを押したときに開く、自分のメモ（本文と札）。無ければ null。
				horseTrait,
				// このレースの場・回り・距離に合う札（馬名の下の行に、メモを開かずに出す）。
				horseTraitMatches: horseTrait ? raceHorseTraitTags(horseTrait.tags, race) : [],
				history: history.get(e.horseId) ?? [],
				pastRuns: (pastRuns.get(e.horseId) ?? []).map((run) => ({
					...run,
					notes: runNotes.get(run.entryId) ?? [],
					// レース直後の気づき（次走の検討で読む）。ふりかえり本文を書かなくても出る。
					insight: pastRunInsights.get(run.entryId) ?? null
				}))
			};
		})
	};
};

export const actions: Actions = {
	default: async ({ locals, params, request }) => {
		const { db, user } = ctx(locals);

		const { race, entries } = await raceFormData(db, locals, params.id, 'preview');
		if (!race) error(404, 'レースが見つかりません');

		const form = await request.formData();

		// 出走馬の構成は DB を正とする。フォームの entryId を鵜呑みにすると
		// 他のレースの出走馬にメモを書き込めてしまう。
		const parsed = v.safeParse(previewNotesSchema, {
			raceNote: {
				body: form.get('raceNoteBody')?.toString() ?? '',
				// 展開の欄は出走馬がいるときしか画面に出ない。欄が来なかったら undefined にして、
				// 保存済みの展開に触らない（null と読むと黙って消える）。
				flow: !form.has(`flowSpots.${FLOW_PHASES[0]}`)
					? undefined
					: {
							pace: form.get('racePace')?.toString() ?? '',
							...Object.fromEntries(
								FLOW_PHASES.map((p) => [
									p,
									{
										spots: form.get(`flowSpots.${p}`)?.toString() ?? '',
										memo: form.get(`flowMemo.${p}`)?.toString() ?? ''
									}
								])
							)
						}
			},
			entries: entries.map((e) => ({
				entryId: e.entryId,
				horseId: e.horseId,
				body: form.get(`body.${e.entryId}`)?.toString() ?? '',
				// 札は複数選択なので getAll。1つも選ばれていなければ空配列になる。
				tags: form.getAll(`tags.${e.entryId}`).map(String),
				mark: form.get(`mark.${e.entryId}`)?.toString() ?? ''
			}))
		});

		if (!parsed.success) {
			return fail(400, { message: noteSaveError(parsed.issues[0], 'preview', entries) });
		}

		// occurred_at はレース日。タイムラインでそのレースの位置に並ぶ。
		// 盤面に置けるのはこのレースの出走馬だけ（フォームの id は鵜呑みにしない）。
		const flow = restrictFlowTo(
			parsed.output.raceNote.flow,
			new Set(entries.map((e) => e.entryId))
		);

		// 件数（`saved`）は返さない。画面の知らせは、変えたメモの数を画面の側で数える（utils/note.ts の savedMessage）。
		await savePreviewNotes(
			db,
			{ raceId: params.id, ...parsed.output, raceNote: { ...parsed.output.raceNote, flow } },
			user.id,
			race.date
		);

		return { savedAt: Date.now() };
	}
};

/**
 * 予想画面の出走馬ごとに出す、今回の騎手とこの馬のコンビ成績（1着-2着-3着-着外）。純粋関数。
 *
 * 原則: **数えられないことを「0回」と扱わない。** 騎手が分からない・収録した過去走が無い・結果の分からない走がある、のときは
 * 全体を `null`（画面では —）にする。0-0-0-0 は「収録した過去走があり、その中にこのコンビの走りが1つも無いと確かめた」ときだけ
 * （収録分の外の騎乗は分からない。全成績での確認ではない）。
 * 数えるのは対象レースより前の走だけ（呼ぶ側が日付で絞る）。取消・除外は走っていないので数えない。
 */
import type { FinishStatus } from '#lib/schemas/race.ts';
import { sameJockey } from '#lib/utils/entry-conditions.ts';

/** 過去走1走ぶんの、コンビの数え方に要る項目。 */
export type RideForRecord = {
	jockey: string | null;
	finishPosition: number | null;
	finishStatus: FinishStatus | null;
};

/** 1着・2着・3着・着外の回数。 */
export type JockeyHorseCounts = [number, number, number, number];

/** 数えられないとき null。 */
export type JockeyHorseRecord = { counts: JockeyHorseCounts } | null;

export function jockeyHorseRecord(
	currentJockey: string | null,
	rides: readonly RideForRecord[]
): JockeyHorseRecord {
	if (!currentJockey) return null;
	const counts: JockeyHorseCounts = [0, 0, 0, 0];
	let recorded = 0;
	for (const ride of rides) {
		// 走っていない。騎手が空でも数えない。
		if (ride.finishStatus === '取消' || ride.finishStatus === '除外') continue;
		recorded++;
		// このコンビか分からない。
		if (!ride.jockey) return null;
		if (!sameJockey(ride.jockey, currentJockey)) continue;
		if (ride.finishStatus === '中止' || ride.finishStatus === '失格') {
			counts[3]++;
		} else if (ride.finishPosition === null) {
			// 結果が分からない。
			return null;
		} else if (ride.finishPosition <= 3) {
			counts[ride.finishPosition - 1]++;
		} else {
			counts[3]++;
		}
	}
	// 数える過去走が1走も無い: デビュー前か取っていないかを区別できない。
	return recorded === 0 ? null : { counts };
}

/** 表示用。`1-0-2-3`、数えられなければ `—`。 */
export function recordLabel(record: JockeyHorseRecord): string {
	return record ? record.counts.join('-') : '—';
}

/** 読み上げ用。`この馬との成績 1着1回、2着0回、3着2回、着外3回`、数えられなければ `この馬との成績は数えられません`。 */
export function recordSpoken(record: JockeyHorseRecord): string {
	if (!record) return 'この馬との成績は数えられません';
	const [a, b, c, d] = record.counts;
	return `この馬との成績 1着${a}回、2着${b}回、3着${c}回、着外${d}回`;
}

import { describe, expect, it } from 'vitest';
import {
	jockeyHorseRecord,
	recordLabel,
	recordSpoken,
	type RideForRecord
} from './jockey-horse-record';

const ride = (
	jockey: string | null,
	finishPosition: number | null,
	finishStatus: RideForRecord['finishStatus'] = null
): RideForRecord => ({ jockey, finishPosition, finishStatus });

describe('jockeyHorseRecord', () => {
	it('同じ騎手の走を 1着-2着-3着-着外 で数える', () => {
		const r = jockeyHorseRecord('川田将雅', [
			ride('川田将雅', 1),
			ride('川田将雅', 2),
			ride('川田将雅', 3),
			ride('川田将雅', 9),
			ride('川田将雅', 1)
		]);
		expect(r?.counts).toEqual([2, 1, 1, 1]);
	});
	it('別の騎手の走は数えない。0-0-0-0 は走りが無いと確かめたとき', () => {
		expect(jockeyHorseRecord('ルメール', [ride('武豊', 1)])?.counts).toEqual([0, 0, 0, 0]);
	});
	it('表記ゆれ（頭文字・略称）は同じ騎手として数える', () => {
		expect(jockeyHorseRecord('C.ルメール', [ride('ルメール', 1)])?.counts).toEqual([1, 0, 0, 0]);
	});
	it('中止・失格は着外、取消・除外は数えない', () => {
		const r = jockeyHorseRecord('川田将雅', [
			ride('川田将雅', null, '中止'),
			ride('川田将雅', null, '失格'),
			ride('川田将雅', null, '取消'),
			ride(null, null, '除外'),
			ride('川田将雅', 1)
		]);
		expect(r?.counts).toEqual([1, 0, 0, 2]);
	});
	it('今回の騎手が無い・数える走が1走も無い・取消だけなら数えられない', () => {
		expect(jockeyHorseRecord(null, [ride('川田将雅', 1)])).toBeNull();
		expect(jockeyHorseRecord('川田将雅', [])).toBeNull();
		expect(jockeyHorseRecord('川田将雅', [ride('川田将雅', null, '取消')])).toBeNull();
	});
	it('騎手が空の走・結果が分からない走があれば全体を数えられない', () => {
		expect(jockeyHorseRecord('川田将雅', [ride('川田将雅', 1), ride(null, 2)])).toBeNull();
		expect(jockeyHorseRecord('川田将雅', [ride('川田将雅', 1), ride('川田将雅', null)])).toBeNull();
	});
	it('結果の無い走でも、別の騎手なら邪魔しない', () => {
		expect(jockeyHorseRecord('川田将雅', [ride('武豊', null)])?.counts).toEqual([0, 0, 0, 0]);
	});
});

describe('表記', () => {
	it('表示と読み上げ', () => {
		const r = { counts: [1, 0, 2, 3] as [number, number, number, number] };
		expect(recordLabel(r)).toBe('1-0-2-3');
		expect(recordSpoken(r)).toBe('この馬との成績 1着1回、2着0回、3着2回、着外3回');
		expect(recordLabel(null)).toBe('—');
		expect(recordSpoken(null)).toBe('この馬との成績は数えられません');
	});
});

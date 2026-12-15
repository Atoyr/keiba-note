import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { createTestDb } from '#lib/server/db/test-d1.ts';
import { createMuseUser } from '#lib/server/auth/muse.ts';
import { getSharedNote } from './notes';
import { getPublicName, setPublicName } from './profile';
import {
	getOwnRaceShare,
	getRaceSummary,
	getSharedRaceSummary,
	listRaceShares,
	publishRaceSummary,
	revokeRaceShare
} from './race-shares';

let state: ReturnType<typeof createTestDb>;
beforeEach(() => {
	state = createTestDb();
	state.sqlite.exec(`
		INSERT INTO user (id, google_sub, email, display_name) VALUES ('a','ga','a@example.invalid','Google本名A'), ('b','gb','b@example.invalid','Google本名B');
		INSERT INTO race (id,date,course,name) VALUES ('r','2099-01-01','東京','テスト賞'), ('empty','2099-01-02','京都','空のレース');
		INSERT INTO horse (id,name) VALUES ('h','テストホース');
		INSERT INTO race_entry (id,race_id,horse_id,horse_number) VALUES ('e','r','h',1);
		INSERT INTO note (id,author_id,kind,race_id,body,occurred_at) VALUES ('outlook','a','race_preview','r','前半はゆっくり','2099-01-01'), ('review','a','race','r','共有しないふりかえり','2099-01-01'), ('other','b','race_preview','r','他人の秘密','2099-01-01');
		INSERT INTO note (id,author_id,kind,race_id,horse_id,race_entry_id,body,mark,occurred_at) VALUES ('preview','a','preview','r','h','e','内枠を評価','◎','2099-01-01');
		INSERT INTO note (id,author_id,kind,horse_id,body,occurred_at,visibility) VALUES ('shared','a','horse','h','単体共有','2099-01-01','unlisted');
	`);
});
afterEach(() => state.sqlite.close());

describe('予想まとめの共有', () => {
	it('本人の事前メモだけをまとめ、他人・ふりかえり・識別情報を含めない', async () => {
		const summary = await getRaceSummary(state.db, 'r', 'a');
		expect(summary?.body).toBe('前半はゆっくり');
		expect(summary?.rows).toEqual([
			{
				horseName: 'テストホース',
				horseNumber: 1,
				bracket: null,
				body: '内枠を評価',
				mark: '◎',
				tags: []
			}
		]);
		expect(JSON.stringify(summary)).not.toMatch(
			/Google本名|他人の秘密|共有しないふりかえり|authorId|email/
		);
		expect((await getRaceSummary(state.db, 'r', 'b'))?.rows).toEqual([]);
		expect(await getRaceSummary(state.db, 'missing', 'a')).toBeNull();
	});
	it('空の予想は共有できず、見立てだけ・印だけでも共有できる', async () => {
		expect(await publishRaceSummary(state.db, 'empty', 'a')).toBeNull();
		expect(await publishRaceSummary(state.db, 'missing', 'a')).toBeNull();
		expect(await publishRaceSummary(state.db, 'r', 'b')).not.toBeNull();
		state.sqlite.exec(
			"DELETE FROM note WHERE id='outlook'; UPDATE note SET body='' WHERE id='preview'"
		);
		const share = await publishRaceSummary(state.db, 'r', 'a');
		expect((await getSharedRaceSummary(state.db, share!.id))?.content.rows[0].mark).toBe('◎');
	});
	it('印がなくても馬のメモがあれば、本人のまとめと共有コピーに残す', async () => {
		state.sqlite.exec(
			"DELETE FROM note WHERE id='outlook'; UPDATE note SET mark=NULL WHERE id='preview'"
		);
		const summary = await getRaceSummary(state.db, 'r', 'a');
		expect(summary?.rows).toEqual([
			expect.objectContaining({ horseName: 'テストホース', body: '内枠を評価', mark: null })
		]);
		const share = await publishRaceSummary(state.db, 'r', 'a');
		expect(share).not.toBeNull();
		expect((await getSharedRaceSummary(state.db, share!.id))?.content).toEqual(summary);
	});
	// ✓ は候補のチェック。予想の印ではないが、まとめ・共有のコピーには印と同じ形で入れる。
	it('候補のチェック（✓）も印として載せ、✓ だけの馬も行に残す。共有のコピーにも入る', async () => {
		state.sqlite.exec(`
			INSERT INTO horse (id,name) VALUES ('h2','ホース2'), ('h3','ホース3'), ('h4','ホース4');
			INSERT INTO race_entry (id,race_id,horse_id,horse_number) VALUES ('e2','r','h2',2), ('e3','r','h3',3), ('e4','r','h4',4);
			INSERT INTO note (id,author_id,kind,race_id,horse_id,race_entry_id,body,tags,mark,occurred_at) VALUES
				('c1','a','preview','r','h2','e2','','[]','✓','2099-01-01'),
				('c2','a','preview','r','h3','e3','気になる','[]','✓','2099-01-01'),
				('c3','a','preview','r','h4','e4','','["次走買い"]','✓','2099-01-01');
		`);
		const summary = await getRaceSummary(state.db, 'r', 'a');
		expect(summary?.rows.map((r) => [r.horseName, r.mark, r.body, r.tags])).toEqual([
			['テストホース', '◎', '内枠を評価', []],
			['ホース2', '✓', '', []],
			['ホース3', '✓', '気になる', []],
			['ホース4', '✓', '', ['次走買い']]
		]);
		const share = await publishRaceSummary(state.db, 'r', 'a');
		expect((await getSharedRaceSummary(state.db, share!.id))?.content).toEqual(summary);
	});
	it('✓ だけの予想も共有できる', async () => {
		state.sqlite.exec(
			"DELETE FROM note WHERE id='outlook'; UPDATE note SET mark='✓', body='' WHERE id='preview'"
		);
		expect((await getRaceSummary(state.db, 'r', 'a'))?.rows).toEqual([
			expect.objectContaining({ horseName: 'テストホース', mark: '✓', body: '' })
		]);
		const share = await publishRaceSummary(state.db, 'r', 'a');
		expect(share).not.toBeNull();
		expect((await getSharedRaceSummary(state.db, share!.id))?.content.rows[0].mark).toBe('✓');
	});
	it('共有はコピー。予想の編集や削除が自動で反映されず、明示更新だけが反映される', async () => {
		const share = await publishRaceSummary(state.db, 'r', 'a');
		state.sqlite.exec(
			"UPDATE note SET body='書き直し' WHERE id='outlook'; DELETE FROM note WHERE id='preview'"
		);
		expect((await getSharedRaceSummary(state.db, share!.id))?.content.body).toBe('前半はゆっくり');
		expect((await getSharedRaceSummary(state.db, share!.id))?.content.rows).toHaveLength(1);
		expect((await publishRaceSummary(state.db, 'r', 'a'))?.id).toBe(share!.id);
		expect((await getSharedRaceSummary(state.db, share!.id))?.content.body).toBe('書き直し');
		expect((await getSharedRaceSummary(state.db, share!.id))?.content.rows).toHaveLength(0);
	});
	it('他人は共有の参照・取り消しができず、再共有は新しいURLになる', async () => {
		const share = await publishRaceSummary(state.db, 'r', 'a');
		expect(await getOwnRaceShare(state.db, 'r', 'b')).toBeNull();
		expect(await listRaceShares(state.db, 'b')).toEqual([]);
		await revokeRaceShare(state.db, 'r', 'b');
		expect(await getSharedRaceSummary(state.db, share!.id)).not.toBeNull();
		await revokeRaceShare(state.db, 'r', 'a');
		expect(await getSharedRaceSummary(state.db, share!.id)).toBeNull();
		expect((await publishRaceSummary(state.db, 'r', 'a'))?.id).not.toBe(share!.id);
		expect(await getSharedRaceSummary(state.db, share!.id)).toBeNull();
	});
	it('公開名は匿名が既定。既存のメモ共有にも変更が反映され、本名へのfallbackはない', async () => {
		const share = await publishRaceSummary(state.db, 'r', 'a');
		expect(await getPublicName(state.db, 'a')).toBeNull();
		expect((await getSharedRaceSummary(state.db, share!.id))?.authorName).toBe('匿名');
		expect((await getSharedNote(state.db, 'shared'))?.authorName).toBe('匿名');
		await setPublicName(state.db, 'a', 'うま日和');
		expect((await getSharedRaceSummary(state.db, share!.id))?.authorName).toBe('うま日和');
		expect((await getSharedNote(state.db, 'shared'))?.authorName).toBe('うま日和');
		expect(await getPublicName(state.db, 'b')).toBeNull();
		await setPublicName(state.db, 'a', '');
		expect((await getSharedNote(state.db, 'shared'))?.authorName).toBe('匿名');
	});
	it('展開は馬番・馬名に引き当てて載せ、出走馬の id を共有に写さない', async () => {
		// 盤面に置いた2頭のうち 'e-gone' は出走馬にいない（取り下げ）。
		state.sqlite.exec(
			`UPDATE race SET direction='左' WHERE id='r';
			 UPDATE note SET flow='{"pace":"スロー","start":{"spots":[{"entryId":"e","x":0,"y":1},{"entryId":"e-gone","x":1,"y":0}],"memo":"逃げ一頭"},"corner4":{"spots":[],"memo":""},"finish":{"spots":[],"memo":""}}' WHERE id='outlook'`
		);
		const summary = await getRaceSummary(state.db, 'r', 'a');
		expect(summary?.flow).toMatchObject({
			pace: 'スロー',
			leadsRight: true,
			start: {
				memo: '逃げ一頭',
				spots: [{ horseNumber: 1, bracket: null, horseName: 'テストホース', x: 0, y: 1 }]
			}
		});
		const share = await publishRaceSummary(state.db, 'r', 'a');
		const content = (await getSharedRaceSummary(state.db, share!.id))?.content;
		expect(content?.flow?.start.spots).toHaveLength(1);
		expect(JSON.stringify(content)).not.toMatch(/"e"|e-gone|entryId|horseId/);
	});
	/** 展開を入れる前の共有コピーは flow のキーを持たない。null を足すと「変わった」に見える。 */
	it('展開が無ければ flow のキーごと持たず、見立ても印も無く展開だけでも共有できる', async () => {
		expect(await getRaceSummary(state.db, 'r', 'a')).not.toHaveProperty('flow');
		state.sqlite.exec(
			`DELETE FROM note WHERE id='preview';
			 UPDATE note SET body='', flow='{"pace":"ハイ","start":{"spots":[],"memo":""},"corner4":{"spots":[],"memo":""},"finish":{"spots":[],"memo":""}}' WHERE id='outlook'`
		);
		expect(await publishRaceSummary(state.db, 'r', 'a')).not.toBeNull();
	});
	it('凍結したユーザーの共有は読めない', async () => {
		const share = await publishRaceSummary(state.db, 'r', 'a');
		state.sqlite.exec("UPDATE user SET deleted_at=1 WHERE id='a'");
		expect(await getSharedRaceSummary(state.db, share!.id)).toBeNull();
		expect(await getSharedNote(state.db, 'shared')).toBeNull();
	});
	it('Muse の共有だけ isMuse が立ち、未設定の名前は「匿名のmuse」。公開名に Muse と書いた人には立たない', async () => {
		const muse = await createMuseUser(state.db);
		state.sqlite
			.prepare(
				`INSERT INTO note (id,author_id,kind,race_id,body,occurred_at) VALUES ('mo',?,'race_preview','r','Museの見立て','2099-01-01')`
			)
			.run(muse.id);
		state.sqlite.exec(`UPDATE user SET public_name = NULL WHERE account_type = 'muse'`);
		const museShare = await publishRaceSummary(state.db, 'r', muse.id);
		const shared = await getSharedRaceSummary(state.db, museShare!.id);
		expect(shared).toMatchObject({ authorName: '匿名のmuse', isMuse: true });
		// 返すのは共有コピー・更新時刻・公開名・種別の真偽だけ。
		expect(Object.keys(shared!).sort()).toEqual(['authorName', 'content', 'isMuse', 'updatedAt']);
		expect(JSON.stringify(shared)).not.toMatch(new RegExp(`${muse.id}|users\\.invalid|muse:`));

		await setPublicName(state.db, 'a', 'Muse');
		const human = await getSharedRaceSummary(
			state.db,
			(await publishRaceSummary(state.db, 'r', 'a'))!.id
		);
		expect(human).toMatchObject({ authorName: 'Muse', isMuse: false });
	});
});

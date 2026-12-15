-- E2E が読む行。`e2e/seed.ts` が E2E 専用のローカル D1（.wrangler/e2e）を空にしてから流す。
--
-- 共有ページ `/notes/[id]` は**未ログインで到達できる唯一のルート**なので、
-- ここだけは本番ビルドのまま中身を確かめられる。札（tags）が実際に
-- JSON から読み戻されて画面に出るかを見るために、1件だけ置いておく。
--
-- 何度流しても同じ状態になるように INSERT OR REPLACE で書く。

INSERT OR REPLACE INTO user (id, google_sub, email, display_name, role)
VALUES ('01JE2EUSER0000000000000000', 'e2e-google-sub', 'e2e@example.invalid', 'E2E ユーザー', 'user');

INSERT OR REPLACE INTO horse (id, name, birth_year, birth_date, sex, sire, dam, dam_sire, trainer, training_center)
VALUES ('01JE2EHORSE000000000000000', 'E2Eテストホース', 2020, '2020-03-15', '牡', 'E2Eチチウマ', 'E2Eハハウマ', 'E2Eハハチチ', 'E2E調教師', '美浦');

-- 牝馬・栗東の馬。札の色（牝と母がピンク・所属が橙）を見せる。メモ・出走は無い。
INSERT OR REPLACE INTO horse (id, name, birth_year, birth_date, sex, sire, dam, dam_sire, trainer, training_center)
VALUES ('01JE2EHORSEFILLY0000000000', 'E2Eヒメウマ', 2022, '2022-05-01', '牝', 'E2Eチチウマ', 'E2Eハハウマ', 'E2Eヒメハハチチ', 'E2E栗東調教師', '栗東');

-- 共有中（unlisted）。札を2つ、別々の系統から付ける。
INSERT OR REPLACE INTO note (id, author_id, kind, horse_id, body, tags, visibility, occurred_at)
VALUES (
	'01JE2ESHAREDNOTE0000000000',
	'01JE2EUSER0000000000000000',
	'horse',
	'01JE2EHORSE000000000000000',
	'直線で外に出してから一完歩が速い。',
	'["次走買い","不利"]',
	'unlisted',
	'2026-09-20'
);

-- 非公開。共有ページからは 404 になること（存在を漏らさないこと）の確認用。
INSERT OR REPLACE INTO note (id, author_id, kind, horse_id, body, tags, visibility, occurred_at)
VALUES (
	'01JE2EPRIVATENOTE000000000',
	'01JE2EUSER0000000000000000',
	'horse',
	'01JE2EHORSE000000000000000',
	'これは共有していないメモ。',
	'["次走消し"]',
	'private',
	'2026-09-20'
);

-- 馬タイムライン用。**メモが無くても出走は並ぶ**ことを見るための行。
--
-- 出走は全ユーザー共通のマスタ（race / race_entry）なので、メモと違って
-- author_id を持たない。ここに置いた3走のうちメモが付くのは1走だけで、
-- 残り2走は「走ったが何も書かなかった」レースになる。

-- 終わったレース（メモを書いた）。
-- 格の札・回り・頭数・発走時刻・馬場・天候がそろっていて、スマホ幅でも見出しが2段に収まるかを画面カタログ（race-review）で見る。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance, direction, track_condition, weather, field_size, start_time)
VALUES ('01JE2ERACEPAST0000000000000', '2026-06-14', '中山', 11, 'E2Eステークス', 'G3', '芝', 2000, '右', '良', '晴', 16, '15:45');

-- 終わったレース（何も書かなかった）。格が無いのでクラスが識別子になる。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, class_name, surface, distance)
VALUES ('01JE2ERACEQUIET000000000000', '2026-08-16', '新潟', 10, 'E2E特別', '3勝クラス', '芝', 1800);

-- これから走るレース。**タイムラインの先頭に出るのが正**（未来 → 過去）。
-- 日付が固定でも未来であり続けるように 2099 年に置く。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACEFUTURE00000000000', '2099-04-04', '東京', 11, 'E2E未来賞', 'G1', '芝', 2400);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey, finish_position)
VALUES (
	'01JE2EENTRYPAST00000000000',
	'01JE2ERACEPAST0000000000000',
	'01JE2EHORSE000000000000000',
	5, 'E2E騎手', 3
);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey, finish_position)
VALUES (
	'01JE2EENTRYQUIET0000000000',
	'01JE2ERACEQUIET000000000000',
	'01JE2EHORSE000000000000000',
	8, 'E2E騎手', 5
);

-- 着順は未入力（まだ走っていない）。
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey)
VALUES (
	'01JE2EENTRYFUTURE000000000',
	'01JE2ERACEFUTURE00000000000',
	'01JE2EHORSE000000000000000',
	3, 'E2E騎手'
);

-- 1走目のふりかえりメモ。**この出走は出走行を出さない**（同じレースが2行にならない）。
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, occurred_at)
VALUES (
	'01JE2EENTRYNOTE00000000000',
	'01JE2EUSER0000000000000000',
	'entry',
	'01JE2ERACEPAST0000000000000',
	'01JE2EHORSE000000000000000',
	'01JE2EENTRYPAST00000000000',
	'直線だけの競馬になった。',
	'["不利"]',
	'2026-06-14'
);

-- 取消になった馬。ふりかえり画面の着順の位置に「取消」が出る（着順は無いまま）。
INSERT OR REPLACE INTO horse (id, name)
VALUES ('01JE2EHORSECANCELED000000', 'E2E取消ホース');

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey, finish_status)
VALUES (
	'01JE2EENTRYCANCELED0000000',
	'01JE2ERACEPAST0000000000000',
	'01JE2EHORSECANCELED000000',
	6, 'E2E騎手', '取消'
);

-- ログイン済みで開く画面を本番ビルドのまま確かめるためのセッション。
-- id は Cookie に入るトークンの SHA-256（`hashSessionToken`）。生トークンは DB に無い。
-- 期限は 2100-01-01（unixepoch 4102444800）。
INSERT OR REPLACE INTO session (id, user_id, expires_at)
VALUES (
	'6237e10ca456454f7a9abd828ab21a219991af55ed12ad2cac1d564e5637aa0c',
	'01JE2EUSER0000000000000000',
	4102444800
);

-- サイト管理者（role='admin'）と、そのセッション。管理画面（/settings/admin など）を開くためだけに使う。
-- **メモは書かない。** admin でも他人のメモは読めないので、ここにメモがあると「見えてはいけない」側の行になり、
-- どの画面に出るかの前提が増える。トークンは e2e/seed.ts の ADMIN_SESSION_TOKEN。
INSERT OR REPLACE INTO user (id, google_sub, email, display_name, role)
VALUES ('01JE2EADMIN000000000000000', 'e2e-admin-google-sub', 'admin@example.invalid', 'E2E 管理者', 'admin');

INSERT OR REPLACE INTO session (id, user_id, expires_at)
VALUES (
	'c4fd50eca6e61581874d143ee5d9f2130661080d75349c83be2687710a8cd5fb',
	'01JE2EADMIN000000000000000',
	4102444800
);

-- 管理画面で「凍結」を押される専用のユーザー。凍結は戻せないので、ほかのテストと共有しない。
-- メモもセッションも持たせない（凍結されても、ほかの画面の前提が変わらないように）。
INSERT OR REPLACE INTO user (id, google_sub, email, display_name, role)
VALUES ('01JE2EFREEZEUSER0000000000', 'e2e-freeze-google-sub', 'freeze@example.invalid', 'E2E 凍結対象', 'user');

-- 予想画面（/races/[id]/preview）専用の1レース。
--
-- **馬タイムライン用の行とは別に立てる。** あちらの「E2E未来賞」は
-- 「メモを書かなかった出走」として出ることに意味があるので、そこに
-- 出走前メモを足すと役目が入れ替わってしまう。
-- 性も生年も入れない。出走馬の行の性齢を出さない形（値の無い馬には空の箱も置かない）を予想画面で見せる。
-- 生年を入れると、2099年のレースでは馬齢が 78 になってしまう。
-- 父・母・母父・調教師・所属は入れる。馬名を押して基本情報が開く形を予想画面で見せる（性も生年も無い馬でも開く）。
INSERT OR REPLACE INTO horse (id, name, sire, dam, dam_sire, trainer, training_center)
VALUES ('01JE2EHORSEB00000000000000', 'E2Eプレビューホース', 'E2Eプレビューチチ', 'E2Eプレビューハハ', 'E2Eプレビューハハチチ', 'E2Eプレビュー調教師', '栗東');

INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance, direction, field_size, start_time)
VALUES ('01JE2ERACEPREVIEW000000000', '2099-05-05', '京都', 11, 'E2E予想賞', 'G2', '芝', 2200, '右', 18, '15:45');

-- 着順は未入力（まだ走っていない）。発走前に除外が出ていて、馬名の右に「除外」の札が出る。
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_status)
VALUES (
	'01JE2EENTRYPREVIEW00000000',
	'01JE2ERACEPREVIEW000000000',
	'01JE2EHORSEB00000000000000',
	2, 3, 'E2E騎手', '除外'
);

-- その出走に書いた出走前メモ。予想画面が**畳まずに本文と付けた札を出す**ことを
-- 見るための行。札は1つだけにして、選んでいない札まで出ていないかも同時に確かめる。
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at)
VALUES (
	'01JE2EPREVIEWNOTE000000000',
	'01JE2EUSER0000000000000000',
	'preview',
	'01JE2ERACEPREVIEW000000000',
	'01JE2EHORSEB00000000000000',
	'01JE2EENTRYPREVIEW00000000',
	'今回は内枠が向きそう。',
	'["次走買い"]',
	'◎',
	'2099-05-05'
);

-- 予想画面のオッズ。Cron が取ってきた形（race_odds）をそのまま置く。
-- 時点は 2099-05-05 14:30 JST。画面が「5/5 14:30時点」と添えることを見る。
INSERT OR REPLACE INTO race_odds (race_id, horse_number, win_odds, place_odds_min, place_odds_max, as_of, fetched_at)
VALUES ('01JE2ERACEPREVIEW000000000', 3, 3.4, 1.4, 1.8, 4081642200, 4081642260);

-- **出走馬がまだ1頭も登録されていない未来のレース。**
--
-- これから組まれる重賞は、出馬表が出る前に日付と格だけ先に登録する運用がある。
-- この状態でも「レースの見立て」は書けること、そしてふりかえりは開けずに
-- 予想画面へ戻されることをここで見る。**出走馬を足さないこと。**
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACEEMPTY00000000000', '2099-06-06', '阪神', 11, 'E2E出馬表前賞', 'G3', '芝', 1800);

-- 中山の芝1200m（スプリンターズSと同じ外回り）。コース図と高低断面を撮るためだけのレース。
-- 出走馬を入れず、コースが全幅で出る形にしておく。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACESPRINT0000000000', '2099-10-04', '中山', 11, 'E2E短距離特別', '芝', 1200, '右');

-- 東京の芝1600m（向正面を延ばした引き込み線から出る）。コース図を撮るためだけのレース。出走馬はいない。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACETOKYOMILE0000000', '2099-10-11', '東京', 11, 'E2Eマイル特別', '芝', 1600, '左');

-- 東京のダート1600m。芝の内側に沿うダートの帯と、灰色の引き込み線を撮るためだけのレース。出走馬はいない。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACETOKYODIRT0000000', '2099-10-11', '東京', 10, 'E2Eダートマイル特別', 'ダート', 1600, '左');

-- **出走馬がまだ1頭も登録されていない開催済みのレース。**
--
-- 結果の投入が済んでいない開催はこうなる。ふりかえりは開けるが入力欄は
-- 「レースのメモ」1つだけなので、保存ボタンが「まとめて保存」と
-- 名乗らないことをここで見る。**出走馬を足さないこと。**
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACEPASTEMPTY0000000', '2026-07-05', '福島', 11, 'E2E結果待ち賞', 'G3', '芝', 1200);

-- ダッシュボードの「今週のレース」「過去のレース」用。**日付は流した日から決める。**
--
-- 固定日付にすると、いつか今週からも直近3週からも外れて、緑のまま何も見ていない
-- テストになる。SQLite の `now` は UTC なので +9 時間して JST の日付にする。
--
-- 今週（今日）。週は月曜〜日曜なので、どの曜日に流しても必ず今週に入る。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACETHISWEEK00000000', date('now', '+9 hours'), '中京', 11, 'E2E今週賞', 'G3', '芝', 1600);

-- 今週（今日）で、**着順まで入った**重賞。今週の重賞から開くとふりかえりへ行くことを見る。
--
-- 同じ今日の E2E今週賞は着順が無いので予想画面のまま。**当日かどうかではなく結果の有無で**
-- 行き先が分かれることを、この2つを並べて確かめる。馬は他のテストと共有しない。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACESETTLED000000000', date('now', '+9 hours'), '中山', 11, 'E2E結果確定賞', 'G2', '芝', 2200);

INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EHORSESETTLED00000000', 'E2Eケッカアリ', 2022);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey, finish_position)
VALUES ('01JE2EENTRYSETTLED00000000', '01JE2ERACESETTLED000000000', '01JE2EHORSESETTLED00000000', 5, 'E2E騎手', 1);

-- 今週（今日）のダートの重賞。今週の重賞に、ダートは G1 だけが並び G3 は出ないことを見る。出走馬はいない。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES
	('01JE2ERACEDIRTG10000000000', date('now', '+9 hours'), '中京', 12, 'E2EダートG1', 'G1', 'ダート', 1800),
	('01JE2ERACEDIRTG30000000000', date('now', '+9 hours'), '中山', 12, 'E2EダートG3', 'G3', 'ダート', 1200);

-- 10日前。今週の頭より前で、かつ3週の窓の中（最短でも今週頭の4日前、最長で10日前）。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACELASTWEEK00000000', date('now', '+9 hours', '-10 days'), '福島', 10, 'E2E先週賞', 'G3', '芝', 2000);

-- E2E先週賞の結果。**着順が入っていないと「ふりかえり待ち」に出ない**（結果が出たかで分ける → isSettled）。
-- 馬は他のテストと共有しない。
INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EHORSELASTWEEK0000000', 'E2Eセンシュウ', 2022);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey, finish_position)
VALUES ('01JE2EENTRYLASTWEEK0000000', '01JE2ERACELASTWEEK00000000', '01JE2EHORSELASTWEEK0000000', 4, 'E2E騎手', 3);

-- 40日前。**窓の外**（窓の下端は最も古くて今日の27日前）。ここに出ないことを見る。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACEOLD000000000000', date('now', '+9 hours', '-40 days'), '小倉', 9, 'E2E昔賞', 'G3', '芝', 1800);

-- ふりかえり画面（/races/[id]）で**枠の色**を見るための1レース。
--
-- **馬タイムライン用の馬とは別の馬を立てる。** あちらは「3走ぶんが日付順に並ぶ」
-- ことを見ているので、出走を足すと並びの端が変わってしまう。
--
-- 枠は白（1枠）と桃（8枠）の両端を置く。白は面が背景と同じで、
-- 輪郭が無いと消えるため、色づけが壊れたときに最初に出るのがここ。
INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EHORSEC00000000000000', 'E2Eウチワク', 2021);

INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EHORSED00000000000000', 'E2Eソトワク', 2021);

INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACEBRACKET000000000', '2026-06-21', '阪神', 11, 'E2E枠色賞', 'G3', '芝', 1600);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position)
VALUES (
	'01JE2EENTRYINNER0000000000',
	'01JE2ERACEBRACKET000000000',
	'01JE2EHORSEC00000000000000',
	1, 1, 'E2E騎手', 1
);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position)
VALUES (
	'01JE2EENTRYOUTER0000000000',
	'01JE2ERACEBRACKET000000000',
	'01JE2EHORSED00000000000000',
	8, 16, 'E2E騎手', 2
);

-- ふりかえり画面の**答え合わせ**用。枠色を見るレース（E2E枠色賞）に出走前メモを足す。
--
-- 予想で付けた印と、走ったあとの着順を並べて見られることを確かめる。
-- ◎を2着の馬（ソトワク）、○を1着の馬（ウチワク）に置いて、「本命が負けて対抗が勝った」
-- 形にする。どちらも当たった形だと、印と着順の対応が入れ替わっていても気づけない。
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at)
VALUES (
	'01JE2EPREVIEWOUTER00000000',
	'01JE2EUSER0000000000000000',
	'preview',
	'01JE2ERACEBRACKET000000000',
	'01JE2EHORSED00000000000000',
	'01JE2EENTRYOUTER0000000000',
	'外枠でも先行できれば。',
	'["次走買い"]',
	'◎',
	'2026-06-21'
);

INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at)
VALUES (
	'01JE2EPREVIEWINNER00000000',
	'01JE2EUSER0000000000000000',
	'preview',
	'01JE2ERACEBRACKET000000000',
	'01JE2EHORSEC00000000000000',
	'01JE2EENTRYINNER0000000000',
	'',
	'[]',
	'○',
	'2026-06-21'
);

-- 上りは入っているが、出走馬は気にしている2頭だけ（実際は16頭立て）。
-- 入っている馬の中だけで上りの順位を数えると嘘になるので、タイムだけが出る。
UPDATE race SET field_size = 16 WHERE id = '01JE2ERACEBRACKET000000000';
-- ラップ（1600m なので8区間）。出走馬がそろっていないので実際の展開は出ないが、ラップはレース全体の値なので出る。
UPDATE race SET laps = '[12.3,10.9,11.3,11.6,11.8,11.5,11.2,11.9]' WHERE id = '01JE2ERACEBRACKET000000000';
UPDATE race_entry SET last_3f = 33.8 WHERE id = '01JE2EENTRYINNER0000000000';
UPDATE race_entry SET last_3f = 34.1 WHERE id = '01JE2EENTRYOUTER0000000000';

-- **別のユーザー**が同じレースに付けた出走前メモ。どの画面にも出てはいけない。
-- 答え合わせは自分の印だけで組むので、他人の◎が混ざると「自分の予想」が嘘になる。
INSERT OR REPLACE INTO user (id, google_sub, email, display_name, role)
VALUES ('01JE2EOTHERUSER00000000000', 'e2e-other-google-sub', 'other@example.invalid', 'E2E 別ユーザー', 'user');

INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at)
VALUES (
	'01JE2EOTHERPREVIEW00000000',
	'01JE2EOTHERUSER00000000000',
	'preview',
	'01JE2ERACEBRACKET000000000',
	'01JE2EHORSEC00000000000000',
	'01JE2EENTRYINNER0000000000',
	'他人の見立て。見えてはいけない。',
	'[]',
	'×',
	'2026-06-21'
);

-- **共有の切り替え**を E2E で押すための非公開メモ。ダッシュボードの「最近のメモ」に出る。
--
-- `PRIVATE_NOTE_ID` を使わないのは、あちらは「非公開なら 404」を見るテストが読むため。
-- 並列に走ると、共有した瞬間に向こうが 200 を見て落ちる。
INSERT OR REPLACE INTO note (id, author_id, kind, horse_id, body, tags, visibility, occurred_at)
VALUES (
	'01JE2ETOGGLESHARENOTE00000',
	'01JE2EUSER0000000000000000',
	'horse',
	'01JE2EHORSEC00000000000000',
	'共有を切り替えて確かめるメモ。',
	'[]',
	'private',
	'2026-06-01'
);

-- ダッシュボードの**今週出走する注目馬**用。今週のレース（E2E今週賞）に3頭を足す。
--
-- 日付は流した日から決める（今週のレースが今日なので、メモはそれより前に置く）。
-- 注目馬は「その馬に付けた一番新しい結論の札」で決まるので、
-- 買い → 消しと書き換えた馬を1頭混ぜて、古い札を拾っていないかを見る。
INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EHORSEWATCH0000000000', 'E2Eチュウモク', 2022);

INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EHORSEDROP00000000000', 'E2Eミカギリ', 2022);

INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EHORSEOTHERS000000000', 'E2Eタニンノウマ', 2022);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey)
VALUES ('01JE2EENTRYWATCH0000000000', '01JE2ERACETHISWEEK00000000', '01JE2EHORSEWATCH0000000000', 3, 'E2E騎手');

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey)
VALUES ('01JE2EENTRYDROP00000000000', '01JE2ERACETHISWEEK00000000', '01JE2EHORSEDROP00000000000', 7, 'E2E騎手');

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey)
VALUES ('01JE2EENTRYOTHERS000000000', '01JE2ERACETHISWEEK00000000', '01JE2EHORSEOTHERS000000000', 9, 'E2Eワカテ騎手');

-- 買い。理由の札（不利）も添わること。
INSERT OR REPLACE INTO note (id, author_id, kind, horse_id, body, tags, occurred_at)
VALUES (
	'01JE2EWATCHBUYNOTE00000000',
	'01JE2EUSER0000000000000000',
	'horse',
	'01JE2EHORSEWATCH0000000000',
	'前走は直線で詰まった。次は買い。',
	'["次走買い","不利"]',
	date('now', '+9 hours', '-20 days')
);

-- 買い → 消し。**新しい消しが正**で、古い買いの本文は注目馬に出てはいけない。
INSERT OR REPLACE INTO note (id, author_id, kind, horse_id, body, tags, occurred_at)
VALUES (
	'01JE2EDROPOLDBUYNOTE000000',
	'01JE2EUSER0000000000000000',
	'horse',
	'01JE2EHORSEDROP00000000000',
	'昔は買いだと思っていた。',
	'["次走買い"]',
	date('now', '+9 hours', '-60 days')
);

INSERT OR REPLACE INTO note (id, author_id, kind, horse_id, body, tags, occurred_at)
VALUES (
	'01JE2EDROPNEWNOTE000000000',
	'01JE2EUSER0000000000000000',
	'horse',
	'01JE2EHORSEDROP00000000000',
	'距離が合わない。見限る。',
	'["次走消し"]',
	date('now', '+9 hours', '-15 days')
);

-- **別のユーザー**が付けた買い。自分の注目馬には出てはいけない。
INSERT OR REPLACE INTO note (id, author_id, kind, horse_id, body, tags, occurred_at)
VALUES (
	'01JE2EOTHERSWATCHNOTE00000',
	'01JE2EOTHERUSER00000000000',
	'horse',
	'01JE2EHORSEOTHERS000000000',
	'他人の注目馬。見えてはいけない。',
	'["次走買い"]',
	date('now', '+9 hours', '-20 days')
);

-- **ふりかえり待ち**用。10日前のレース（E2E先週賞）に見立てだけ書いて、ふりかえりは書かない。
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, body, tags, occurred_at)
VALUES (
	'01JE2ELASTWEEKOUTLOOK00000',
	'01JE2EUSER0000000000000000',
	'race_preview',
	'01JE2ERACELASTWEEK00000000',
	'前残りの馬場とみる。',
	'[]',
	date('now', '+9 hours', '-10 days')
);

-- **ふりかえり待ちの一覧**（/awaiting-review）用。どれも50日前後で、ホームの今週・先週には出ない（それより前の件数に数えられる）。
-- 週は日によって変わるので、テストは週を固定で言わない。馬は他のテストと共有しない。
--   E2E古い宿題賞 — 見立てだけ書いた。表示を見る専用（書き込まない）
--   E2E書く宿題賞 — 見立てだけ書いた。ふりかえりを保存して消えることを見る専用（テストの最後に宿題へ戻す）
--   E2E候補だけ賞 — 候補の ✓ だけ。**出てはいけない**
--   E2E他人の予想賞 — 他人の印だけ。**出てはいけない**
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES
	('01JE2ERACEAWAITOLD0000000', date('now', '+9 hours', '-50 days'), '新潟', 8, 'E2E古い宿題賞', NULL, '芝', 1600),
	('01JE2ERACEAWAITWRITE000000', date('now', '+9 hours', '-51 days'), '新潟', 9, 'E2E書く宿題賞', NULL, '芝', 1800),
	('01JE2ERACEAWAITCAND0000000', date('now', '+9 hours', '-52 days'), '新潟', 10, 'E2E候補だけ賞', NULL, '芝', 2000),
	('01JE2ERACEAWAITOTHER000000', date('now', '+9 hours', '-53 days'), '新潟', 11, 'E2E他人の予想賞', NULL, '芝', 2200);

INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES
	('01JE2EHORSEAWAITOLD000000', 'E2Eヤクソクイチ', 2022),
	('01JE2EHORSEAWAITWRITE0000', 'E2Eヤクソクニ', 2022),
	('01JE2EHORSEAWAITCAND00000', 'E2Eヤクソクサン', 2022),
	('01JE2EHORSEAWAITOTHER0000', 'E2Eヤクソクヨン', 2022);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey, finish_position)
VALUES
	('01JE2EENTRYAWAITOLD000000', '01JE2ERACEAWAITOLD0000000', '01JE2EHORSEAWAITOLD000000', 1, 'E2E騎手', 1),
	('01JE2EENTRYAWAITWRITE0000', '01JE2ERACEAWAITWRITE000000', '01JE2EHORSEAWAITWRITE0000', 1, 'E2E騎手', 1),
	('01JE2EENTRYAWAITCAND00000', '01JE2ERACEAWAITCAND0000000', '01JE2EHORSEAWAITCAND00000', 1, 'E2E騎手', 1),
	('01JE2EENTRYAWAITOTHER0000', '01JE2ERACEAWAITOTHER000000', '01JE2EHORSEAWAITOTHER0000', 1, 'E2E騎手', 1);

-- 最近のメモ（作成の新しい順に20件）の上位を埋めないよう、created_at は古くしておく。
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at, created_at)
VALUES
	('01JE2EAWAITOLDOUTLOOK0000', '01JE2EUSER0000000000000000', 'race_preview', '01JE2ERACEAWAITOLD0000000', NULL, NULL, '古い宿題の見立て。', '[]', NULL, date('now', '+9 hours', '-50 days'), unixepoch('2020-01-01')),
	('01JE2EAWAITWRITEOUTLOOK00', '01JE2EUSER0000000000000000', 'race_preview', '01JE2ERACEAWAITWRITE000000', NULL, NULL, '書く宿題の見立て。', '[]', NULL, date('now', '+9 hours', '-51 days'), unixepoch('2020-01-01')),
	('01JE2EAWAITCANDIDATE00000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEAWAITCAND0000000', '01JE2EHORSEAWAITCAND00000', '01JE2EENTRYAWAITCAND00000', '', '[]', '✓', date('now', '+9 hours', '-52 days'), unixepoch('2020-01-01')),
	('01JE2EAWAITOTHERMARK00000', '01JE2EOTHERUSER00000000000', 'preview', '01JE2ERACEAWAITOTHER000000', '01JE2EHORSEAWAITOTHER0000', '01JE2EENTRYAWAITOTHER0000', '', '[]', '◎', date('now', '+9 hours', '-53 days'), unixepoch('2020-01-01'));

-- 予想画面（E2E予想賞・京都 芝2200m）で**同じ条件の過去のレースのメモ**を見るための行。
--
-- 同じ条件（京都・芝・2200m）のレースに自分のふりかえりを1本、他人のふりかえりを1本。
-- 距離だけ違うレース（京都 芝1800m）にも自分のふりかえりを1本置き、条件で絞れているかを見る。
-- 頭数（field_size）と勝ち馬は馬柱の2行目「16頭 3枠5番 … E2E勝ち馬（0.4）」に出る。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance, field_size, winner_name, runner_up_name)
VALUES ('01JE2ERACESAMECOND0000000', '2026-04-26', '京都', 11, 'E2E同条件賞', 'G2', '芝', 2200, 16, 'E2E勝ち馬', 'E2E2着馬');

INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACEOTHERDIST000000', '2026-05-03', '京都', 11, 'E2E別距離賞', 'G2', '芝', 1800);

INSERT OR REPLACE INTO note (id, author_id, kind, race_id, body, tags, occurred_at)
VALUES (
	'01JE2ESAMECONDNOTE0000000',
	'01JE2EUSER0000000000000000',
	'race',
	'01JE2ERACESAMECOND0000000',
	'内が止まらない馬場だった。外差しは届かない。',
	'[]',
	'2026-04-26'
);

INSERT OR REPLACE INTO note (id, author_id, kind, race_id, body, tags, occurred_at)
VALUES (
	'01JE2EOTHERSAMECOND000000',
	'01JE2EOTHERUSER00000000000',
	'race',
	'01JE2ERACESAMECOND0000000',
	'他人のレースメモ。見えてはいけない。',
	'[]',
	'2026-04-26'
);

INSERT OR REPLACE INTO note (id, author_id, kind, race_id, body, tags, occurred_at)
VALUES (
	'01JE2EOTHERDISTNOTE000000',
	'01JE2EUSER0000000000000000',
	'race',
	'01JE2ERACEOTHERDIST000000',
	'距離が違うので出てはいけない。',
	'[]',
	'2026-05-03'
);

-- 予想画面の馬（E2Eプレビューホース）の**前走の結論**。同条件のレースを4着で走り、
-- ふりかえりで「次走買い」「不利」を付けた。予想画面の行の見出しにこの札が出る。
-- タイムと通過順は、馬柱の2行目に出ることを見るために入れてある。
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position, finish_time, passing, time_diff)
VALUES (
	'01JE2EENTRYSAMECOND000000',
	'01JE2ERACESAMECOND0000000',
	'01JE2EHORSEB00000000000000',
	3, 5, 'E2E騎手', 4, '2:12.8', '8-8-7-6', 0.4
);

-- 同じ馬の、それより前の2走。馬柱に3走が縦に並んだときの見え方（着順を縦に追えるか、
-- 2行目がまとまりの右端の下に揃うか）を画面カタログで見るための行。
-- 1走は頭数・枠・人気・上がり・タイム・通過順まで入っていて勝ち馬が無い。もう1走は勝った走で、
-- 頭数・枠・タイム・通過順が無い（2行目は馬番・騎手と、2着馬とのタイム差になる）。
-- 条件戦・2025年に置いて、レース一覧の既定（今年の重賞）とダッシュボードには出ないようにする。
-- 天候も入れてある。ふりかえり画面の見出しの3行目「馬場：稍重 / 天候：曇」を画面カタログ（race-review-going）で見せる。
-- 勝った走（E2E霜月特別ハンデキャップ）のレース名は、実データの長い名前（「サウジアラビアロイヤルC」など全角12文字ほど）と
-- 同じくらいの幅（半角3文字＋全角10文字）にしてある。
-- 390px の馬柱でレース名が省略も折り返しもされず1行で出ること（#218）を、画面カタログ
-- （race-preview-details・race-review-details）で見るため。短くしない。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, class_name, surface, distance, track_condition, weather, field_size)
VALUES ('01JE2ERACEPASTRUN100000000', '2025-12-28', '中山', 10, 'E2E師走特別', '3勝クラス', '芝', 2000, '稍重', '曇', 14);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position, popularity, last_3f, finish_time, passing)
VALUES (
	'01JE2EENTRYPASTRUN10000000',
	'01JE2ERACEPASTRUN100000000',
	'01JE2EHORSEB00000000000000',
	5, 7, 'E2E騎手', 2, 3, 34.9, '2:01.3', '3-3-3-2'
);

INSERT OR REPLACE INTO race (id, date, course, race_number, name, class_name, surface, distance, track_condition, runner_up_name)
VALUES ('01JE2ERACEPASTRUN200000000', '2025-11-09', '東京', 10, 'E2E霜月特別ハンデキャップ', '2勝クラス', '芝', 2400, '良', 'E2E霜月2着馬');

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, horse_number, jockey, finish_position, popularity, last_3f, time_diff)
VALUES (
	'01JE2EENTRYPASTRUN20000000',
	'01JE2ERACEPASTRUN200000000',
	'01JE2EHORSEB00000000000000',
	2, 'E2E騎手', 1, 1, 33.8, -0.2
);

-- 同じ馬の、レコードの走。JRA の結果で「レコード」と書かれた1着（race_entry.record = 1）で、
-- 馬柱の3段目とふりかえりの走りの数字のタイムが黒地に白文字になる（画面カタログの race-review-record）。
-- 同タイムの2着馬（E2Eレコード2着馬）には付けない。time_diff は勝った走の書き方（2着との差を負）で、同タイムなので 0.0。
-- 条件戦にして、レース一覧の既定には出さない。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, class_name, surface, distance, track_condition, runner_up_name)
VALUES ('01JE2ERACERECORD0000000000', '2025-11-30', '東京', 11, 'E2Eレコード特別', '3勝クラス', '芝', 2400, '良', 'E2Eレコード2着馬');

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position, popularity, last_3f, finish_time, time_diff, record)
VALUES (
	'01JE2EENTRYRECORD000000000',
	'01JE2ERACERECORD0000000000',
	'01JE2EHORSEB00000000000000',
	4, 6, 'E2E騎手', 1, 2, 33.5, '2:20.3', 0.0, 1
);

INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, occurred_at)
VALUES (
	'01JE2ESAMECONDENTRY000000',
	'01JE2EUSER0000000000000000',
	'entry',
	'01JE2ERACESAMECOND0000000',
	'01JE2EHORSEB00000000000000',
	'01JE2EENTRYSAMECOND000000',
	'直線で前が壁。脚は余していた。',
	'["次走買い","不利"]',
	'2026-04-26'
);

-- 予想印の**見本**。6つの印（◎ ○ ▲ △ ☆ ×）を1頭ずつに付け、着順も入れてある。
--
-- 印の色を変えたときに、全部の印を並べて見比べるためのレース（画面カタログの race-review-marks /
-- race-preview-marks）。ほかのテストはこのレースを見ないので、印を増やす・変えるときもここだけ直せばよい。
-- ☆ は2着（穴が来た）、× は着外（消しが当たった）にして、答え合わせの色の出方も一度に見られるようにする。
-- 条件戦にしてあるので、レース一覧の既定（今年の重賞）には出ない。
-- メモの created_at は古い日付に固定する。ダッシュボードの「最近のメモ」は作った順の新しい20件なので、
-- 既定（seed を流した時刻）のままだとこの6件が先頭に来て、共有中のメモなどほかのテストが見るメモを押し出す。
INSERT OR REPLACE INTO race (id, date, course, race_number, name, grade, surface, distance)
VALUES ('01JE2ERACEMARKS00000000000', '2026-06-07', '東京', 10, 'E2E印見本特別', '3勝クラス', '芝', 1800);

-- 出走馬の行の性齢（ふりかえり・予想）を見せる。ホンメイ=牡4・タイコウ=牝4・アナウマ=セ4、
-- 性が無く生年だけの馬は `4歳`、メモノミは性も生年も無いので何も出ない。
INSERT OR REPLACE INTO horse (id, name, birth_year, sex)
VALUES ('01JE2EMARKHORSE10000000000', 'E2Eホンメイ', 2022, '牡');
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position)
VALUES ('01JE2EENTRYMARK10000000000', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE10000000000', 1, 1, 'E2E騎手', 1);
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at, created_at)
VALUES ('01JE2EPREVIEWMARK100000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE10000000000', '01JE2EENTRYMARK10000000000', '', '[]', '◎', '2026-06-07', unixepoch('2026-06-07'));

INSERT OR REPLACE INTO horse (id, name, birth_year, sex)
VALUES ('01JE2EMARKHORSE20000000000', 'E2Eタイコウ', 2022, '牝');
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position)
VALUES ('01JE2EENTRYMARK20000000000', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE20000000000', 2, 2, 'E2E騎手', 5);
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at, created_at)
VALUES ('01JE2EPREVIEWMARK200000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE20000000000', '01JE2EENTRYMARK20000000000', '', '[]', '○', '2026-06-07', unixepoch('2026-06-07'));

INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EMARKHORSE30000000000', 'E2Eタンアナ', 2022);
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position)
VALUES ('01JE2EENTRYMARK30000000000', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE30000000000', 3, 3, 'E2E騎手', 3);
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at, created_at)
VALUES ('01JE2EPREVIEWMARK300000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE30000000000', '01JE2EENTRYMARK30000000000', '', '[]', '▲', '2026-06-07', unixepoch('2026-06-07'));

INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EMARKHORSE40000000000', 'E2Eレンシタ', 2022);
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position)
VALUES ('01JE2EENTRYMARK40000000000', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE40000000000', 4, 4, 'E2E騎手', 6);
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at, created_at)
VALUES ('01JE2EPREVIEWMARK400000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE40000000000', '01JE2EENTRYMARK40000000000', '', '[]', '△', '2026-06-07', unixepoch('2026-06-07'));

INSERT OR REPLACE INTO horse (id, name, birth_year, sex)
VALUES ('01JE2EMARKHORSE50000000000', 'アナウマスペシャル', 2022, 'セ');
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position)
VALUES ('01JE2EENTRYMARK50000000000', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE50000000000', 5, 5, 'E2E騎手', 2);
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at, created_at)
VALUES ('01JE2EPREVIEWMARK500000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE50000000000', '01JE2EENTRYMARK50000000000', '', '[]', '☆', '2026-06-07', unixepoch('2026-06-07'));

INSERT OR REPLACE INTO horse (id, name, birth_year)
VALUES ('01JE2EMARKHORSE60000000000', 'E2Eケシウマ', 2022);
INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position)
VALUES ('01JE2EENTRYMARK60000000000', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE60000000000', 6, 6, 'E2E騎手', 4);
INSERT OR REPLACE INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at, created_at)
VALUES ('01JE2EPREVIEWMARK600000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE60000000000', '01JE2EENTRYMARK60000000000', '', '[]', '×', '2026-06-07', unixepoch('2026-06-07'));

-- 印を付けず本文だけ保存した馬も、まとめで欠けないことを確認する。
INSERT INTO horse (id, name)
VALUES ('01JE2EMARKHORSE70000000000', 'E2Eメモノミ');
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number)
VALUES ('01JE2EENTRYMARK70000000000', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE70000000000', 7, 7);
INSERT INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, mark, occurred_at)
VALUES ('01JE2EPREVIEWMARK700000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEMARKS00000000000', '01JE2EMARKHORSE70000000000', '01JE2EENTRYMARK70000000000', '印は保留。距離延長での走りに注目。', NULL, '2026-06-07');

-- ふりかえり画面の通過順・上りの順位・確定の人気と単勝・馬体重・着差用（人気は予想画面の単勝オッズの並びにそろえた）。上り1〜3位が別々の馬に付き、
-- 位置取りと着順が入れ替わる（⑤アナウマは通過順 6-6-5-5 から2着）ようにしてある。
-- メモノミ（着順なし）は通過順も上りも無いまま＝3段目も出さない形（取消なので頭数は6）。
-- 上りの順位は、上りの入った頭数が頭数（field_size）と同じときだけ出る。
-- 確定の単勝（odds）は人気の順に低い（予想画面の race_odds とは別の値）。馬体重は増・減・±0・増減なし（④）・馬体重なし（⑥）を混ぜた。
-- 着差は 1着が NULL、ほかは着差の表記（`3.1/2` の `.` は整数と分数の区切り。run-stats の marginLengths）。
UPDATE race SET field_size = 6 WHERE id = '01JE2ERACEMARKS00000000000';
-- ラップ（1800m なので9区間）。前半3F 36.0・後半3F 34.6（後半が1.4秒速い）。予想のペースはスロー。
UPDATE race SET laps = '[12.6,11.4,12.0,12.5,12.4,12.2,11.6,11.2,11.8]' WHERE id = '01JE2ERACEMARKS00000000000';
UPDATE race_entry SET passing = '2-2-2-2', last_3f = 34.0, popularity = 1, odds = 2.8, horse_weight = 486, horse_weight_diff = 4, margin = NULL, finish_time = '1:47.2' WHERE id = '01JE2EENTRYMARK10000000000';
UPDATE race_entry SET passing = '5-5-6-6', last_3f = 34.8, popularity = 2, odds = 4.6, horse_weight = 502, horse_weight_diff = -6, margin = '2', finish_time = '1:48.0' WHERE id = '01JE2EENTRYMARK20000000000';
UPDATE race_entry SET passing = '1-1-1-1', last_3f = 34.6, popularity = 3, odds = 6.7, horse_weight = 470, horse_weight_diff = 0, margin = '1/2', finish_time = '1:47.5' WHERE id = '01JE2EENTRYMARK30000000000';
UPDATE race_entry SET passing = '4-4-4-4', last_3f = 35.3, popularity = 5, odds = 15.2, horse_weight = 458, horse_weight_diff = NULL, margin = '3.1/2', finish_time = '1:48.4' WHERE id = '01JE2EENTRYMARK40000000000';
UPDATE race_entry SET blinker = 1, passing = '6-6-5-5', last_3f = 33.7, popularity = 6, odds = 28.9, horse_weight = 480, horse_weight_diff = 8, margin = 'クビ', finish_time = '1:47.3' WHERE id = '01JE2EENTRYMARK50000000000';
UPDATE race_entry SET passing = '3-3-3-3', last_3f = 34.4, popularity = 4, odds = 9.1, horse_weight = NULL, horse_weight_diff = NULL, margin = '1.1/4', finish_time = '1:47.8' WHERE id = '01JE2EENTRYMARK60000000000';

-- 展開の予想の見本。印見本のレースの見立てに、3局面の隊列を置いてある。
-- 予想画面（畳んだ1行・盤面）・予想まとめ・ふりかえり（開催前の見立て）のキャプチャで使う。
-- created_at は過去にする。今にするとダッシュボードの「最近のメモ」の先頭を取り、ほかのテストが見るメモを押し出す。
INSERT INTO note (id, author_id, kind, race_id, body, flow, occurred_at, created_at)
VALUES ('01JE2EMARKSFLOW00000000000', '01JE2EUSER0000000000000000', 'race_preview', '01JE2ERACEMARKS00000000000', '', '{"pace":"スロー","start":{"spots":[{"entryId":"01JE2EENTRYMARK30000000000","x":0,"y":0},{"entryId":"01JE2EENTRYMARK10000000000","x":1,"y":0},{"entryId":"01JE2EENTRYMARK50000000000","x":1,"y":1},{"entryId":"01JE2EENTRYMARK20000000000","x":3,"y":0},{"entryId":"01JE2EENTRYMARK40000000000","x":4,"y":1},{"entryId":"01JE2EENTRYMARK60000000000","x":6,"y":0},{"entryId":"01JE2EENTRYMARK70000000000","x":7,"y":2}],"memo":"③が楽にハナ。①は好位の内"},"corner4":{"spots":[{"entryId":"01JE2EENTRYMARK30000000000","x":0,"y":0},{"entryId":"01JE2EENTRYMARK10000000000","x":1,"y":0},{"entryId":"01JE2EENTRYMARK50000000000","x":1,"y":1},{"entryId":"01JE2EENTRYMARK20000000000","x":2,"y":2},{"entryId":"01JE2EENTRYMARK40000000000","x":4,"y":1},{"entryId":"01JE2EENTRYMARK60000000000","x":5,"y":0},{"entryId":"01JE2EENTRYMARK70000000000","x":6,"y":3}],"memo":"②が外から押し上げる"},"finish":{"spots":[{"entryId":"01JE2EENTRYMARK10000000000","x":0,"y":0},{"entryId":"01JE2EENTRYMARK20000000000","x":0,"y":2},{"entryId":"01JE2EENTRYMARK30000000000","x":1,"y":0},{"entryId":"01JE2EENTRYMARK50000000000","x":2,"y":1},{"entryId":"01JE2EENTRYMARK70000000000","x":3,"y":3},{"entryId":"01JE2EENTRYMARK40000000000","x":4,"y":1},{"entryId":"01JE2EENTRYMARK60000000000","x":6,"y":0}],"memo":""}}', '2026-06-07', unixepoch('2026-06-07'));

-- 印見本のレースのオッズ。人気と人気順の並べ替えを見る（予想画面のキャプチャ race-preview-marks も）。
-- 馬番2と3は同じオッズで、どちらも2人気（次は4人気に飛ぶ）。馬番7は取消で単勝が無く、人気も付かない。
-- 馬番5は3桁のオッズ（単勝・複勝とも欄の幅いっぱいになる値）で、隣の欄とくっつかないかを見る。
-- 人気順: ① → ②③ → ⑥ → ④ → ⑤ → ⑦。時点は 2026-06-07 14:30 JST。
INSERT OR REPLACE INTO race_odds (race_id, horse_number, win_odds, place_odds_min, place_odds_max, as_of, fetched_at)
VALUES
	('01JE2ERACEMARKS00000000000', 1, 2.8, 1.2, 1.5, 1780810200, 1780810260),
	('01JE2ERACEMARKS00000000000', 2, 5.1, 1.6, 2.4, 1780810200, 1780810260),
	('01JE2ERACEMARKS00000000000', 3, 5.1, 1.7, 2.6, 1780810200, 1780810260),
	('01JE2ERACEMARKS00000000000', 4, 12.4, 2.9, 4.8, 1780810200, 1780810260),
	('01JE2ERACEMARKS00000000000', 5, 123.4, 18.2, 30.5, 1780810200, 1780810260),
	('01JE2ERACEMARKS00000000000', 6, 8.9, 2.2, 3.6, 1780810200, 1780810260),
	('01JE2ERACEMARKS00000000000', 7, NULL, NULL, NULL, 1780810200, 1780810260);

-- 展開の予想を保存するテスト専用。ほかの予想の保存テストとデータを共有しない。
INSERT INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACEFLOW000000000000', '2099-05-06', '中山', 11, 'E2E展開賞', '芝', 2000, '右');
INSERT INTO horse (id, name) VALUES ('01JE2EFLOWHORSE10000000000', 'E2Eニゲウマ'), ('01JE2EFLOWHORSE20000000000', 'E2Eオイコミ');
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number)
VALUES ('01JE2EFLOWENTRY10000000000', '01JE2ERACEFLOW000000000000', '01JE2EFLOWHORSE10000000000', 1, 1),
       ('01JE2EFLOWENTRY20000000000', '01JE2ERACEFLOW000000000000', '01JE2EFLOWHORSE20000000000', 2, 2);

-- WebMCP の下書き→保存専用。共通の馬を使い、保存先のレースと出走馬は分ける。
INSERT INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACEWEBMCP0000000000', '2099-05-12', '京都', 12, 'E2E AI下書き賞', '芝', 2200, '右');
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number)
VALUES ('01JE2EWEBMCPENTRY100000000', '01JE2ERACEWEBMCP0000000000', '01JE2EFLOWHORSE10000000000', 1, 1),
       ('01JE2EWEBMCPENTRY200000000', '01JE2ERACEWEBMCP0000000000', '01JE2EFLOWHORSE20000000000', 2, 2);

-- MCP の save_my_race_preview 専用。別のユーザーのトークンで書くので、書いたメモは自分の画面とキャプチャには出ない（レースはマスタなので一覧には並ぶ）。
-- 出走2頭。1頭目には別のユーザーの出走前メモ（本文と札）があり、印だけ書き換えても本文が残るのを見る。
INSERT INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACEMCPWRITE00000000', '2099-05-19', '東京', 11, 'E2E AI予想賞', '芝', 1600, '左');
INSERT INTO horse (id, name) VALUES ('01JE2EHORSEMCPWRITEA000000', 'E2Eエーアイ'), ('01JE2EHORSEMCPWRITEB000000', 'E2Eビーアイ');
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number)
VALUES ('01JE2EENTRYMCPWRITEA000000', '01JE2ERACEMCPWRITE00000000', '01JE2EHORSEMCPWRITEA000000', 1, 1),
       ('01JE2EENTRYMCPWRITEB000000', '01JE2ERACEMCPWRITE00000000', '01JE2EHORSEMCPWRITEB000000', 2, 2);
INSERT INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at)
VALUES ('01JE2EMCPWRITEPREVIEW00000', '01JE2EOTHERUSER00000000000', 'preview', '01JE2ERACEMCPWRITE00000000', '01JE2EHORSEMCPWRITEA000000', '01JE2EENTRYMCPWRITEA000000', 'MCPで消えてはいけない本文。', '["不利"]', '○', '2099-05-19');

-- MCP の save_my_race_review 専用。開催済み（2025-10-05）で、別のユーザーのトークンで書くので、自分の画面とキャプチャには出ない。
-- 年は seed に既にある 2025 を選ぶ（2001 は一覧のページ送りの件数を数える。新しい年は年の選択肢を増やす）。
-- 出走2頭。1頭目には別のユーザーのふりかえりメモ（本文と札）があり、札だけ書き換えても本文が残るのを見る。
INSERT INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACEMCPREVIEW0000000', '2025-10-05', '京都', 11, 'E2E AIふりかえり賞', '芝', 2000, '右');
INSERT INTO horse (id, name) VALUES ('01JE2EHORSEMCPREVIEWA00000', 'E2Eエーアール'), ('01JE2EHORSEMCPREVIEWB00000', 'E2Eビーアール');
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number)
VALUES ('01JE2EENTRYMCPREVIEWA00000', '01JE2ERACEMCPREVIEW0000000', '01JE2EHORSEMCPREVIEWA00000', 1, 1),
       ('01JE2EENTRYMCPREVIEWB00000', '01JE2ERACEMCPREVIEW0000000', '01JE2EHORSEMCPREVIEWB00000', 2, 2);
INSERT INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at)
VALUES ('01JE2EMCPREVIEWNOTE0000000', '01JE2EOTHERUSER00000000000', 'entry', '01JE2ERACEMCPREVIEW0000000', '01JE2EHORSEMCPREVIEWA00000', '01JE2EENTRYMCPREVIEWA00000', 'MCPのふりかえりで消えてはいけない本文。', '["不利"]', NULL, '2025-10-05');

-- 18頭・枠順前（馬番も枠も無い）で3局面すべてに展開を置いたレース。畳んだ行の折り返しと高さ、頭2文字のコマを撮る。
INSERT INTO race (id, date, course, race_number, name, surface, distance)
VALUES ('01JE2ERACEFLOW180000000000', '2099-05-07', '阪神', 11, 'E2E多頭数賞', '芝', 2400);
INSERT INTO horse (id, name) VALUES ('01JE2EFLOW18H0000000000001', 'アカツキ'), ('01JE2EFLOW18H0000000000002', 'イナズマ'), ('01JE2EFLOW18H0000000000003', 'ウミカゼ'), ('01JE2EFLOW18H0000000000004', 'エンブレム'), ('01JE2EFLOW18H0000000000005', 'オーロラ'), ('01JE2EFLOW18H0000000000006', 'カゲロウ'), ('01JE2EFLOW18H0000000000007', 'キセキ'), ('01JE2EFLOW18H0000000000008', 'クモマ'), ('01JE2EFLOW18H0000000000009', 'ケヤキ'), ('01JE2EFLOW18H0000000000010', 'コハク'), ('01JE2EFLOW18H0000000000011', 'サクラ'), ('01JE2EFLOW18H0000000000012', 'シグレ'), ('01JE2EFLOW18H0000000000013', 'スバル'), ('01JE2EFLOW18H0000000000014', 'セイラン'), ('01JE2EFLOW18H0000000000015', 'ソヨカゼ'), ('01JE2EFLOW18H0000000000016', 'タイガ'), ('01JE2EFLOW18H0000000000017', 'チドリ'), ('01JE2EFLOW18H0000000000018', 'ツバサ');
INSERT INTO race_entry (id, race_id, horse_id) VALUES ('01JE2EFLOW18E0000000000001', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000001'), ('01JE2EFLOW18E0000000000002', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000002'), ('01JE2EFLOW18E0000000000003', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000003'), ('01JE2EFLOW18E0000000000004', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000004'), ('01JE2EFLOW18E0000000000005', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000005'), ('01JE2EFLOW18E0000000000006', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000006'), ('01JE2EFLOW18E0000000000007', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000007'), ('01JE2EFLOW18E0000000000008', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000008'), ('01JE2EFLOW18E0000000000009', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000009'), ('01JE2EFLOW18E0000000000010', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000010'), ('01JE2EFLOW18E0000000000011', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000011'), ('01JE2EFLOW18E0000000000012', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000012'), ('01JE2EFLOW18E0000000000013', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000013'), ('01JE2EFLOW18E0000000000014', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000014'), ('01JE2EFLOW18E0000000000015', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000015'), ('01JE2EFLOW18E0000000000016', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000016'), ('01JE2EFLOW18E0000000000017', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000017'), ('01JE2EFLOW18E0000000000018', '01JE2ERACEFLOW180000000000', '01JE2EFLOW18H0000000000018');
INSERT INTO note (id, author_id, kind, race_id, body, flow, occurred_at, created_at)
VALUES ('01JE2EFLOW18NOTE0000000000', '01JE2EUSER0000000000000000', 'race_preview', '01JE2ERACEFLOW180000000000', '', '{"pace":"ハイ","start":{"spots":[{"entryId":"01JE2EFLOW18E0000000000001","x":0,"y":0},{"entryId":"01JE2EFLOW18E0000000000002","x":0,"y":1},{"entryId":"01JE2EFLOW18E0000000000003","x":1,"y":0},{"entryId":"01JE2EFLOW18E0000000000004","x":1,"y":1},{"entryId":"01JE2EFLOW18E0000000000005","x":2,"y":0},{"entryId":"01JE2EFLOW18E0000000000006","x":2,"y":1},{"entryId":"01JE2EFLOW18E0000000000007","x":3,"y":0},{"entryId":"01JE2EFLOW18E0000000000008","x":3,"y":1},{"entryId":"01JE2EFLOW18E0000000000009","x":4,"y":0},{"entryId":"01JE2EFLOW18E0000000000010","x":4,"y":1},{"entryId":"01JE2EFLOW18E0000000000011","x":5,"y":0},{"entryId":"01JE2EFLOW18E0000000000012","x":5,"y":1},{"entryId":"01JE2EFLOW18E0000000000013","x":6,"y":0},{"entryId":"01JE2EFLOW18E0000000000014","x":6,"y":1},{"entryId":"01JE2EFLOW18E0000000000015","x":7,"y":0},{"entryId":"01JE2EFLOW18E0000000000016","x":7,"y":1},{"entryId":"01JE2EFLOW18E0000000000017","x":8,"y":0},{"entryId":"01JE2EFLOW18E0000000000018","x":8,"y":1}],"memo":"内の先行勢が競り合う"},"corner4":{"spots":[{"entryId":"01JE2EFLOW18E0000000000001","x":0,"y":0},{"entryId":"01JE2EFLOW18E0000000000002","x":0,"y":1},{"entryId":"01JE2EFLOW18E0000000000003","x":0,"y":2},{"entryId":"01JE2EFLOW18E0000000000004","x":1,"y":0},{"entryId":"01JE2EFLOW18E0000000000005","x":1,"y":1},{"entryId":"01JE2EFLOW18E0000000000006","x":1,"y":2},{"entryId":"01JE2EFLOW18E0000000000007","x":2,"y":0},{"entryId":"01JE2EFLOW18E0000000000008","x":2,"y":1},{"entryId":"01JE2EFLOW18E0000000000009","x":2,"y":2},{"entryId":"01JE2EFLOW18E0000000000010","x":3,"y":0},{"entryId":"01JE2EFLOW18E0000000000011","x":3,"y":1},{"entryId":"01JE2EFLOW18E0000000000012","x":3,"y":2},{"entryId":"01JE2EFLOW18E0000000000013","x":4,"y":0},{"entryId":"01JE2EFLOW18E0000000000014","x":4,"y":1},{"entryId":"01JE2EFLOW18E0000000000015","x":4,"y":2},{"entryId":"01JE2EFLOW18E0000000000016","x":5,"y":0},{"entryId":"01JE2EFLOW18E0000000000017","x":5,"y":1},{"entryId":"01JE2EFLOW18E0000000000018","x":5,"y":2}],"memo":""},"finish":{"spots":[{"entryId":"01JE2EFLOW18E0000000000001","x":0,"y":0},{"entryId":"01JE2EFLOW18E0000000000002","x":7,"y":2},{"entryId":"01JE2EFLOW18E0000000000003","x":4,"y":0},{"entryId":"01JE2EFLOW18E0000000000004","x":1,"y":2},{"entryId":"01JE2EFLOW18E0000000000005","x":8,"y":0},{"entryId":"01JE2EFLOW18E0000000000006","x":5,"y":2},{"entryId":"01JE2EFLOW18E0000000000007","x":2,"y":0},{"entryId":"01JE2EFLOW18E0000000000008","x":9,"y":2},{"entryId":"01JE2EFLOW18E0000000000009","x":6,"y":0},{"entryId":"01JE2EFLOW18E0000000000010","x":3,"y":2},{"entryId":"01JE2EFLOW18E0000000000011","x":0,"y":1},{"entryId":"01JE2EFLOW18E0000000000012","x":7,"y":3},{"entryId":"01JE2EFLOW18E0000000000013","x":4,"y":1},{"entryId":"01JE2EFLOW18E0000000000014","x":1,"y":3},{"entryId":"01JE2EFLOW18E0000000000015","x":8,"y":1},{"entryId":"01JE2EFLOW18E0000000000016","x":5,"y":3},{"entryId":"01JE2EFLOW18E0000000000017","x":2,"y":1},{"entryId":"01JE2EFLOW18E0000000000018","x":9,"y":3}],"memo":"外から差し込む"}}', '2099-05-07', unixepoch('2020-01-01'));

-- 予想まとめの操作テスト専用。他の予想の保存テストとデータを共有しない。
INSERT INTO horse (id,name) VALUES ('01JE2EHORSESUMMARY0000000','E2Eまとめホース');
INSERT INTO race (id,date,course,race_number,name,surface,distance)
VALUES ('01JE2ERACESUMMARY000000000','2099-05-04','東京',10,'E2Eまとめ賞','芝',1600);
INSERT INTO race_entry (id,race_id,horse_id,bracket,horse_number)
VALUES ('01JE2EENTRYSUMMARY0000000','01JE2ERACESUMMARY000000000','01JE2EHORSESUMMARY0000000',1,1);
INSERT INTO note (id,author_id,kind,race_id,body,occurred_at)
VALUES ('01JE2ESUMMARYOUTLOOK00000','01JE2EUSER0000000000000000','race_preview','01JE2ERACESUMMARY000000000','まとめ用の見立て。前半はゆっくり。','2099-05-04');
INSERT INTO note (id,author_id,kind,race_id,horse_id,race_entry_id,body,mark,occurred_at)
VALUES ('01JE2ESUMMARYPREVIEW00000','01JE2EUSER0000000000000000','preview','01JE2ERACESUMMARY000000000','01JE2EHORSESUMMARY0000000','01JE2EENTRYSUMMARY0000000','まとめ用のメモ。内枠を評価。','◎','2099-05-04');

-- 候補のチェック（✓）をまとめに出す見本（screens の race-summary-candidate）。
-- ◎（本文あり）・✓（本文あり）・✓（本文も札も無し）の3頭。
INSERT INTO race (id,date,course,race_number,name,surface,distance)
VALUES ('01JE2ERACECANDIDATE0000000','2099-05-20','東京',9,'E2E候補見本特別','芝',1600);
INSERT INTO horse (id,name) VALUES ('01JE2EHORSECANDIDATEA0000','E2Eホンメイカ'), ('01JE2EHORSECANDIDATEB0000','E2Eコウホイチ'), ('01JE2EHORSECANDIDATEC0000','E2Eコウホニ');
INSERT INTO race_entry (id,race_id,horse_id,bracket,horse_number)
VALUES ('01JE2EENTRYCANDIDATEA0000','01JE2ERACECANDIDATE0000000','01JE2EHORSECANDIDATEA0000',1,1),
       ('01JE2EENTRYCANDIDATEB0000','01JE2ERACECANDIDATE0000000','01JE2EHORSECANDIDATEB0000',2,2),
       ('01JE2EENTRYCANDIDATEC0000','01JE2ERACECANDIDATE0000000','01JE2EHORSECANDIDATEC0000',3,3);
-- created_at を古くするのは、ダッシュボードの「最近のメモ」（作った順の新しい20件）を押し出さないため。
INSERT INTO note (id,author_id,kind,race_id,horse_id,race_entry_id,body,mark,occurred_at,created_at)
VALUES ('01JE2ECANDIDATENOTEA00000','01JE2EUSER0000000000000000','preview','01JE2ERACECANDIDATE0000000','01JE2EHORSECANDIDATEA0000','01JE2EENTRYCANDIDATEA0000','本命。内枠を評価。','◎','2099-05-20',unixepoch('2026-01-01')),
       ('01JE2ECANDIDATENOTEB00000','01JE2EUSER0000000000000000','preview','01JE2ERACECANDIDATE0000000','01JE2EHORSECANDIDATEB0000','01JE2EENTRYCANDIDATEB0000','候補。追い切りを見て決める。','✓','2099-05-20',unixepoch('2026-01-01')),
       ('01JE2ECANDIDATENOTEC00000','01JE2EUSER0000000000000000','preview','01JE2ERACECANDIDATE0000000','01JE2EHORSECANDIDATEC0000','01JE2EENTRYCANDIDATEC0000','','✓','2099-05-20',unixepoch('2026-01-01'));

-- 端末共有の操作テスト用。既存のまとめ操作テストと書き込み先を分ける。
INSERT INTO race (id,date,course,race_number,name,surface,distance)
VALUES ('01JE2ERACENATIVESHARE00000','2099-05-05','東京',11,'E2E端末共有賞','芝',1600);
INSERT INTO note (id,author_id,kind,race_id,body,occurred_at)
VALUES ('01JE2ENATIVESHARENOTE0000','01JE2EUSER0000000000000000','race_preview','01JE2ERACENATIVESHARE00000','端末共有用の見立て。','2099-05-05');

-- 公開ページのキャプチャ用。共有コピーなので元のメモは変えない。
INSERT INTO race_share (id,author_id,race_id,content)
VALUES ('01JE2ESHAREDRACE0000000000','01JE2EUSER0000000000000000','01JE2ERACEMARKS00000000000',
'{"race":{"name":"E2E印見本賞","meeting":"東京11R","spec":"2026-06-07 · 芝1600m / 左","grade":"G1"},"body":"前半は落ち着いた流れを想定。直線の末脚を重視したい。","flow":{"pace":"スロー","leadsRight":true,"start":{"memo":"③が楽にハナ。①は好位の内","spots":[{"horseNumber":3,"bracket":3,"horseName":"E2Eタンアナ","x":0,"y":0},{"horseNumber":1,"bracket":1,"horseName":"E2Eホンメイ","x":1,"y":0},{"horseNumber":5,"bracket":5,"horseName":"アナウマスペシャル","x":1,"y":1},{"horseNumber":2,"bracket":2,"horseName":"E2Eタイコウ","x":3,"y":0},{"horseNumber":4,"bracket":4,"horseName":"E2Eレンシタ","x":4,"y":1},{"horseNumber":6,"bracket":6,"horseName":"E2Eケシウマ","x":6,"y":0},{"horseNumber":7,"bracket":7,"horseName":"E2Eメモノミ","x":7,"y":2}]},"corner4":{"memo":"②が外から押し上げる","spots":[{"horseNumber":3,"bracket":3,"horseName":"E2Eタンアナ","x":0,"y":0},{"horseNumber":1,"bracket":1,"horseName":"E2Eホンメイ","x":1,"y":0},{"horseNumber":5,"bracket":5,"horseName":"アナウマスペシャル","x":1,"y":1},{"horseNumber":2,"bracket":2,"horseName":"E2Eタイコウ","x":2,"y":2},{"horseNumber":4,"bracket":4,"horseName":"E2Eレンシタ","x":4,"y":1},{"horseNumber":6,"bracket":6,"horseName":"E2Eケシウマ","x":5,"y":0},{"horseNumber":7,"bracket":7,"horseName":"E2Eメモノミ","x":6,"y":3}]},"finish":{"memo":"","spots":[{"horseNumber":1,"bracket":1,"horseName":"E2Eホンメイ","x":0,"y":0},{"horseNumber":2,"bracket":2,"horseName":"E2Eタイコウ","x":0,"y":2},{"horseNumber":3,"bracket":3,"horseName":"E2Eタンアナ","x":1,"y":0},{"horseNumber":5,"bracket":5,"horseName":"アナウマスペシャル","x":2,"y":1},{"horseNumber":7,"bracket":7,"horseName":"E2Eメモノミ","x":3,"y":3},{"horseNumber":4,"bracket":4,"horseName":"E2Eレンシタ","x":4,"y":1},{"horseNumber":6,"bracket":6,"horseName":"E2Eケシウマ","x":6,"y":0}]}},"rows":[{"horseName":"E2Eモウイットウ","horseNumber":9,"bracket":5,"body":"同じ本命印の中では馬番順。","mark":"◎","tags":[]},{"horseName":"E2Eホンメイ","horseNumber":1,"bracket":1,"body":"好位で脚をためられれば。前走の末脚に期待。","mark":"◎","tags":[]},{"horseName":"E2Eタイコウ","horseNumber":2,"bracket":2,"body":"展開が向きそう。長く脚を使える点を評価。","mark":"○","tags":[]},{"horseName":"E2Eタンアナ","horseNumber":3,"bracket":3,"body":"","mark":"▲","tags":[]},{"horseName":"E2Eレンシタ","horseNumber":4,"bracket":4,"body":"","mark":"△","tags":[]},{"horseName":"アナウマスペシャル","horseNumber":5,"bracket":5,"body":"","mark":"☆","tags":[]},{"horseName":"E2Eコウホ","horseNumber":8,"bracket":8,"body":"候補。","mark":"✓","tags":[]},{"horseName":"E2Eケシウマ","horseNumber":6,"bracket":6,"body":"","mark":"×","tags":[]},{"horseName":"E2Eメモノミ","horseNumber":7,"bracket":7,"body":"印は保留。距離延長での走りに注目。","mark":null,"tags":[]}]}');

-- 共有の画像（og.png）のキャプチャ用。本人の共有一覧（/settings/shares）を変えないよう、別ユーザーの共有にする。
-- 印が11頭以上（2列と「ほか n 頭」、長いレース名）と、印が無く見立てだけのもの。
INSERT INTO race_share (id,author_id,race_id,content)
VALUES ('01JE2ESHAREDMANYMARKS00000','01JE2EOTHERUSER00000000000','01JE2ERACEEMPTY00000000000',
'{"race":{"name":"E2E朝日杯フューチュリティステークス記念","meeting":"阪神11R","spec":"2099-06-06 · 芝1800m / 右外 / 良 / 晴","grade":"G3"},"body":"","rows":[{"horseName":"E2Eイチバン","horseNumber":1,"bracket":1,"body":"","mark":"◎","tags":[]},{"horseName":"E2Eニバンテ","horseNumber":2,"bracket":2,"body":"","mark":"○","tags":[]},{"horseName":"E2Eサンバンテ","horseNumber":3,"bracket":2,"body":"","mark":"▲","tags":[]},{"horseName":"E2Eアスクビクターモア","horseNumber":4,"bracket":3,"body":"","mark":"△","tags":[]},{"horseName":"E2Eゴバン","horseNumber":5,"bracket":4,"body":"","mark":"△","tags":[]},{"horseName":"E2Eロクバン","horseNumber":6,"bracket":4,"body":"","mark":"△","tags":[]},{"horseName":"E2Eナナバン","horseNumber":7,"bracket":5,"body":"","mark":"☆","tags":[]},{"horseName":"E2Eハチバン","horseNumber":8,"bracket":6,"body":"","mark":"×","tags":[]},{"horseName":"E2Eキュウバン","horseNumber":9,"bracket":6,"body":"","mark":"△","tags":[]},{"horseName":"E2Eジュウバン","horseNumber":10,"bracket":7,"body":"","mark":"△","tags":[]},{"horseName":"E2Eジュウイチ","horseNumber":11,"bracket":8,"body":"","mark":"△","tags":[]},{"horseName":"E2Eジュウニ","horseNumber":12,"bracket":8,"body":"","mark":null,"tags":[]}]}');
INSERT INTO race_share (id,author_id,race_id,content)
VALUES ('01JE2ESHAREDOUTLOOK0000000','01JE2EOTHERUSER00000000000','01JE2ERACEMARKS00000000000',
'{"race":{"name":"E2E印見本賞","meeting":"東京11R","spec":"2026-06-07 · 芝1600m / 左","grade":"G1"},"body":"前半は落ち着いた流れを想定。直線の末脚を重視したい。\n内枠の先行馬が有利な馬場で、外差しは届きにくい。雨が降れば時計のかかる消耗戦になりそうで、その場合は印を見直す。","rows":[{"horseName":"E2Eメモノミ","horseNumber":7,"bracket":7,"body":"印は保留。","mark":null,"tags":[]}]}');

-- 未保存の件数と、保存したときの件数がそろうことを見る専用のレース（save-count.e2e.ts）。
-- 出走2頭のうち1頭には出走前メモが保存済み。もう1頭に本文・札・印を付けて保存したとき、
-- 未保存も保存も「1件」になること（欄の数でも、保存済みのメモの総数でもない）を見る。
-- **開催済み**にして、予想とふりかえりの両方を開けるようにする。日付を古くするのは、
-- ダッシュボード（直近3週）やほかのテストのレースの馬柱に出てこないようにするため。
INSERT INTO race (id,date,course,race_number,name,surface,distance)
VALUES ('01JE2ERACECOUNT0000000000','2019-05-03','東京',9,'E2E件数賞','芝',1600);
INSERT INTO horse (id,name) VALUES ('01JE2EHORSECOUNTA00000000','E2Eカキズミ');
INSERT INTO horse (id,name) VALUES ('01JE2EHORSECOUNTB00000000','E2Eコレカラ');
INSERT INTO race_entry (id,race_id,horse_id,bracket,horse_number)
VALUES ('01JE2EENTRYCOUNTA00000000','01JE2ERACECOUNT0000000000','01JE2EHORSECOUNTA00000000',1,1);
INSERT INTO race_entry (id,race_id,horse_id,bracket,horse_number)
VALUES ('01JE2EENTRYCOUNTB00000000','01JE2ERACECOUNT0000000000','01JE2EHORSECOUNTB00000000',2,2);
-- created_at を古くするのは、ダッシュボードの「最近のメモ」（作った順の新しい20件）を押し出さないため。
INSERT INTO note (id,author_id,kind,race_id,horse_id,race_entry_id,body,mark,occurred_at,created_at)
VALUES ('01JE2ECOUNTPREVIEW0000000','01JE2EUSER0000000000000000','preview','01JE2ERACECOUNT0000000000','01JE2EHORSECOUNTA00000000','01JE2EENTRYCOUNTA00000000','保存済みのメモ。','○','2019-05-03',unixepoch('2026-01-01'));

-- 推しの馬（favorite_horse）。ダッシュボードの「推しの出走予定」と、馬の画面の「推しにする／推しから外す」を見る。
-- - E2Eテストホース — 出走予定（2099-04-04 E2E未来賞）がある推し
-- - E2Eソトワク — 走り終えたレースしか無い推し（ダッシュボードの予定には出ず、馬一覧の「推し馬のみ」に出る）
-- - E2Eタニンノウマ — **別のユーザー**の推し。今週出走するが、自分のダッシュボードには出てはいけない
-- E2Eミカギリ（今週出走）は誰の推しでもない。E2E が推しにして、外して確かめる。
-- - E2Eハズシイチ・E2Eハズシニ — 出走の無い、一般ユーザーの推し。馬一覧の「推し馬のみ」から外す専用（名前順で E2Eテストホースの後ろ）
-- - no-words のユーザーは E2Eソトワクだけを推している（推しはいるが出走予定が0件のダッシュボード）
INSERT OR REPLACE INTO horse (id, name, birth_year) VALUES
	('01JE2EHORSEHAZUSHI1000000', 'E2Eハズシイチ', 2021),
	('01JE2EHORSEHAZUSHI2000000', 'E2Eハズシニ', 2021);

INSERT OR REPLACE INTO favorite_horse (user_id, horse_id)
VALUES
	('01JE2EUSER0000000000000000', '01JE2EHORSE000000000000000'),
	('01JE2EUSER0000000000000000', '01JE2EHORSED00000000000000'),
	('01JE2EUSER0000000000000000', '01JE2EHORSEHAZUSHI1000000'),
	('01JE2EUSER0000000000000000', '01JE2EHORSEHAZUSHI2000000'),
	('01JE2EOTHERUSER00000000000', '01JE2EHORSEOTHERS000000000');

-- 騎手（/jockeys）。騎手はマスタを持たず、出走馬の騎手名で束ねる。
-- 「E2E騎手」は上の出走のほとんどに乗っている（メモの付いた騎乗・付いていない騎乗・出走予定がそろう）。
-- 「E2Eワカテ騎手」は今週のレースの1騎乗だけ（一覧に2人並べ、札で絞ると1人になるのを見る）。
-- まとめは自分のものと、**別のユーザー**のもの（どの画面にも出てはいけない）。
INSERT OR REPLACE INTO jockey_note (user_id, jockey, body, tags)
VALUES (
	'01JE2EUSER0000000000000000',
	'E2E騎手',
	'中山の内回りは前に行く。人気薄でも粘り込む。',
	'["中山巧者","芝巧者","先行が多い","穴で怖い"]'
);

INSERT OR REPLACE INTO jockey_note (user_id, jockey, body, tags)
VALUES ('01JE2EOTHERUSER00000000000', 'E2E騎手', '他人の騎手のまとめ。見えてはいけない。', '["東京巧者"]');

-- ふりかえり画面の「実際の展開」用。**展開の予想もメモも置いていない**レース
-- （予想していなくても、4角とゴール前の隊列が結果から出ることを見る）。
-- 6頭立てで全頭入れ、頭数（field_size）もある。4角は①と③が同じ2番手（同じ列に並ぶ）。
-- ⑥は4コーナーの手前で競走中止（通過順が `4-4-5` と3つで切れる）。最後の数字は4角ではないので、
-- 4角の隊列には出さない（各馬の行の通過順は `4-4-5` のまま出す）。
INSERT INTO race (id, date, course, race_number, name, class_name, surface, distance, direction, field_size)
VALUES ('01JE2ERACEACTUALFLOW000000', '2026-06-28', '福島', 11, 'E2E実際展開賞', '3勝クラス', '芝', 1800, '右', 6);
INSERT INTO horse (id, name, birth_year) VALUES
	('01JE2EACTUALHORSE100000000', 'E2Eサンバンテ', 2022),
	('01JE2EACTUALHORSE200000000', 'E2Eハナキリ', 2022),
	('01JE2EACTUALHORSE300000000', 'E2Eマクリ', 2022),
	('01JE2EACTUALHORSE400000000', 'E2Eバテル', 2022),
	('01JE2EACTUALHORSE500000000', 'E2Eオイコミ', 2022),
	('01JE2EACTUALHORSE600000000', 'E2Eチュウシ', 2022);
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number, finish_position, passing, last_3f, popularity) VALUES
	('01JE2EACTUALENTRY100000000', '01JE2ERACEACTUALFLOW000000', '01JE2EACTUALHORSE100000000', 1, 1, 1, '3-3-3-2', 34.5, 1),
	('01JE2EACTUALENTRY200000000', '01JE2ERACEACTUALFLOW000000', '01JE2EACTUALHORSE200000000', 2, 2, 2, '1-1-1-1', 35.0, 3),
	('01JE2EACTUALENTRY300000000', '01JE2ERACEACTUALFLOW000000', '01JE2EACTUALHORSE300000000', 3, 3, 3, '5-5-4-2', 34.2, 2),
	('01JE2EACTUALENTRY400000000', '01JE2ERACEACTUALFLOW000000', '01JE2EACTUALHORSE400000000', 4, 4, 4, '2-2-2-4', 35.3, 5),
	('01JE2EACTUALENTRY500000000', '01JE2ERACEACTUALFLOW000000', '01JE2EACTUALHORSE500000000', 5, 5, 5, '6-6-6-6', 34.8, 6),
	('01JE2EACTUALENTRY600000000', '01JE2ERACEACTUALFLOW000000', '01JE2EACTUALHORSE600000000', 6, 6, NULL, '4-4-5', NULL, 4);

-- ふりかえり画面の「実際の展開」を18頭立てで見る（キャプチャ用。予想もメモも無い）。
-- 4角は同じ順位の馬が並ぶ形（3番手が4頭・7番手が5頭…）で、順位の列ごとに1マスへ積む（5頭目は後ろのマスへ送る）。
-- ゴール前は着差がそろっていて（勝ち馬だけ NULL）、着差の累積でマスに置く（注記に1マスの馬身が出る）。
INSERT INTO race (id, date, course, race_number, name, class_name, surface, distance, direction, field_size)
VALUES ('01JE2ERACEACTUALFLOW180000', '2026-05-24', '東京', 11, 'E2E十八頭賞', '3勝クラス', '芝', 2400, '左', 18);
INSERT INTO horse (id, name, birth_year) VALUES
	('01JE2EACT18HORSE0100000000', 'E2E十八頭01', 2022),
	('01JE2EACT18HORSE0200000000', 'E2E十八頭02', 2022),
	('01JE2EACT18HORSE0300000000', 'E2E十八頭03', 2022),
	('01JE2EACT18HORSE0400000000', 'E2E十八頭04', 2022),
	('01JE2EACT18HORSE0500000000', 'E2E十八頭05', 2022),
	('01JE2EACT18HORSE0600000000', 'E2E十八頭06', 2022),
	('01JE2EACT18HORSE0700000000', 'E2E十八頭07', 2022),
	('01JE2EACT18HORSE0800000000', 'E2E十八頭08', 2022),
	('01JE2EACT18HORSE0900000000', 'E2E十八頭09', 2022),
	('01JE2EACT18HORSE1000000000', 'E2E十八頭10', 2022),
	('01JE2EACT18HORSE1100000000', 'E2E十八頭11', 2022),
	('01JE2EACT18HORSE1200000000', 'E2E十八頭12', 2022),
	('01JE2EACT18HORSE1300000000', 'E2E十八頭13', 2022),
	('01JE2EACT18HORSE1400000000', 'E2E十八頭14', 2022),
	('01JE2EACT18HORSE1500000000', 'E2E十八頭15', 2022),
	('01JE2EACT18HORSE1600000000', 'E2E十八頭16', 2022),
	('01JE2EACT18HORSE1700000000', 'E2E十八頭17', 2022),
	('01JE2EACT18HORSE1800000000', 'E2E十八頭18', 2022);
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number, finish_position, passing, margin) VALUES
	('01JE2EACT18ENTRY0100000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0100000000', 1, 1, 6, '7-7-7-7', '1/2'),
	('01JE2EACT18ENTRY0200000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0200000000', 1, 2, 7, '7-7-7-7', '2'),
	('01JE2EACT18ENTRY0300000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0300000000', 2, 3, 4, '3-3-3-3', 'クビ'),
	('01JE2EACT18ENTRY0400000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0400000000', 2, 4, 5, '17-17-17-17', 'クビ'),
	('01JE2EACT18ENTRY0500000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0500000000', 3, 5, 13, '15-15-15-15', 'アタマ'),
	('01JE2EACT18ENTRY0600000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0600000000', 3, 6, 3, '3-3-3-3', 'クビ'),
	('01JE2EACT18ENTRY0700000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0700000000', 4, 7, 14, '12-12-12-12', '3/4'),
	('01JE2EACT18ENTRY0800000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0800000000', 4, 8, 18, '7-7-7-7', '2'),
	('01JE2EACT18ENTRY0900000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE0900000000', 5, 9, 11, '1-1-1-1', '1/2'),
	('01JE2EACT18ENTRY1000000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1000000000', 5, 10, 2, '3-3-3-3', '3/4'),
	('01JE2EACT18ENTRY1100000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1100000000', 6, 11, 12, '12-12-12-12', 'クビ'),
	('01JE2EACT18ENTRY1200000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1200000000', 6, 12, 1, '2-2-2-2', NULL),
	('01JE2EACT18ENTRY1300000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1300000000', 7, 13, 8, '15-15-15-15', 'クビ'),
	('01JE2EACT18ENTRY1400000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1400000000', 7, 14, 17, '12-12-12-12', 'クビ'),
	('01JE2EACT18ENTRY1500000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1500000000', 7, 15, 15, '17-17-17-17', 'ハナ'),
	('01JE2EACT18ENTRY1600000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1600000000', 8, 16, 10, '7-7-7-7', '1/2'),
	('01JE2EACT18ENTRY1700000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1700000000', 8, 17, 16, '3-3-3-3', '3/4'),
	('01JE2EACT18ENTRY1800000000', '01JE2ERACEACTUALFLOW180000', '01JE2EACT18HORSE1800000000', 8, 18, 9, '7-7-7-7', 'クビ');

-- 一覧を100件ずつ読むところ（下端で続きを読む）。1ページ（100件）を超えるレースと馬。
-- レースは 2001 年の条件戦に置く。既定の一覧（今年の重賞）・ダッシュボード・今週の重賞には出ず、
-- `?year=2001` と全件（`?year=`）の末尾にだけ並ぶ。出走馬は付けない（馬のタイムライン・騎手に出さない）。
WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 105)
INSERT INTO race (id, date, course, race_number, name, class_name, surface, distance)
SELECT printf('01JE2EPAGERACE%012d', i), date('2001-01-01', '+' || i || ' days'), '中山', 1,
	printf('E2E一覧レース%03d', i), '未勝利', 'ダート', 1200
FROM s;
-- 馬は「E2E一覧ウマ」で始まる 105 頭。名前の順で `/horses` の1ページ目の大半を占める。
WITH RECURSIVE s(i) AS (SELECT 1 UNION ALL SELECT i + 1 FROM s WHERE i < 105)
INSERT INTO horse (id, name)
SELECT printf('01JE2EPAGEHORSE%011d', i), printf('E2E一覧ウマ%03d', i) FROM s;

-- MCP の連携（OAuth）。/mcp を叩く E2E と、連携の一覧の画面に使う。
-- トークンの id は e2e/seed.ts の MCP_TOKENS の SHA-256（セッションと同じ）。期限は 2099 年。
-- - 自分（E2E ユーザー）が全部（races:read・notes:read・notes:write・reviews:write）を許した連携
-- - 自分が races:read だけを許した連携（別のクライアント）
-- - 別のユーザーが全部を許した連携（別のクライアント名）。**同じ tool でも別の人のメモだけが返る**こと、
--   自分の「AIとの連携」に出ず、自分からは解除できないことを見る
INSERT OR REPLACE INTO oauth_client (id, name, redirect_uris) VALUES
	('uma_client_e2eall', 'E2E クライアント', '["https://claude.ai/api/mcp/auth_callback"]'),
	('uma_client_e2eraces', 'E2E 読むだけのクライアント', '["http://127.0.0.1:33418/callback"]'),
	('uma_client_e2eother', 'E2E 別ユーザーのクライアント', '["https://chatgpt.com/connector_platform_oauth_redirect"]');

INSERT OR REPLACE INTO oauth_grant (id, user_id, client_id, scopes, last_used_at, created_at) VALUES
	('01JE2EGRANTALL000000000000', '01JE2EUSER0000000000000000', 'uma_client_e2eall', '["races:read","notes:read","notes:write","reviews:write"]', 1790000000, 1789000000),
	('01JE2EGRANTRACES0000000000', '01JE2EUSER0000000000000000', 'uma_client_e2eraces', '["races:read"]', NULL, 1789500000),
	('01JE2EGRANTOTHER0000000000', '01JE2EOTHERUSER00000000000', 'uma_client_e2eother', '["races:read","notes:read","notes:write","reviews:write"]', NULL, 1789000000);

INSERT OR REPLACE INTO oauth_token (id, grant_id, kind, scopes, expires_at) VALUES
	('0e400dfb476f6feb9018d955467c93b966a16d5199d3ccbcae2184afa73e4996', '01JE2EGRANTALL000000000000', 'access', '["races:read","notes:read","notes:write","reviews:write"]', 4102444800),
	('1d5a0c60c1912f9524f910f36a82cf5304a14d5a4346eac5bf86fece89eb603d', '01JE2EGRANTRACES0000000000', 'access', '["races:read"]', 4102444800),
	('ac81b8eb749d9c897fd935dca90c37e0be6458e0c855fb790650a0178db435c5', '01JE2EGRANTOTHER0000000000', 'access', '["races:read","notes:read","notes:write","reviews:write"]', 4102444800);

-- Client ID Metadata Document（CIMD）のクライアント。同意画面で「提供元」が出るのを撮る。
-- 文書は取りに行かせない（fetched_at を 2099 年にして、保存した内容を使わせる）。
INSERT OR REPLACE INTO oauth_client (id, name, redirect_uris, source, fetched_at) VALUES
	('https://client.example/uma-memo/client-metadata.json', 'E2E メタデータのクライアント', '["https://claude.ai/api/mcp/auth_callback"]', 'metadata', 4102444800);

-- 自分が CIMD のクライアントに許した連携。「AIとの連携」に「提供元: client.example」が出るのを撮る・確かめる。
UPDATE oauth_client SET connected_at = 1789600000 WHERE id = 'https://client.example/uma-memo/client-metadata.json';
INSERT OR REPLACE INTO oauth_grant (id, user_id, client_id, scopes, last_used_at, created_at) VALUES
	('01JE2EGRANTMETADATA0000000', '01JE2EUSER0000000000000000', 'https://client.example/uma-memo/client-metadata.json', '["races:read","notes:read"]', NULL, 1789600000);

-- MCP の今週の利用量。week_start は今週の始まり（水曜 12:00 JST = 水曜 03:00 UTC）を SQL で出す
-- （1970-01-07 水曜 03:00 UTC = 529200 秒から、7日 = 604800 秒ごと）。
-- - E2E ユーザー: 読み取り 123/500 = 24%、書き込み 7/100 = 7%。「AIとの連携」の「今週の利用量」に出る。
--   MCP の E2E で呼んで数が増えても、% が大きく変わらない程度にしてある。
-- - リセット専用のユーザー: 管理画面でリセットする E2E だけが使う（並列で走るので、ほかのテストと共有しない）。
INSERT OR REPLACE INTO mcp_usage (user_id, week_start, reads, writes) VALUES
	('01JE2EUSER0000000000000000',
	 ((CAST(strftime('%s', 'now') AS INTEGER) - 529200) / 604800) * 604800 + 529200, 123, 7);

INSERT OR REPLACE INTO user (id, google_sub, email, display_name, role)
VALUES ('01JE2EMCPRESETUSER000000000', 'e2e-mcp-reset-google-sub', 'mcp-reset@example.invalid', 'E2E リセット対象', 'user');

INSERT OR REPLACE INTO mcp_usage (user_id, week_start, reads, writes) VALUES
	('01JE2EMCPRESETUSER000000000',
	 ((CAST(strftime('%s', 'now') AS INTEGER) - 529200) / 604800) * 604800 + 529200, 500, 50);

-- サイト管理者の今週の利用量（読み取り 500/500 = 100%、書き込み 30/100 = 30%）。
-- 「AIとの連携」の上限に達した状態を撮る（screens: settings-connections-limit）。管理者のトークンで MCP を呼ぶ E2E は無い。
INSERT OR REPLACE INTO mcp_usage (user_id, week_start, reads, writes) VALUES
	('01JE2EADMIN000000000000000',
	 ((CAST(strftime('%s', 'now') AS INTEGER) - 529200) / 604800) * 604800 + 529200, 500, 30);

-- 重賞（/graded-races）。重賞はレース名を別名の表で寄せた鍵で束ねる。
-- 別名の表（src/lib/utils/graded-race.ts）にある実名を使う: 今年・一昨年は「オールカマー」、去年は別名の「産経賞オールカマー」。
-- 日付は seed を流した年の12/31（今年は未来のまま。去年・一昨年は同じ月日）。
-- seed を 12/31 に流すと今年の行は開催予定にならず、graded-races.e2e.ts の開催予定の確認が落ちる
-- （年に1日。0時をまたぐのと同じく、今回の変更による失敗ではない）。
-- 今年は未来で何も書かない。去年は見立て（ペース付き）・ふりかえり・印2つ・勝ち馬あり。一昨年はメモなし。
-- メモは一般ユーザーのものだけ（admin にはメモを書かない）。別のユーザーが去年に書いたメモと傾向は、どこにも出てはいけない。
INSERT INTO race (id, date, course, race_number, name, grade, surface, distance, track_condition, winner_name)
VALUES
	('01JE2ERACEGRADEDTHIS000000', date('now', '+9 hours', 'start of year', '+11 months', '+30 days'), '中山', 11, 'オールカマー', 'G2', '芝', 2200, NULL, NULL),
	('01JE2ERACEGRADEDLAST000000', date('now', '+9 hours', 'start of year', '+11 months', '+30 days', '-1 year'), '中山', 11, '産経賞オールカマー', 'G3', '芝', 2200, '良', 'E2E重賞イチバン'),
	('01JE2ERACEGRADEDPREV000000', date('now', '+9 hours', 'start of year', '+11 months', '+30 days', '-2 years'), '中山', 11, 'オールカマー', 'G3', '芝', 2200, '重', NULL),
	-- 3年前は場が違う（新潟）。過去の好走馬で「条件が違う」が出る。その前の年（4年前〜10年前）は未登録のまま。
	('01JE2ERACEGRADED3YAGO0000', date('now', '+9 hours', 'start of year', '+11 months', '+30 days', '-3 years'), '新潟', 11, '産経賞オールカマー', 'G3', '芝', 2200, '良', NULL),
	-- 紹介の表に載っている重賞（今年の天皇賞（秋））。レース情報タブに条件・優先出走権・前哨戦・コースの特徴が出る。
	-- 去年の産経賞オールカマー（上）が前哨戦の窓に入る。
	('01JE2ERACEGRADEDPROFILE000', date('now', '+9 hours', 'start of year', '+11 months', '+30 days'), '東京', 11, '天皇賞（秋）', 'G1', '芝', 2000, NULL, NULL);
-- 過去の好走馬（graded-races.e2e.ts）の見本。父・母父は「ある」と「無い」を混ぜる。人気と騎手は実在しない名前にする。
-- 去年（中山）: 1〜3着がそろう。一昨年（中山）: 1着だけ（一部だけ）。3年前（新潟）: 1〜3着がそろい、去年と同じ馬と同じ騎手が1つずつ入る。
-- 4年前〜10年前は未登録。
INSERT INTO horse (id, name, birth_year, sire, dam_sire) VALUES
	('01JE2EHORSEGRADED10000000', 'E2E重賞イチバン', 2020, 'E2E父アルファ', 'E2E母父アルファ'),
	('01JE2EHORSEGRADED20000000', 'E2E重賞ニバン', 2020, NULL, NULL),
	('01JE2EHORSEGRADED30000000', 'E2E重賞フタバ', 2020, NULL, NULL),
	('01JE2EHORSEGRADED40000000', 'E2E重賞ミツバ', 2020, 'E2E父ベータ', NULL);
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, popularity, finish_position) VALUES
	('01JE2EENTRYGRADED10000000', '01JE2ERACEGRADEDLAST000000', '01JE2EHORSEGRADED10000000', 3, 5, 'E2E重賞A', 1, 1),
	('01JE2EENTRYGRADED20000000', '01JE2ERACEGRADEDLAST000000', '01JE2EHORSEGRADED20000000', 2, 3, NULL, NULL, 4),
	('01JE2EENTRYGRADED30000000', '01JE2ERACEGRADEDLAST000000', '01JE2EHORSEGRADED30000000', 4, 7, 'E2E重賞B', 3, 2),
	('01JE2EENTRYGRADED40000000', '01JE2ERACEGRADEDLAST000000', '01JE2EHORSEGRADED40000000', 5, 9, 'E2E重賞C', 2, 3),
	('01JE2EENTRYGRADEDPREV1000', '01JE2ERACEGRADEDPREV000000', '01JE2EHORSEGRADED10000000', 1, 1, 'E2E重賞D', 4, 1),
	('01JE2EENTRYGRADED3YAGO100', '01JE2ERACEGRADED3YAGO0000', '01JE2EHORSEGRADED40000000', 1, 2, 'E2E重賞E', 10, 1),
	('01JE2EENTRYGRADED3YAGO200', '01JE2ERACEGRADED3YAGO0000', '01JE2EHORSEGRADED30000000', 2, 4, 'E2E重賞A', 3, 2),
	('01JE2EENTRYGRADED3YAGO300', '01JE2ERACEGRADED3YAGO0000', '01JE2EHORSEGRADED10000000', 3, 6, 'E2E重賞B', 6, 3);
INSERT INTO note (id, author_id, kind, race_id, body, flow, occurred_at, created_at)
VALUES ('01JE2EGRADEDOUTLOOK0000000', '01JE2EUSER0000000000000000', 'race_preview', '01JE2ERACEGRADEDLAST000000', 'E2E重賞の見立て。内枠の先行馬が残る。', '{"pace":"スロー","start":{"spots":[],"memo":""},"corner4":{"spots":[],"memo":""},"finish":{"spots":[],"memo":""}}', date('now', '+9 hours', 'start of year', '+11 months', '+30 days', '-1 year'), unixepoch('2026-06-07'));
INSERT INTO note (id, author_id, kind, race_id, body, tags, occurred_at, created_at)
VALUES ('01JE2EGRADEDREVIEW00000000', '01JE2EUSER0000000000000000', 'race', '01JE2ERACEGRADEDLAST000000', 'E2E重賞のふりかえり。スローで前が残った。', '["ペース合わず"]', date('now', '+9 hours', 'start of year', '+11 months', '+30 days', '-1 year'), unixepoch('2026-06-07'));
INSERT INTO note (id, author_id, kind, race_id, horse_id, race_entry_id, body, tags, mark, occurred_at, created_at)
VALUES
	('01JE2EGRADEDMARK1000000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEGRADEDLAST000000', '01JE2EHORSEGRADED10000000', '01JE2EENTRYGRADED10000000', 'E2E重賞の1頭ごとのメモ。出してはいけない。', '[]', '◎', date('now', '+9 hours', 'start of year', '+11 months', '+30 days', '-1 year'), unixepoch('2026-06-07')),
	('01JE2EGRADEDMARK2000000000', '01JE2EUSER0000000000000000', 'preview', '01JE2ERACEGRADEDLAST000000', '01JE2EHORSEGRADED20000000', '01JE2EENTRYGRADED20000000', '', '[]', '▲', date('now', '+9 hours', 'start of year', '+11 months', '+30 days', '-1 year'), unixepoch('2026-06-07'));
INSERT INTO note (id, author_id, kind, race_id, body, occurred_at, created_at)
VALUES ('01JE2EGRADEDOTHER0000000000', '01JE2EOTHERUSER00000000000', 'race_preview', '01JE2ERACEGRADEDLAST000000', '他人の重賞の見立て。見えてはいけない。', date('now', '+9 hours', 'start of year', '+11 months', '+30 days', '-1 year'), unixepoch('2026-06-07'));
INSERT INTO graded_race_note (user_id, race_key, body)
VALUES ('01JE2EOTHERUSER00000000000', 'オールカマー', '他人の傾向のメモ。見えてはいけない。');

-- 重賞の傾向を、予想画面とふりかえり画面に出す（graded-races.e2e.ts・screens: race-preview-graded-trend / race-review-graded-trend）。
-- 傾向を書いた重賞は「オールカマー」とは別にする（オールカマーの傾向は、一般ユーザーが E2E で書いて消す）。
-- 去年の毎日王冠。別名の表に無い名前なので、名前がそのまま鍵になる。出走馬は重賞の2頭を使い回す（馬の一覧の件数を変えない）。
-- 一般ユーザーは傾向だけを書き、レースのメモは書かない。別のユーザーの傾向は出てはいけない。
INSERT INTO race (id, date, course, race_number, name, grade, surface, distance, track_condition, winner_name)
VALUES ('01JE2ERACEGRADEDTREND00000', date('now', '+9 hours', 'start of year', '+9 months', '+9 days', '-1 year'), '東京', 11, '毎日王冠', 'G2', '芝', 1800, '良', 'E2E重賞イチバン');
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number, finish_position) VALUES
	('01JE2EENTRYTREND100000000', '01JE2ERACEGRADEDTREND00000', '01JE2EHORSEGRADED10000000', 1, 1, 1),
	('01JE2EENTRYTREND200000000', '01JE2ERACEGRADEDTREND00000', '01JE2EHORSEGRADED20000000', 2, 2, 2);
INSERT INTO graded_race_note (user_id, race_key, body) VALUES
	('01JE2EUSER0000000000000000', '毎日王冠', 'E2E重賞の傾向。天皇賞の前哨戦で、前走で好走した馬が人気でも崩れにくい。
外枠の差し馬は届かない年が多い。'),
	('01JE2EOTHERUSER00000000000', '毎日王冠', '他人の毎日王冠の傾向。見えてはいけない。');


-- 行展開の保存は専用ユーザーで、ダッシュボードの最近のメモと取り合わない。
INSERT INTO user (id, google_sub, email, display_name, role) VALUES ('01JE2EUSERROW0000000000000', 'e2e-row-google-sub', 'rows@example.invalid', 'E2E 行展開ユーザー', 'user');
INSERT INTO session (id, user_id, expires_at) VALUES ('badfa9dee369bdbdf49215171af4abdd6aec9c7a7d8803547ccd49bb06c00ace', '01JE2EUSERROW0000000000000', 4102444800);
-- Issue #168: 行展開の保存テスト専用。実際は18頭、登録は2頭だけ（上り順位を推測しない）。
INSERT INTO horse (id, name, birth_year, sex) VALUES
 ('01JE2EHORSEROWA00000000000', 'E2E行展開アカウマ', 2015, '牡'),
 ('01JE2EHORSEROWB00000000000', 'E2E行展開アオウマ', 2015, '牝');
INSERT INTO race (id, date, course, race_number, name, grade, surface, distance, direction, field_size, start_time) VALUES
 ('01JE2ERACEROW0000000000000', '2020-05-10', '東京', 11, 'E2E行展開賞', 'G3', '芝', 2000, '左', 18, '15:45'),
 ('01JE2ERACEROWPAST000000000', '2020-04-10', '東京', 11, 'E2E行展開前走', NULL, '芝', 2000, '左', 18, NULL);
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position, passing, last_3f, popularity) VALUES
 ('01JE2EENTRYROWA00000000000', '01JE2ERACEROW0000000000000', '01JE2EHORSEROWA00000000000', 1, 1, NULL, 4, '8-7-5-4', 34.2, 2),
 ('01JE2EENTRYROWB00000000000', '01JE2ERACEROW0000000000000', '01JE2EHORSEROWB00000000000', 2, 2, NULL, NULL, NULL, NULL, NULL),
 ('01JE2EENTRYROWPAST00000000', '01JE2ERACEROWPAST000000000', '01JE2EHORSEROWA00000000000', 3, 5, NULL, 4, '8-7-5-4', 34.2, 2);
INSERT INTO race_odds (race_id, horse_number, win_odds, place_odds_min, place_odds_max, as_of, fetched_at) VALUES
 ('01JE2ERACEROW0000000000000', 1, 5.1, 1.4, 1.8, 1589092200, 1589092200),
 ('01JE2ERACEROW0000000000000', 2, 2.8, 1.1, 1.3, 1589092200, 1589092200);
INSERT INTO note (id, author_id, kind, horse_id, race_id, race_entry_id, body, tags, mark, occurred_at) VALUES
 ('01JE2ENOTEROWPASTPRE000000', '01JE2EUSERROW0000000000000', 'preview', '01JE2EHORSEROWA00000000000', '01JE2ERACEROWPAST000000000', '01JE2EENTRYROWPAST00000000', '前走の出走前メモ', '["次走買い"]', '◎', '2020-04-10'),
 ('01JE2ENOTEROWPASTPOST00000', '01JE2EUSERROW0000000000000', 'entry', '01JE2EHORSEROWA00000000000', '01JE2ERACEROWPAST000000000', '01JE2EENTRYROWPAST00000000', '前走のふりかえりメモ', '["不利"]', NULL, '2020-04-10'),
 ('01JE2ENOTEROWHORSE00000000', '01JE2EUSERROW0000000000000', 'horse', '01JE2EHORSEROWA00000000000', NULL, NULL, '近況はこの走りに付けない', '[]', NULL, '2020-04-11');

INSERT INTO note (id, author_id, kind, horse_id, race_id, race_entry_id, body, tags, visibility, occurred_at) VALUES
 ('01JE2ENOTEROWOTHER00000000', '01JE2EOTHERUSER00000000000', 'entry', '01JE2EHORSEROWA00000000000', '01JE2ERACEROWPAST000000000', '01JE2EENTRYROWPAST00000000', '他人の各走メモ', '[]', 'unlisted', '2020-04-10');

-- レース直後の気づき（Issue #236）。
--
-- 言葉を登録しているのは一般ユーザー（E2E ユーザー）だけ。言葉の無い第2ユーザー（E2E 気づき無しユーザー）は、
-- 言葉が0件の案内と、他人の気づきが見えないことを見るためのもの。
-- 並びは登録順（created_at）。
INSERT INTO insight_word (user_id, word, created_at) VALUES
	('01JE2EUSER0000000000000000', '上がりが強い', unixepoch('2026-01-01') + 1),
	('01JE2EUSER0000000000000000', '内詰まり', unixepoch('2026-01-01') + 2),
	('01JE2EUSER0000000000000000', '前が壁', unixepoch('2026-01-01') + 3),
	('01JE2EUSER0000000000000000', '距離延長○', unixepoch('2026-01-01') + 4),
	('01JE2EUSER0000000000000000', '前残り', unixepoch('2026-01-01') + 5),
	('01JE2EUSER0000000000000000', '途中で諦めた', unixepoch('2026-01-01') + 6);

INSERT INTO user (id, google_sub, email, display_name, role)
VALUES ('01JE2EUSERNOWORDS000000000', 'e2e-nowords-google-sub', 'nowords@example.invalid', 'E2E 気づき無しユーザー', 'user');
-- トークンは e2e/seed.ts の NO_WORDS_SESSION_TOKEN の SHA-256。
INSERT INTO session (id, user_id, expires_at)
VALUES ('5cc232e4bec7202aa98f698795df3b0dc22e5e9d41197c4822d4a1514f585b59', '01JE2EUSERNOWORDS000000000', 4102444800);
-- 推しは E2Eソトワク（走り終えたレースだけ）の1頭。推しはいるが出走予定が0件のダッシュボードを見る。
INSERT INTO favorite_horse (user_id, horse_id)
VALUES ('01JE2EUSERNOWORDS000000000', '01JE2EHORSED00000000000000');

-- 言葉の登録・削除を押して確かめる専用のユーザー（画面カタログが読む二人と取り合わない）。
INSERT INTO user (id, google_sub, email, display_name, role)
VALUES ('01JE2EUSERWORDSEDIT0000000', 'e2e-wordsedit-google-sub', 'wordsedit@example.invalid', 'E2E 言葉登録ユーザー', 'user');
-- トークンは e2e/seed.ts の WORDS_EDIT_SESSION_TOKEN の SHA-256。
INSERT INTO session (id, user_id, expires_at)
VALUES ('3ba15d2a9c70dd016ee815f18246f5bee6ea6407b81ae2985a69905dd5edea12', '01JE2EUSERWORDSEDIT0000000', 4102444800);

INSERT INTO horse (id, name, birth_year, sex) VALUES
	('01JE2EHORSEINSIGHTV1000000', 'E2E気づきシロウマ', 2021, '牡'),
	('01JE2EHORSEINSIGHTV2000000', 'E2E気づきクロウマ', 2021, '牝'),
	('01JE2EHORSEINSIGHTW1000000', 'E2E気づきアカウマ', 2021, '牡'),
	('01JE2EHORSEINSIGHTW2000000', 'E2E気づきアオウマ', 2021, '牝'),
	('01JE2EHORSEINSIGHTN0000000', 'E2E気づきミドリ', 2021, '牡');

-- 前走（気づきが保存済み）。ふりかえり・予想の過去走と、馬の画面に出る。
INSERT INTO race (id, date, course, race_number, name, class_name, surface, distance, direction)
VALUES ('01JE2ERACEINSIGHTPAST00000', '2026-04-12', '中山', 11, 'E2E気づき前走', '3勝クラス', '芝', 2000, '右');
-- 読む見本（保存済みの気づきが付いている。テストは書き換えない。画面カタログが読む）。
INSERT INTO race (id, date, course, race_number, name, class_name, surface, distance, direction, field_size)
VALUES ('01JE2ERACEINSIGHTVIEW00000', '2026-05-17', '東京', 11, 'E2E気づき見本賞', '3勝クラス', '芝', 1600, '左', 2);
-- 書く（E2E が言葉を押し、メモを書く。見本には使わない）。
INSERT INTO race (id, date, course, race_number, name, class_name, surface, distance, direction, field_size)
VALUES ('01JE2ERACEINSIGHTWRITE0000', '2026-05-10', '東京', 10, 'E2E気づき記録賞', '3勝クラス', '芝', 1600, '左', 2);
-- 結果がまだ入っていない開催済みのレース（気づきを残していれば、一覧からふりかえりへ向く）。
INSERT INTO race (id, date, course, race_number, name, class_name, surface, distance, direction)
VALUES ('01JE2ERACEINSIGHTNORES0000', '2026-05-03', '京都', 9, 'E2E結果前気づき賞', '3勝クラス', '芝', 1800, '右');

INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_position) VALUES
	('01JE2EENTRYINSIGHTP1000000', '01JE2ERACEINSIGHTPAST00000', '01JE2EHORSEINSIGHTV1000000', 3, 5, 'E2E騎手', 6),
	('01JE2EENTRYINSIGHTV1000000', '01JE2ERACEINSIGHTVIEW00000', '01JE2EHORSEINSIGHTV1000000', 1, 1, 'E2E騎手', 1),
	('01JE2EENTRYINSIGHTV2000000', '01JE2ERACEINSIGHTVIEW00000', '01JE2EHORSEINSIGHTV2000000', 2, 2, 'E2E騎手', 2),
	('01JE2EENTRYINSIGHTW1000000', '01JE2ERACEINSIGHTWRITE0000', '01JE2EHORSEINSIGHTW1000000', 1, 1, 'E2E騎手', 1),
	('01JE2EENTRYINSIGHTW2000000', '01JE2ERACEINSIGHTWRITE0000', '01JE2EHORSEINSIGHTW2000000', 2, 2, 'E2E騎手', 2);
INSERT INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey)
VALUES ('01JE2EENTRYINSIGHTN1000000', '01JE2ERACEINSIGHTNORES0000', '01JE2EHORSEINSIGHTN0000000', 1, 1, 'E2E騎手');

INSERT INTO race_entry_insight (user_id, race_entry_id, race_id, horse_id, words, memo, occurred_at) VALUES
	('01JE2EUSER0000000000000000', '01JE2EENTRYINSIGHTP1000000', '01JE2ERACEINSIGHTPAST00000', '01JE2EHORSEINSIGHTV1000000', '["前が壁","内詰まり"]', '直線で前が壁になった。2400 なら。', '2026-04-12'),
	('01JE2EUSER0000000000000000', '01JE2EENTRYINSIGHTV1000000', '01JE2ERACEINSIGHTVIEW00000', '01JE2EHORSEINSIGHTV1000000', '["上がりが強い","距離延長○"]', '次はもう少し長い距離で。', '2026-05-17'),
	('01JE2EUSER0000000000000000', '01JE2EENTRYINSIGHTV2000000', '01JE2ERACEINSIGHTVIEW00000', '01JE2EHORSEINSIGHTV2000000', '["前残り"]', '', '2026-05-17'),
	('01JE2EUSER0000000000000000', '01JE2EENTRYINSIGHTN1000000', '01JE2ERACEINSIGHTNORES0000', '01JE2EHORSEINSIGHTN0000000', '["途中で諦めた"]', '', '2026-05-03'),
	-- 言葉無しユーザーの気づき。一般ユーザーのどの画面にも出てはいけない。
	('01JE2EUSERNOWORDS000000000', '01JE2EENTRYINSIGHTW1000000', '01JE2ERACEINSIGHTWRITE0000', '01JE2EHORSEINSIGHTW1000000', '["別のユーザーの言葉"]', '別のユーザーの気づき（見本）', '2026-05-10');

-- 予想画面の「今回の条件」（騎手・斤量と前走からの変化。entry-conditions）。ブリンカーは条件の項目ではなく、馬名の右の B と馬柱の各走で見る。
-- 6頭で、乗り替わり・斤量の増減/同じ・欠け（項目を出さない）・ブリンカーの B（着用の馬だけ）・騎手変更・取消を飛ばす・結果未投入で止まる、をそろえる。
-- コンビ成績（jockey-horse-record）: オナジは前々走も川田将雅で1着（1-0-0-1）。ノリカエ・ヘンコウは 0-0-0-0、ハジメテ・フメイ・ミケッテイは —。
-- 過去のレースも 2099 年に置く（日付が固定でも「このレースより前」であり続ける）。
INSERT INTO horse (id, name) VALUES
	('01JE2EHORSECOND10000000000', 'E2Eノリカエ'),
	('01JE2EHORSECOND20000000000', 'E2Eオナジ'),
	('01JE2EHORSECOND30000000000', 'E2Eハジメテ'),
	('01JE2EHORSECOND40000000000', 'E2Eフメイ'),
	('01JE2EHORSECOND50000000000', 'E2Eヘンコウ'),
	('01JE2EHORSECOND60000000000', 'E2Eミケッテイ');

INSERT INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACECONDNOW000000000', '2099-05-08', '東京', 10, 'E2E条件賞', '芝', 1600, '左');
-- 前走（結果あり）。5 は取消（着順なし）。
INSERT INTO race (id, date, course, race_number, name, surface, distance, direction, field_size, winner_name, runner_up_name)
VALUES ('01JE2ERACECONDPREV00000000', '2099-04-12', '東京', 9, 'E2E条件前走賞', '芝', 1600, '左', 10, 'E2Eカチウマ', 'E2Eニバンテ');
INSERT INTO race (id, date, course, race_number, name, surface, distance, direction, field_size, winner_name, runner_up_name)
VALUES ('01JE2ERACECONDOLD000000000', '2099-03-15', '東京', 9, 'E2E条件前々走賞', '芝', 1600, '左', 12, 'E2Eカチウマ', 'E2Eニバンテ');
-- 結果がまだ入っていないレース（着順も頭数も勝ち馬も無い）。走ったか分からないので、前走として比べない。
INSERT INTO race (id, date, course, race_number, name, surface, distance, direction)
VALUES ('01JE2ERACECONDNORES0000000', '2099-04-19', '東京', 9, 'E2E条件結果前賞', '芝', 1600, '左');
INSERT INTO race_entry (id, race_id, horse_id, horse_number, jockey, announced_jockey, weight_carried, blinker, finish_position) VALUES
	('01JE2EENTRYCONDN1000000000', '01JE2ERACECONDNOW000000000', '01JE2EHORSECOND10000000000', 1, 'ルメール', NULL, 57, 1, NULL),
	('01JE2EENTRYCONDN2000000000', '01JE2ERACECONDNOW000000000', '01JE2EHORSECOND20000000000', 2, '川田将雅', NULL, 56, 0, NULL),
	('01JE2EENTRYCONDN3000000000', '01JE2ERACECONDNOW000000000', '01JE2EHORSECOND30000000000', 3, '横山武史', NULL, 55, NULL, NULL),
	('01JE2EENTRYCONDN4000000000', '01JE2ERACECONDNOW000000000', '01JE2EHORSECOND40000000000', 4, NULL, NULL, NULL, NULL, NULL),
	('01JE2EENTRYCONDN5000000000', '01JE2ERACECONDNOW000000000', '01JE2EHORSECOND50000000000', 5, '坂井瑠星', '戸崎圭太', 58, 1, NULL),
	('01JE2EENTRYCONDN6000000000', '01JE2ERACECONDNOW000000000', '01JE2EHORSECOND60000000000', 6, '岩田望来', NULL, 56, 0, NULL),
	('01JE2EENTRYCONDP1000000000', '01JE2ERACECONDPREV00000000', '01JE2EHORSECOND10000000000', 1, '武豊', NULL, 56, 0, 3),
	('01JE2EENTRYCONDP2000000000', '01JE2ERACECONDPREV00000000', '01JE2EHORSECOND20000000000', 2, '川田将雅', NULL, 56, 1, 4),
	('01JE2EENTRYCONDP4000000000', '01JE2ERACECONDPREV00000000', '01JE2EHORSECOND40000000000', 4, '横山和生', NULL, 57, NULL, 2),
	('01JE2EENTRYCONDP5000000000', '01JE2ERACECONDPREV00000000', '01JE2EHORSECOND50000000000', 5, '松山弘平', NULL, 57, NULL, NULL),
	('01JE2EENTRYCONDO2000000000', '01JE2ERACECONDOLD000000000', '01JE2EHORSECOND20000000000', 2, '川田将雅', NULL, 56, 0, 1),
	('01JE2EENTRYCONDO5000000000', '01JE2ERACECONDOLD000000000', '01JE2EHORSECOND50000000000', 5, '戸崎圭太', NULL, 57.5, 1, 2),
	('01JE2EENTRYCONDC6000000000', '01JE2ERACECONDNORES0000000', '01JE2EHORSECOND60000000000', 6, '岩田望来', NULL, 56, NULL, NULL);

-- 馬の特徴メモ（Issue #255。画面の言葉は「メモ」）。自分だけのもの。予想・ふりかえりの馬名の下の行（メモのアイコン・このレースに合う札）と馬の画面で出す。
-- - E2Eプレビューホース（基本情報あり）: 改行入りの短い本文と札。予想賞は京都・芝・右・2200m なので、京都巧者・右回り巧者・中距離巧者が「合う札」で出て、
--   東京巧者は合わないので出ない（前走の結論の札「前回」も同じ行に並ぶ）。馬の画面は「書いた状態」。
-- - アナウマスペシャル（基本情報なし・全角9文字）: Popover がスクロールする長さの改行入りの本文。印見本特別は東京・芝1800m（回りは未設定）なので、
--   東京巧者・マイル巧者が合い、左回り巧者は回りが未設定なので出ない。
-- - 多頭数賞（阪神・芝2400m・回り未設定）の4頭: イナズマは本文なし・札だけ（阪神巧者・長距離巧者が合う）、オーロラは合わない札だけ（東京巧者。アイコンだけ）、
--   クモマ・シグレは本文だけ。メモのある行が並ぶ一覧。
-- - 別のユーザーのメモ（E2Eプレビューホース・アナウマスペシャル）は、どの画面にも出てはいけない。
-- 書く・消す・下書き・失敗のテストは、メモを置いていない別の馬（牝馬・外枠・推しでない馬・両方メモのある馬）を使う。
INSERT INTO horse_trait (user_id, horse_id, body, tags) VALUES
	('01JE2EUSER0000000000000000', '01JE2EHORSEB00000000000000', '東京の長い直線向き。
右回りでは外に張るので割引。', '["東京巧者","京都巧者","右回り巧者","中距離巧者"]'),
	('01JE2EUSER0000000000000000', '01JE2EMARKHORSE50000000000', '距離延長で変わるタイプ。
1800mは忙しく、2000m以上で追走が楽になる。
道中は中団の外を回して、4角で外に出せると脚を使う。
内で包まれると反応が鈍いので、枠は外のほうがよい。
夏は体が減りやすく、使い込むと反動が出る。
パドックで入れ込んでいる日は割り引く。
左回りは直線の坂で止まることがある。
稍重までは問題なく走れるが、道悪の巧拙は未知数。
騎手が替わると折り合いに苦労するので、乗り替わりは嫌う。
ひと叩きして上昇するので、休み明けは軽く見る。
調教の動きは地味でも、実戦では動く。
ゲートは五分に出るが、二の脚は遅い。
先行すると最後に甘くなるので、控えたほうがよい。
少頭数の緩い流れでは、届かないことがある。
ハイペースで前が止まる展開が理想。
斤量が重くなると切れが鈍る。
馬場の内が荒れてきた開催後半は向く。
評価は次走の条件を見てから決める。', '["東京巧者","左回り巧者","マイル巧者"]'),
	('01JE2EUSER0000000000000000', '01JE2EFLOW18H0000000000002', '', '["阪神巧者","長距離巧者"]'),
	('01JE2EUSER0000000000000000', '01JE2EFLOW18H0000000000005', '', '["東京巧者"]'),
	('01JE2EUSER0000000000000000', '01JE2EFLOW18H0000000000008', '右回りは割引。叩き2戦目が狙い。', '[]'),
	('01JE2EUSER0000000000000000', '01JE2EFLOW18H0000000000012', '雨が降ると走る。', '[]'),
	('01JE2EOTHERUSER00000000000', '01JE2EHORSEB00000000000000', '他人の特徴メモ。見えてはいけない。', '["東京巧者"]'),
	('01JE2EOTHERUSER00000000000', '01JE2EMARKHORSE50000000000', '他人のアナウマの特徴メモ。見えてはいけない。', '[]');

-- 出走馬の編集で「状態」を選んで保存するテスト専用のレース（他のテストと共有しない。保存すると中身が変わる）。
INSERT OR REPLACE INTO horse (id, name)
VALUES ('01JE2EHORSESTATUSEDIT0000', 'E2E状態編集ホース');

INSERT OR REPLACE INTO race (id, date, course, race_number, name, surface, distance)
VALUES ('01JE2ERACESTATUSEDIT000000', '2026-06-20', '東京', 3, 'E2E状態編集特別', '芝', 1600);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey)
VALUES (
	'01JE2EENTRYSTATUSEDIT00000',
	'01JE2ERACESTATUSEDIT000000',
	'01JE2EHORSESTATUSEDIT0000',
	1, 1, 'E2E騎手'
);

-- JS 無しで出走馬の編集を保存しても状態が消えないことを見るレース（状態の入った出走が1頭。保存で中身が変わるので共有しない）。
INSERT OR REPLACE INTO horse (id, name)
VALUES ('01JE2EHORSESTATUSNOJS0000', 'E2E状態無JSホース');

INSERT OR REPLACE INTO race (id, date, course, race_number, name, surface, distance)
VALUES ('01JE2ERACESTATUSNOJS000000', '2026-06-20', '東京', 4, 'E2E状態無JS特別', '芝', 1600);

INSERT OR REPLACE INTO race_entry (id, race_id, horse_id, bracket, horse_number, jockey, finish_status)
VALUES (
	'01JE2EENTRYSTATUSNOJS00000',
	'01JE2ERACESTATUSNOJS000000',
	'01JE2EHORSESTATUSNOJS0000',
	1, 1, 'E2E騎手', '除外'
);

-- Muse の共有ページ（Issue #340 T5）。架空の Muse の専用アカウント2つと、公開名を「Muse」にした人。
-- google_sub・email は Muse の予約値（auth/muse.ts）。どれも E2E ユーザーの共有一覧・件数に入らない別ユーザー。
INSERT INTO user (id, google_sub, email, display_name, public_name, role, account_type) VALUES
  ('01JE2EMUSEUSER000000000000', 'muse:01JE2EMUSEUSER000000000000', 'muse-01JE2EMUSEUSER000000000000@users.invalid', '匿名のmuse', 'ながいなまえのミューズ予想家が三十文字ちょうどで折り返しを試', 'user', 'muse'),
  ('01JE2EMUSEANON000000000000', 'muse:01JE2EMUSEANON000000000000', 'muse-01JE2EMUSEANON000000000000@users.invalid', '匿名のmuse', NULL, 'user', 'muse'),
  ('01JE2EHUMANMUSE00000000000', 'e2e-human-muse-google-sub', 'human-muse@example.invalid', 'E2E Muse を名乗る人', 'Muse', 'user', 'human');
INSERT INTO race_share (id,author_id,race_id,content) VALUES
  ('01JE2ESHAREDMUSE0000000000','01JE2EMUSEUSER000000000000','01JE2ERACEMARKS00000000000','{"race":{"name":"E2E印見本賞","meeting":"東京11R","spec":"2026-06-07 · 芝1600m / 左","grade":"G1"},"body":"Muse の見立て。内枠の先行馬を重く見る。","rows":[{"horseName":"E2Eホンメイ","horseNumber":1,"bracket":1,"body":"Muse の本命。","mark":"◎","tags":[]},{"horseName":"E2Eタイコウ","horseNumber":2,"bracket":2,"body":"","mark":"○","tags":[]},{"horseName":"E2Eタンアナ","horseNumber":3,"bracket":3,"body":"","mark":"▲","tags":[]}]}'),
  ('01JE2ESHAREDMUSEANON000000','01JE2EMUSEANON000000000000','01JE2ERACEMARKS00000000000','{"race":{"name":"E2E印見本賞","meeting":"東京11R","spec":"2026-06-07 · 芝1600m / 左","grade":"G1"},"body":"名前を決めていない Muse の見立て。","rows":[{"horseName":"E2Eホンメイ","horseNumber":1,"bracket":1,"body":"","mark":"◎","tags":[]},{"horseName":"E2Eタイコウ","horseNumber":2,"bracket":2,"body":"","mark":"○","tags":[]},{"horseName":"E2Eタンアナ","horseNumber":3,"bracket":3,"body":"","mark":"▲","tags":[]}]}'),
  ('01JE2ESHAREDHUMANMUSE00000','01JE2EHUMANMUSE00000000000','01JE2ERACEMARKS00000000000','{"race":{"name":"E2E印見本賞","meeting":"東京11R","spec":"2026-06-07 · 芝1600m / 左","grade":"G1"},"body":"公開名を Muse にした人の見立て。","rows":[{"horseName":"E2Eホンメイ","horseNumber":1,"bracket":1,"body":"","mark":"◎","tags":[]},{"horseName":"E2Eタイコウ","horseNumber":2,"bracket":2,"body":"","mark":"○","tags":[]},{"horseName":"E2Eタンアナ","horseNumber":3,"bracket":3,"body":"","mark":"▲","tags":[]}]}');

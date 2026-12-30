# CLAUDE.md

このファイルは、このリポジトリで作業する Claude Code (claude.ai/code) への指針を提供する。

## プロジェクト概要

イラストが発表したくてウズウズしてる人の「自己満専用美術館」です。

- 種類: Express（Node.js）の Web アプリ／API
- 公開先（3D 美術館）: Cloudflare Workers — https://michans-museum.ryotaly.workers.dev/
- 公開先（前の美術館）: GitHub Pages（見るだけの公開版。`npm run pages` で `gh-pages` ブランチに push）— https://ryotaly-hub.github.io/my-illust-museum/

## コマンド

- **起動**: `npm start` → http://localhost:3001/
- **GitHub Pages に公開**: `npm run pages`（= `node scripts/publish-pages.js`）。`--build-only [出力先]` で組み立てだけ
- **テスト**: `npm test`（= `bash test.sh`）。サーバーを自動で起動し、curl でエンドポイントを叩いて期待値と比較する。`curl` と `jq` が必要。
  - **注意**: `test.sh` は最初にポート 3001 のプロセスを `kill -9` する。
  - 新しいエンドポイントを追加したら、`test.sh` に `assert_eq` を追加する。
  - `npm test` は 3D 美術館（`museum/`）の計算と書き出し結果のテスト（`npm run test:museum`）も続けて実行する。
- **3D 美術館をブラウザで確認するテスト**: `npm run test:museum:browser`（手元の Chrome を画面なしで動かす。CI では動かさない）

## ディレクトリ構造

```
index.js              Express 本体（public/ と assets/ も配信）
config.js             データと画像の置き場所・初期パスワード（環境変数 MUSEUM_DATA_DIR / MUSEUM_UPLOAD_DIR で切り替え可）
routes/index.js       API（下記）
data/works.json       作品データ（git 管理外。無ければ 0 件）。配列の順 = 表示順（先頭が最新）
data/works.sample.json テスト用のサンプル作品（test.sh が一時フォルダにコピーして使う）
data/admin.json       変更後のパスワードのハッシュ（git 管理外。無ければ初期パスワード 0000）
scripts/publish-pages.js GitHub Pages 用に組み立てて gh-pages ブランチに push（作品データ・画像を同梱、admin.js は除く）
public/site-config.js 公開版かどうか（MUSEUM_STATIC）。公開版では true に置き換わり、作品一覧を data/works.json から読み、登録画面を出さない
public/               画面（index.html / style.css / app.js）。ビルドなし
public/wallpaper.webp 廊下の壁紙（参考画像から模様の 1 周期 486×529 を切り出した継ぎ目なしタイル）
public/opening.js     オープニング（最新 5 枚が奥から手前へ → タイトル → 入館ボタン）。タブごとに 1 回（sessionStorage）。表示済みの判定は index.html の <head> で行い、ちらつきを防ぐ
public/admin.js       作品の登録画面（歯車 → パスワード → 登録・編集・並べ替え・削除）
public/icons/gear.webp 歯車アイコン（generate-illustration で生成）
public/frames/        額の画像（portrait-1〜5 / landscape-1〜5 の .webp）と frames.json（画像サイズと窓までの太さ = slice [上,右,下,左]）
museum/               3D 美術館（作り替え中の試作。下の「3D 美術館」の節）
worker/               3D 美術館のサーバー（Cloudflare Workers。下の節）
scripts/vendor-three.js Three.js の使うファイルだけを museum/public/vendor/ に写す（three を上げたら実行）
test.sh               curl ベースの API テスト
docs/                 仕様・メモ・参考資料（中身は git 管理外）
assets/               画像などの素材（中身は git 管理外）
.env.example          秘密情報の項目の見本
```

## このプロジェクトで使うスキル

- `scaffold-express-server` — Scaffold a minimal Express.js web server with a routes/ folder structure and a curl-based automated test script (test.sh).
- `graphify` — Use for any question about a codebase, its architecture, file relationships, or project content — especially when graphify-out/ exists, wher…
- `generate-illustration` — Generate new images from a text prompt, or edit/transform existing images with a text instruction, using Nano Banana 2 (Gemini 3.1 Flash Ima…
  - 画像・アイコン・イラストはこのスキルで作る。手描き・SVG での代替はしない。

## API（routes/index.js）

- `GET /api/works` — 作品一覧（ファイルの順）
- `POST /api/login` — `{password}` → `{token}`（トークンはメモリ上。サーバー再起動でログアウト）
- 以下は `Authorization: Bearer <token>` が必要
  - `POST /api/works` — `{title, description, date, image(data URL), width, height}`。画像を `assets/works/<id>.<拡張子>` に保存し、作成日時に合う位置に入れる。額（`frame`）は向きに合わせてランダムに決めて保存
  - `PATCH /api/works/:id` — `{title, description, date}`（＋差し替えるときだけ `image, width, height`）。並び順は変えない。画像の向きが変わったら額を選び直し、古い画像ファイルを消す
  - `PUT /api/works/order` — `{ids}`（全作品の id を新しい並び順で）
  - `DELETE /api/works/:id` — 登録画面から上げた画像ファイルも消す
  - `POST /api/password` — `{current, next}`
  - `GET /api/export` — 登録情報の書出し。`{format: "my-illust-museum-backup", version: 1, exportedAt, works: [...作品 + imageData(data URL か null)]}` を 1 作品ずつストリームで返す
  - `POST /api/import?mode=replace|merge` — 書き出したファイルをそのまま本文で受け取る（このルートだけ上限 500MB。index.js の共通の JSON 上限 25MB は適用しない）。画像を先にすべて保存してから作品データを置き換え／追加し、置き換えのときは前の画像を消す
- `test.sh` はサーバーを一時フォルダのデータ（`MUSEUM_DATA_DIR` / `MUSEUM_UPLOAD_DIR`）で起動するので、本物の `data/` は書き換えない。

## 画面の仕組み（public/app.js）

- 3D の廊下は CSS 3D transform だけで描いている（ライブラリなし）。`#world` に壁・床・天井を並べ、`#world` 全体を逆向きに動かしてカメラ移動を表現する。
- 作品は壁の板の**子要素**として飾る。別々の 3D 要素にすると、ほぼ同じ平面に重なるため Chrome が前後を取り違えて壁が絵を隠す。
- 壁・床の板は短く分割している。長い板がカメラの背後まではみ出すと描画が崩れるため。
- `.obj` は `transform-origin: 0 0` が必須（中心合わせを transform の `translate(-50%, -50%)` で行っているため。デフォルトの 50% 50% だと回転した面がずれる）。
- 額の窓は白銀比（1 : √2）に固定（`applyFrame`）。絵は `object-fit: contain` で収め、余白はマット。
- 額は作品に保存された `frame`（登録時にランダムに決定）を使う。無い作品（手で書いたデータ）は向きに合う 5 種類から `id` のハッシュで選ぶ。額画像を 9 分割して canvas で絵のサイズに合成し、`.frame` の背景にしている（CSS の border-image は 3D 空間で継ぎ目に線が出るので使わない）。
- 額画像は、参考画像から切り抜いた額を `generate-illustration` スキルで「絵を外した正面向きの額（窓と背景は #00FF00）」として描き直し、緑を透過して作った。額を追加・差し替えるときも同じ手順で作り、`frames.json` の slice（透過した窓までの距離）を測り直すこと。
- 表示は 3 つ：`walk`（廊下）→ `focus`（正面）→ `zoom`（拡大）。拡大のカメラ距離は `zoomCamera` で、マットと `object-fit: contain` を考慮した絵そのものの大きさが画面（余白 12px・下のタイトル帯 56px を除く）に収まるように決める。
- 画面の参照はすべて相対パス（GitHub Pages ではサイトが /my-illust-museum/ の下に置かれるため）。`admin.js` の API だけは手元専用なので絶対パスのまま。
- 見た目を変えたら、ブラウザで正面表示・廊下・その途中のアニメーションを実際に確認すること。

## 3D 美術館（museum/。作り替え中の試作）

`http://localhost:3001/museum/` で開く。今の美術館（`public/`）とは別に動き、GitHub Pages には含まれない。

- **建物は Blender のスクリプトで作る**（`museum/blender/`）。`.blend` は保存しない。寸法と絵の位置は `dims.py`、形は `building.py`（館内）と `exterior.py`（外観と前庭）、質感は `materials.py`、額は `frame.py`、贈る花は `rose.py`（額といっしょに `--only frame` で書き出す）、アトリエの備品は `studio.py`、光と書き出しは `bake.py`。
  1. 初回だけ `bash museum/blender/fetch-textures.sh`（素材の出どころは `museum/blender/SOURCES.md`）
  2. `/Applications/Blender.app/Contents/MacOS/Blender -b --factory-startup --python-exit-code 1 -P museum/blender/build.py -- --out museum/public/models --quality final`
  - `--quality draft` は確認用で 2〜4 分、`final` は 10 分前後。`--only building|frame|exterior|cat` でその部分だけ、`--bake 名前,名前` でその物だけ焼き直す（部屋の名前なら、その部屋の映り込み。名前を書かなかった物のファイルには触らない）。`--reference docs/reference` で見本画像も描く。
  - `final` は 1 つずつ動かす。同時に動かすと GPU のメモリが足りずに止まる。
  - 出力（`museum/public/models/`）は手で直さない。
- **間取り**: 玄関 → 第1〜第4展示室（中庭のまわりに、同じ部屋を 90 度ずつ回して並べる）→ 小展示室 → 玄関。玄関の左がみっちゃんの間。寸法・扉・絵の位置・当たり判定はすべて `dims.py` にあり、`layout.json` でブラウザへ渡る。寸法だけ直して確かめるなら `--only layout`。
- **絵の数で部屋が開く**（`rooms.js` の `planRooms`）。第1〜第4 は 6 点ずつ、小展示室 4 点、29 点目からは増築 1 室につき 8 点。増築は 1 室だけ焼いてあり（名前が `annex_` で始まる物）、`loader.js` が必要な数だけ並べる。閉じた部屋の柵・床の順路の印・玄関のパネルは `furnish.js`。
- **重さの抑え方**（`artworks.js` の `focus`）: いる部屋だけ大きい画像、扉 3 つ以内の部屋は小さい画像、それより遠い部屋は描かない。
- **木と生け垣**（`*_trees.glb`）は光を頂点の色に焼き付け、質感を持たない。`layout.json` の `surfaces` に `vertex` の印が付く。
- **壁の色**は `dims.py` の `WALLS`（部屋ごと。`accent` で 1 面だけ別の色）と `OUTSIDE`（外観）。塗り壁の質感 `paint` は白で、色は頂点の色として掛けている。色を変えたら書き出し直す（照り返しの色も変わるため）。
- **光は焼き付けてある**。ブラウザには光源がない。壁や天窓を動かしたら書き出し直す。絵と額はブラウザ側（`artworks.js`）で飾るので、絵の追加では書き出し直さなくてよい。
- 額の寸法 `RAIL`・`CORNER`・`EDGE` は `dims.py` と `museum/public/js/fit.js` の両方にある（ずれるとテストが失敗する）。
- `loader.js` の `patch` と `main.js` の `tonemapping` は Three.js の内部のシェーダーを一部書き換えている。three を上げたら見た目を確認する。
- **絵を見る仕組み**: 絵か床を押すと、`route.js` の道順（壁の長方形から計算）でそこまで歩く。立つ位置・どの絵の前にいるか・押した先の判定は `viewing.js`、解説と拡大の画面は `caption.js`。解説の大きさ（`style.css` の `.caption`）を変えたら、`viewing.js` の `freeView` も直す。
- **オープニング**: 外観を先に読み込んで見せ、その間に館内を読み込む。「入館する」で前庭を歩き、扉を通って玄関に着く。動きは `opening.js`（時間だけから決まる計算）、場面の切り替えは `main.js` の `createOpening`。外観と館内は座標が共通で、扉が開くと本物の館内が見える。着いたら外観は捨てる。出すのは同じタブで 1 回だけ（sessionStorage の `museum-entered`）。`?view=` を付けたときと、外観を読めないときは玄関から始まる。
- **みっちゃんの間の黒猫**: 形と骨は `blender/cat.py`（`--only cat` で数秒）、毛並み・動き・表示の切り替えは `cat.js`、位置は `dims.py` の `CAT` と `CAT_BOX`（変えたら `--only layout`）。来館者を見る・よそ見・しっぽ・耳・まばたき（`createBlink`）を動かし、動きを減らす設定では止める。読めなくても入館できる。オープニングでは、同じ猫が扉の右で迎える（位置は `DOOR_CAT`、外観といっしょに捨てる）。
- **みっちゃんの間のアトリエの備品**（`blender/studio.py`。南の壁ぎわのイーゼル・裏返したキャンバス・作業台・鉄の棚など）: 動かないので、色・つや・影を丸ごと 2 枚の画像（`paint_studio.webp`・`paint_studio_small.webp`）に焼き、ブラウザは貼るだけ（`layout.json` の `surfaces` の `painted`）。どこからも見えない面は書き出さない。置き場所や数を変えたら `--only building --bake studio,studio_small,michan_floor,michan_walls,michan` で、2 枚とも焼き直す（片方だけだと柄がずれる）。三角形は上限ぎりぎりなので、足すときは何かを減らす（`budget.test.mjs`）。イーゼルの絵は仮のもの（`blender/art/`）。歩けない範囲は `dims.py` の `STUDIO`。
- **館内図**（`map.js`）: 部屋の並びは `layout.json` と `planRooms` から作るので、間取りや部屋の数が変わっても直さなくてよい。
- **左下のスティック**（パソコンでも出る）: 横はその場で旋回、上下は前後、斜めは曲がりながら進む（`walker.js` の `steer`）。キーボードの A・D・左右の矢印キーは横歩き。
- 絵のデータは `{ id, title, date, concept, thoughts, image, width, height }`（`width`・`height` は画像の画素数。読み込む前に額の大きさを決めるため）。みっちゃんの紹介の見本は `sample/artist.json`。`date` は `YYYY`・`YYYY-MM`・`YYYY-MM-DD`・空のどれか。サーバー（`worker/`）があれば `api/museum` から、なければ（404）見本の `museum/public/sample/` から読む（`api.js` の `exhibits`）。`thumb` は離れた部屋で使う小さい画像。
- 確認用の URL: `?view=entrance|room1〜room4|court|small|michan|annex|art` でその地点に立つ。`?works=数` で飾る絵の数を変える（仮の絵のくり返し。何も付けないと 28 点）。`?roses=数` で見本の絵に花を置いておく。`?perf` で重さの目安を出す。
- **肖像の目とログインの入口**（`eyes.js`）: 瞳はカーソルや指を追う。肖像の正面で、顔の中心（両目の間）のまわりを 10 周すると目を回し、ログインの画面（`#login`）が出る。隠し扉であって鍵ではない（鍵はサーバーが確かめるパスワード）。ログインが続いていれば、聞かずに管理画面へ移る。肖像の画像は瞳を消したものを使い、`artist.json` の `eyes`（目の中心と半径）と `pupil`（瞳の画像と半径）で重ねる。どれも絵の横幅を 1 とした、左上からの値。`eyes` がなければ、ふつうの絵として飾る。
- **本物の肖像**は `museum/public/portrait/`（`artist.json`・`portrait.webp`・`pupil.webp`・ブラウザのタブのアイコン `icon.png`・スマホのホーム画面のアイコン `touch-icon.png`。git 管理外。元の絵は `assets/みっちゃん肖像画.webp`）。公開のときはここから Cloudflare へ送られるので、このフォルダのない PC から公開すると仮の肖像に戻る。なければ `sample/` の仮の肖像を飾る（`api.js` の `exhibits`）。アイコンは元の絵を切り出した物（タブは顔、ホーム画面は全身で、透明なし）で、なければ何も出ない。ブラウザのテストは仮の肖像で動かす。
- **絵が描かれていく演出**: 初めて絵の前で立ち止まると、明かりが落ち、白い紙に線、色の順で 4 秒ほどかけて描かれる（ページを開き直すまで 1 点につき 1 回。動きを減らす設定では出さない）。描く順番は、できあがった絵から `drawing.js` が推し量る（細くて暗い所が線、残りの色の付いた所が塗り）。見せ方は `sketch.js`、始める条件は `main.js` の `drawArtwork`。描いている間は `<html>` に `drawing` が付き、絵を押すとすぐ描き上がる。
- **花を贈る**: 1 人 1 輪で、別の絵へ移せる。ボタンは `caption.js`、床に並べるのは `roses.js`（30 輪まで。それより多い分は本数だけ）。「1 人」は端末ごとで、館内を開いたときにサーバーが渡す Cookie（`visitor`）で見分ける。記録は D1 の `roses`。見本の絵に贈った花は、その画面の中だけで記録しない。
- **音声ガイド**（`guide.js`）: 解説の右上の「聞く」で、題名・コンセプト・思いを大げさな決まり文句ではさんで読み上げる。決まり文句は `OPENINGS` と `CLOSINGS`（絵の順番で選ぶ）。声はブラウザの読み上げ機能のうち、端末の中にある日本語の声だけを使う（文を外部へ送らないため）。なければボタンを出さない。字幕は `#guide-line`。別の絵へ移る・画面を隠すと止まる。
- `museum/public/sample/` の絵は仮のもの。リポジトリは公開なので、本物の絵や個人情報は入れない。

## 3D 美術館のサーバーと管理画面（worker/）

Cloudflare Workers 版。作品情報は D1、画像は Workers KV。今の Express 版は段階5まで残す。

- **起動**: `npm run museum` → http://localhost:3008/ （管理画面は `/admin`）。データは `worker/.wrangler/`、秘密の値は `worker/.dev.vars` に入る（どちらも git 管理外）。3001 の `/museum/` はサーバーなしの見本。
- **公開（更新）**: `npm run museum:publish`。公開先は https://michans-museum.ryotaly.workers.dev/ （README にも載せている）。D1 と KV の番号・署名用の秘密の値は `.env` にだけ置き、公開リポジトリに書かない。
- **パスワードの設定・忘れたとき**: `npm run museum:password`（手元）、`npm run museum:password -- --remote`（公開している方）
- 絵が 1 点も登録されていない間は、見本の絵を飾る。
- **テスト**: `npm run test:worker`（API。空のデータで動かす）、`npm run test:admin`（管理画面を手元の Chrome で操作する）。Chrome を使うテスト（`test:admin` と `test:museum:browser`）は同時に動かさない（応答が止まって失敗する）
- **無料枠の計算時間は 1 回 10 ミリ秒**。サーバーでは画像を開かない。補正・縮小・控えと Excel の組み立てはブラウザ側（`paper.js`・`picture.js`・`retouch.js`・`backup.js`・`xlsx.js`）。
- 作品の登録も編集も `PUT /api/works/:id`。id はブラウザが作るので、送り直しても二重に増えない。画像は先に `POST /api/images` で送り、登録に使われないまま 1 日たった物は、管理画面を開いたときに少しずつ消す（`uploads` の表）。
- 画像の名前は `full-`・`thumb-`・`original-` で始まる。`original-`（補正する前の写真）はログインした人だけが見られる。保存前に必ず描き直すので、撮った場所などの情報は残らない。
- **作業中の作品**: 画像のない作品は `image` が空のまま登録できる。管理画面には看板（`working.webp`）で並び、`/api/museum` には出さない。掲載順の番号には数える。
- **Excel の表**（`sheet.js` が作品との行き来、`xlsx.js` が .xlsx の読み書き。ライブラリなし）: 行は作成日の古い順で固定、「掲載順」の欄は今の順番。読み込みは、今と違う掲載順の行だけを動かし（`arrange`）、番号が空の行を新規にする。表にない作品は消さない。絵はサムネイル（JPEG）を見せるだけで、読み込まない。絵を戻せる控えは `backup.js` の .json だけ。
- **紙の補正**（`paper.js`）: 四隅は「明るさ」と「色の薄さ」の 2 通りで探し、端らしいほうを使う。白くする処理は、色の付いた所を白へ寄せない（サインペンの淡い色を消さないため）。濃い影は塗った所と区別できないので残る。強さは `LEVELS`。本物の写真が届いたら調整する。
- 決まりごと（題名の長さ、作成日の形、入れる位置）は `museum/public/js/works.js` にあり、画面とサーバーの両方で使う。
- `museum/public/list.html` は、3D が動かない機種向けの絵と解説の一覧。

## 資料の保存場所

- `docs/` — 仕様・メモ・参考資料（中身は .gitignore 済み。リポジトリには上がらない）
- `assets/` — 画像などの素材（中身は .gitignore 済み。リポジトリには上がらない）

## 秘密情報

- 値は `.env`（`.gitignore` 済み）に置く。コードへのハードコードやコミットはしない。

| 名前 | 用途 | GitHub Actions |
|---|---|---|
| `API_KEY` | GeminiのAPI呼び出し | Secrets に登録して使う |

## 注意事項

- 新しい依存関係の追加や、依頼範囲外のリファクタリングは避ける。
- テストが実行できなかった場合は、その理由を明記する。

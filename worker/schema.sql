-- Michan's Museum のデータベース（D1）。何度流してもよい
CREATE TABLE IF NOT EXISTS works (
  id TEXT PRIMARY KEY,
  position INTEGER NOT NULL,            -- 並び順。小さいほど前（飛び番号があってもよい）
  title TEXT NOT NULL,
  date TEXT NOT NULL DEFAULT '',        -- YYYY / YYYY-MM / YYYY-MM-DD / 空（不明）
  concept TEXT NOT NULL DEFAULT '',
  thoughts TEXT NOT NULL DEFAULT '',
  image TEXT NOT NULL,                  -- 画像の本体は KV。ここには KV の名前だけ。空なら「作業中」
  thumb TEXT NOT NULL,
  original TEXT NOT NULL DEFAULT '',    -- 補正する前の写真。ログインした人だけが見られる
  edit TEXT NOT NULL DEFAULT '',        -- 補正の値（紙の四隅と強さ）の JSON
  width INTEGER NOT NULL,
  height INTEGER NOT NULL
);
-- password: { salt, hash, iterations }、artist: { title, about }
CREATE TABLE IF NOT EXISTS settings (key TEXT PRIMARY KEY, value TEXT NOT NULL);
-- KV に置いたが、まだどの作品にも使われていない画像
CREATE TABLE IF NOT EXISTS uploads (key TEXT PRIMARY KEY, at INTEGER NOT NULL);
-- パスワードの間違い
CREATE TABLE IF NOT EXISTS attempts (who TEXT PRIMARY KEY, count INTEGER NOT NULL, at INTEGER NOT NULL);
-- 絵に贈られた花。1 人 1 輪（visitor は、端末の Cookie に入れた番号）
CREATE TABLE IF NOT EXISTS roses (visitor TEXT PRIMARY KEY, work TEXT NOT NULL);
CREATE INDEX IF NOT EXISTS roses_work ON roses (work);

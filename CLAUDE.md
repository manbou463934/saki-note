# 紗希ちゃんノート — 作業メモ

日向坂46 五期生・片山紗希さんの情報を出典つきで整理する個人用サイト（GitHub Pages、ビルド不要）。
画面は `index.html` + `assets/app.js` + `assets/style.css`、データは `data/*.json`。

## 「新しいブログを要約して」と頼まれたら

次の2つを**必ずセットで**行う。

1. **要約を追加する**
   - `data/saki-blog.json` にあって `data/saki-summaries.json` に無いブログが対象
   - 本文は公式サイトから読む（`scripts/summarize_blog.py` の `fetch_text()` が使える）
   - 40〜90字程度。冒頭の決まったあいさつ、お知らせの日時・URL の羅列は書かない
   - 本文に書かれていないことは足さない。数（曲数・公演数など）は本文で数え直す
   - `updated` を今日の日付にする
2. **年表（出来事の記事）にも反映する**
   - ライブ・出演・ミーグリ・発表・初めての出来事など、年表に残す価値があるものを `data/articles.json` に `category: "event"` で追加する
   - 同じ出来事の記事がすでにあれば、新しく作らずに本文・出典・期間を更新する（例：ライブの1日目の記事があれば、期間全体の記事に広げる）
   - 出典には必ずそのブログ（タイトル・日付・URL）を入れ、本文の各行の最後に `[1]` などの出典番号を付ける
   - 日付が本文からはっきりしないときは、ブログの日付にして `approx: true`（「頃」）を付ける

終わったらユーザーに、追加した要約と年表の記事を短く報告する。

## 記事データの形（data/articles.json）

```json
{
  "id": "ev71990", "category": "event", "kind": "ライブ",
  "title": "…", "date": "2026-11-28", "dateEnd": "…(任意)", "approx": true,
  "tags": ["…"], "lead": "…(任意)", "body": "1行に1つ。文末に[1]",
  "sources": [{ "title": "公式ブログ「…」", "date": "2026-11-28", "url": "…" }],
  "embeds": [{ "type": "x|youtube|tiktok", "id": "投稿・動画の番号", "url": "…", "author": "…", "text": "投稿の文章（消えたとき用）", "date": "…", "vertical": true }],
  "created": "ISO日時", "updated": "ISO日時"
}
```

- `category`: `snap`（スナップ）/ `event`（出来事）/ `word`（言葉）/ `thing`（物）/ `column`（コラム）
- `kind`（出来事のみ）: ライブ / ミーグリ / 出演 / おでかけ / 思い出 / その他
- 出来事の id は `ev` + ブログ番号（同じブログから2件なら末尾に a, b）

## その他

- ブログ一覧は GitHub Actions（`.github/workflows/fetch-saki-blog.yml`）が3時間ごとに自動取得している。作業前に `git pull` して最新にする
- トークメモはユーザーの端末の中だけにあり、リポジトリには無い
- `index.html` の `?v=` は、画面のファイル（app.js / style.css）を変えたときに更新する（スマホに古い画面が残らないように）

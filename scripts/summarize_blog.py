#!/usr/bin/env python3
"""要約がまだないブログを公式サイトから読み、Claude に短い要約を書かせて data/saki-summaries.json に追加する。

GitHub Actions でブログ取得のあとに実行する想定。
環境変数 ANTHROPIC_API_KEY が無いときは何もせずに終わる（エラーにはしない）。

環境変数:
  ANTHROPIC_API_KEY  Claude API のキー（GitHub の Secrets に登録）
  MAX_POSTS          1回に要約する最大件数（既定: 10）
"""
import html
import json
import os
import re
import sys
import time
import urllib.request

BLOG = "data/saki-blog.json"
SUMMARIES = "data/saki-summaries.json"
UA = "Mozilla/5.0 (compatible; saki-blog-aggregator/1.0; personal fan use)"
MODEL = "claude-opus-5-5"

SYSTEM = """あなたは日向坂46・片山紗希さんのファンが作る情報ノートの編集者です。
公式ブログ1本を読んで、一覧に表示する短い要約を日本語で書きます。

書き方:
- 40〜90字程度。体言止めや短い文を「。」でつなぐ。
- 冒頭の決まったあいさつ（「〜出身 〇歳 片山紗希です」など）や、お知らせの日時・URLの羅列は書かない。
- 出来事・好きなもの・考え方・メンバーとの話など、あとで探したくなる具体的な事実を優先する。
- メンバーや番組の名前はブログに書かれた表記に合わせる。
- ブログに書かれていないことは推測で足さない。
- 写真だけで本文がほとんど無いときは「（写真中心の短いブログ）」とだけ書く。
- 要約の文章だけを出力する（前置き・引用符・改行なし）。"""


def fetch_text(url):
    req = urllib.request.Request(url, headers={"User-Agent": UA, "Accept-Language": "ja"})
    with urllib.request.urlopen(req, timeout=30) as r:
        s = r.read().decode("utf-8", "replace")
    i = s.find("c-blog-article__text")
    if i < 0:
        return ""
    body = s[i:]
    # 本文の終わり（共有ボタンや次の記事の手前）で切る
    end = min([j for j in (body.find(m) for m in ("p-pager", "l-other-contents", "p-blog-entry", "c-blog-article__share")) if j > 0] or [20000])
    cut = body.rfind("<", 0, end)  # 目印を含むタグの手前で切る
    body = body[:cut if cut > 0 else end]
    t = re.sub(r"<br\s*/?>", "\n", body)
    t = re.sub(r"<[^>]+>", "", t)
    t = html.unescape(t)
    t = re.sub(r"[ \t　]+", " ", t)
    t = re.sub(r"\n\s*\n+", "\n", t)
    return t.replace('c-blog-article__text">', "").strip()


def main():
    if not os.environ.get("ANTHROPIC_API_KEY"):
        print("ANTHROPIC_API_KEY が未設定なので要約はスキップします。")
        return
    import anthropic

    with open(BLOG, encoding="utf-8") as f:
        posts = json.load(f)["posts"]
    try:
        with open(SUMMARIES, encoding="utf-8") as f:
            db = json.load(f)
    except (FileNotFoundError, ValueError):
        db = {"updated": None, "summaries": {}}
    sums = db.setdefault("summaries", {})

    todo = [p for p in sorted(posts, key=lambda p: p["date"], reverse=True) if p["id"] not in sums]
    todo = todo[: max(1, int(os.environ.get("MAX_POSTS", "10")))]
    if not todo:
        print("新しく要約するブログはありません。")
        return

    # 今ある要約を書き方の見本として渡す（新しいもの3件）
    by_id = {p["id"]: p for p in posts}
    samples = sorted((i for i in sums if i in by_id), key=lambda i: by_id[i]["date"], reverse=True)[:3]
    example = "\n".join("・「%s」→ %s" % (by_id[i]["title"], sums[i]) for i in samples)
    system = SYSTEM + ("\n\nこれまでの要約の例:\n" + example if example else "")

    client = anthropic.Anthropic()
    done = 0
    for p in todo:
        try:
            text = fetch_text(p["url"])
        except Exception as e:  # 公式サイトに届かないときは次回にまわす
            print("本文を取得できませんでした:", p["id"], e)
            continue
        time.sleep(2)  # 公式サイトに負荷をかけない
        if not text:
            print("本文が見つかりませんでした:", p["id"])
            continue
        try:
            res = client.beta.messages.create(
                model=MODEL,
                max_tokens=2000,
                system=system,
                output_config={"effort": "low"},
                betas=["server-side-fallback-2026-07-01"],
                fallbacks="default",
                messages=[{
                    "role": "user",
                    "content": "タイトル: %s\n日付: %s\n\n本文:\n%s" % (p["title"], p["date"][:10], text),
                }],
            )
        except anthropic.AuthenticationError:
            sys.exit("ANTHROPIC_API_KEY が正しくありません。")
        except anthropic.RateLimitError:
            print("API の利用上限に達したので、残りは次回にまわします。")
            break
        except anthropic.APIStatusError as e:
            print("要約に失敗しました:", p["id"], e.status_code, e.message)
            continue
        except anthropic.APIConnectionError as e:
            print("API に接続できませんでした:", e)
            break
        if res.stop_reason == "refusal":
            print("要約を断られたのでスキップ:", p["id"])
            continue
        summary = "".join(b.text for b in res.content if b.type == "text").strip().replace("\n", " ")
        if summary:
            sums[p["id"]] = summary
            done += 1
            print(p["date"][:10], p["title"], "→", summary)

    if done:
        db["updated"] = time.strftime("%Y-%m-%d")
        with open(SUMMARIES, "w", encoding="utf-8") as f:
            json.dump(db, f, ensure_ascii=False, indent=1)
            f.write("\n")
    print("要約を %d 件追加しました。" % done)


if __name__ == "__main__":
    main()

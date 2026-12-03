#!/usr/bin/env python3
"""日向坂46公式サイトのスケジュールから、片山紗希さんの出演情報だけを取り込み data/schedule.json に保存する。

公式スケジュールのメンバー絞り込み（list[]=メンバー番号）を月ごとに読む。保存するのは
日付・種類（テレビ・ラジオ・雑誌など）・時間・番組名・公式の詳細ページのURLだけ。

環境変数:
  MEMBER_CT  メンバー番号（既定: 39 = 片山紗希）
  MONTHS_BACK / MONTHS_AHEAD  何か月前から何か月先まで読むか（既定: 2 / 2）
  FROM       この月から読む（例: 202503。初回の取り込み用。指定すると MONTHS_BACK より優先）
  OUT        出力先（既定: data/schedule.json）
"""
import datetime
import html
import json
import os
import re
import time
import urllib.request

BASE = "https://www.hinatazaka46.com"
LIST_URL = BASE + "/s/official/media/list?ima=0000&list[]={ct}&dy={ym}"
UA = "Mozilla/5.0 (compatible; saki-blog-aggregator/1.0; personal fan use)"


def fetch(url):
    req = urllib.request.Request(url.replace("[", "%5B").replace("]", "%5D"), headers={"User-Agent": UA, "Accept-Language": "ja"})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode("utf-8", "replace")


def clean(s):
    return re.sub(r"\s+", " ", html.unescape(re.sub(r"<[^>]+>", "", s))).strip()


def parse_month(page, ym):
    """月のページから [{id, date, kind, time, title, url}] を作る"""
    y, m = int(ym[:4]), int(ym[4:])
    out = []
    for g in re.finditer(r'<div class="p-schedule__list-group">(.*?)</ul>\s*</div>', page, re.S):
        block = g.group(1)
        d = re.search(r'c-schedule__date--list">\s*<span>(\d+)</span>', block)
        if not d:
            continue
        day = int(d.group(1))
        for it in re.finditer(r'<li class="p-schedule__item">(.*?)</li>', block, re.S):
            li = it.group(1)
            href = re.search(r'href="(/s/official/media/detail/(\d+)[^"]*)"', li)
            kind = re.search(r'c-schedule__category[^"]*">(.*?)</div>', li, re.S)
            tm = re.search(r'c-schedule__time--list">(.*?)</div>', li, re.S)
            title = re.search(r'c-schedule__text">(.*?)</p>', li, re.S)
            if not href or not title:
                continue
            out.append({
                "id": href.group(2),
                "date": "%04d-%02d-%02d" % (y, m, day),
                "kind": clean(kind.group(1)) if kind else "",
                "time": clean(tm.group(1)) if tm else "",
                "title": clean(title.group(1)),
                "url": BASE + "/s/official/media/detail/" + href.group(2) + "?ima=0000",
            })
    return out


def months(start, end):
    y, m = start
    while (y, m) <= end:
        yield "%04d%02d" % (y, m)
        m += 1
        if m > 12:
            y, m = y + 1, 1


def shift(ym, n):
    y, m = ym
    m += n
    while m < 1:
        y, m = y - 1, m + 12
    while m > 12:
        y, m = y + 1, m - 12
    return (y, m)


def main():
    ct = os.environ.get("MEMBER_CT", "39")
    out_path = os.environ.get("OUT", "data/schedule.json")
    today = datetime.date.today()
    now = (today.year, today.month)
    start = shift(now, -int(os.environ.get("MONTHS_BACK", "2")))
    if os.environ.get("FROM"):
        f = os.environ["FROM"]
        start = (int(f[:4]), int(f[4:6]))
    end = shift(now, int(os.environ.get("MONTHS_AHEAD", "2")))

    try:
        with open(out_path, encoding="utf-8") as f:
            db = json.load(f)
    except (FileNotFoundError, ValueError):
        db = {"member_ct": ct, "updated": None, "items": []}
    # 毎週の番組は同じ詳細ページで日付だけ違うので「番号＋日付」で見分ける
    key = lambda it: it["id"] + "@" + it["date"]
    by_id = {key(it): it for it in db.get("items", [])}

    read = 0
    for ym in months(start, end):
        items = parse_month(fetch(LIST_URL.format(ct=ct, ym=ym)), ym)
        read += len(items)
        # 読んだ月の分は入れ替える（公式側で消えた・変わった予定を反映）
        for k in [k for k, v in by_id.items() if v["date"][:7] == ym[:4] + "-" + ym[4:]]:
            del by_id[k]
        for it in items:
            by_id[key(it)] = it
        time.sleep(1.5)  # 公式サイトに負荷をかけない

    new_items = sorted(by_id.values(), key=lambda x: (x["date"], x["time"], x["id"]))
    if new_items != db.get("items"):
        db["items"] = new_items
        db["updated"] = time.strftime("%Y-%m-%dT%H:%M:%S%z")
    db["member_ct"] = ct
    os.makedirs(os.path.dirname(out_path) or ".", exist_ok=True)
    with open(out_path, "w", encoding="utf-8") as f:
        json.dump(db, f, ensure_ascii=False, indent=1)
        f.write("\n")
    print("読み取り %d 件 / 合計 %d 件" % (read, len(db["items"])))


if __name__ == "__main__":
    main()

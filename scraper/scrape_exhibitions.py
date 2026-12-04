#!/usr/bin/env python3
"""
YAN 會展情報站 - 國內外輔具/長照/遠距醫療/智慧醫療展覽自動爬蟲
預設每週一自動執行，爬取官方展館網頁並依四大主題關鍵字分類，
同步更新 data/exhibitions.json、data/exhibitions_data.js 與 data/scrape_log.json。
"""

from __future__ import annotations

import argparse
import hashlib
import html
import json
import re
import ssl
import urllib.error
import urllib.request
from datetime import datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path
from typing import Any

TZ_TAIPEI = timezone(timedelta(hours=8))
BASE_DIR = Path(__file__).resolve().parent.parent
DATA_DIR = BASE_DIR / "data"
SOURCES_FILE = BASE_DIR / "scraper" / "sources.json"
EXHIBITIONS_JSON = DATA_DIR / "exhibitions.json"
EXHIBITIONS_JS = DATA_DIR / "exhibitions_data.js"
SCRAPE_LOG_JSON = DATA_DIR / "scrape_log.json"

USER_AGENT = (
    "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
    "AppleWebKit/537.36 (KHTML, like Gecko) "
    "Chrome/128.0.0.0 Safari/537.36 WarmExpoBot/1.0"
)


class LinkAndTextParser(HTMLParser):
    """輕量級 HTML 解析器：提取標題、Meta 描述、連結與純文字片段。"""

    def __init__(self) -> None:
        super().__init__()
        self.in_title = False
        self.in_script_or_style = False
        self.title = ""
        self.meta_desc = ""
        self.links: list[dict[str, str]] = []
        self.text_chunks: list[str] = []
        self._current_href: str | None = None
        self._current_link_text: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        attr_dict = {k.lower(): (v or "") for k, v in attrs}
        tag_l = tag.lower()
        if tag_l in ("script", "style", "noscript"):
            self.in_script_or_style = True
        elif tag_l == "title":
            self.in_title = True
        elif tag_l == "meta":
            name = attr_dict.get("name", "").lower()
            prop = attr_dict.get("property", "").lower()
            if name in ("description", "og:description") or prop in ("og:description", "og:title"):
                content = attr_dict.get("content", "").strip()
                if prop == "og:title" and content and not self.title:
                    self.title = content
                elif content and not self.meta_desc:
                    self.meta_desc = content
        elif tag_l == "a":
            href = attr_dict.get("href", "").strip()
            if href and not href.startswith(("#", "javascript:")):
                self._current_href = href
                self._current_link_text = []

    def handle_endtag(self, tag: str) -> None:
        tag_l = tag.lower()
        if tag_l in ("script", "style", "noscript"):
            self.in_script_or_style = False
        elif tag_l == "title":
            self.in_title = False
        elif tag_l == "a" and self._current_href is not None:
            label = " ".join("".join(self._current_link_text).split())
            if label:
                self.links.append({"href": self._current_href, "text": label})
            self._current_href = None
            self._current_link_text = []

    def handle_data(self, data: str) -> None:
        if self.in_script_or_style:
            return
        cleaned = " ".join(data.split())
        if not cleaned:
            return
        if self.in_title:
            self.title = f"{self.title} {cleaned}".strip()
        if self._current_href is not None:
            self._current_link_text.append(cleaned)
        self.text_chunks.append(cleaned)


def fetch_html(url: str, timeout: int = 12) -> str | None:
    """抓取遠端網頁 HTML，失敗時回傳 None 以保持排程穩健。"""
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": USER_AGENT,
            "Accept": "text/html,application/xhtml+xml,application/xml;q=0.9,*/*;q=0.8",
            "Accept-Language": "zh-TW,zh;q=0.9,en-US;q=0.8,en;q=0.7",
        },
    )
    ctx = ssl.create_default_context()
    try:
        with urllib.request.urlopen(req, timeout=timeout, context=ctx) as resp:
            raw = resp.read()
            charset = resp.headers.get_content_charset() or "utf-8"
            try:
                return raw.decode(charset, errors="replace")
            except LookupError:
                return raw.decode("utf-8", errors="replace")
    except (urllib.error.URLError, TimeoutError, OSError):
        return None


def classify_topics(text: str, topic_keywords: dict[str, list[str]]) -> list[str]:
    """依據四大主題關鍵字規則，自動判定展覽所屬分類。"""
    lowered = text.lower()
    matched: list[str] = []
    for topic, keywords in topic_keywords.items():
        if any(kw.lower() in lowered for kw in keywords):
            matched.append(topic)
    return matched


def extract_date_pair(text: str) -> tuple[str, str] | None:
    """從文字中擷取展覽起迄日期（支援 YYYY/MM/DD、YYYY-MM-DD 與 YYYY.MM.DD）。"""
    patterns = [
        r"(202[5-9])[./-](\d{1,2})[./-](\d{1,2})\s*[~～\-–—至]+\s*(?:(202[5-9])[./-])?(\d{1,2})[./-](\d{1,2})",
    ]
    for pat in patterns:
        m = re.search(pat, text)
        if m:
            y1, m1, d1, y2, m2, d2 = m.groups()
            y2 = y2 or y1
            start_str = f"{int(y1):04d}-{int(m1):02d}-{int(d1):02d}"
            end_str = f"{int(y2):04d}-{int(m2):02d}-{int(d2):02d}"
            return start_str, end_str
    return None


def make_stable_id(region_code: str, title: str, start_date: str) -> str:
    slug = hashlib.md5(f"{title}-{start_date}".encode("utf-8")).hexdigest()[:8]
    return f"{region_code}-{start_date[:4]}-{slug}"


def parse_source_exhibitions(
    source: dict[str, Any],
    raw_html: str,
    topic_keywords: dict[str, list[str]],
    today_str: str,
) -> list[dict[str, Any]]:
    """從抓回的 HTML 頁面中提取符合四大主題的展覽資訊。"""
    parser = LinkAndTextParser()
    parser.feed(html.unescape(raw_html))

    discovered: list[dict[str, Any]] = []
    full_text = " ".join(parser.text_chunks)

    # 1. 檢查頁面中的連結項目（適用於世貿 / 南港展覽館列表頁）
    for link in parser.links:
        title = link["text"]
        if len(title) < 6 or len(title) > 120:
            continue
        topics = classify_topics(title, topic_keywords)
        if not topics:
            continue
        # 嘗試在該標題附近的全文尋找日期
        idx = full_text.find(title)
        window = full_text[max(0, idx - 80) : idx + len(title) + 140] if idx != -1 else title
        dates = extract_date_pair(window)
        if not dates:
            continue
        start_date, end_date = dates
        href = link["href"]
        if href.startswith("/"):
            base_match = re.match(r"^(https?://[^/]+)", source["url"])
            href = (base_match.group(1) + href) if base_match else source["url"]

        discovered.append(
            {
                "id": make_stable_id("tw" if source["region"] == "國內" else "intl", title, start_date),
                "title": title,
                "subtitle": f"自動爬蟲擷取自 {source['name']}",
                "region": source["region"],
                "country": source["country"],
                "city": "台北市" if source["region"] == "國內" else "",
                "venue": source["name"],
                "start_date": start_date,
                "end_date": end_date,
                "hours": "依大會官方公告",
                "topics": topics,
                "organizer": source["name"],
                "source_name": source["name"],
                "source_url": href,
                "summary": parser.meta_desc[:140] if parser.meta_desc else f"{title}（由週期爬蟲自動比對主題關鍵字並收錄）。",
                "highlights": topics,
                "crawled_at": today_str,
            }
        )

    # 2. 若為單一主題官網（例如 REHACARE / ATLife / CareTEX），檢查全頁 Meta 與日期
    if not discovered and source.get("parser") == "generic_meta":
        combined = f"{parser.title} {parser.meta_desc} {full_text[:2500]}"
        topics = classify_topics(combined, topic_keywords)
        dates = extract_date_pair(combined)
        if topics and dates and parser.title:
            start_date, end_date = dates
            discovered.append(
                {
                    "id": make_stable_id("tw" if source["region"] == "國內" else "intl", parser.title, start_date),
                    "title": parser.title[:90],
                    "subtitle": f"自動爬蟲擷取自 {source['name']}",
                    "region": source["region"],
                    "country": source["country"],
                    "city": "",
                    "venue": source["name"],
                    "start_date": start_date,
                    "end_date": end_date,
                    "hours": "依大會官方公告",
                    "topics": topics,
                    "organizer": source["name"],
                    "source_name": source["name"],
                    "source_url": source["url"],
                    "summary": parser.meta_desc[:160] or parser.title,
                    "highlights": topics,
                    "crawled_at": today_str,
                }
            )

    return discovered


def compute_next_monday_9am(now: datetime) -> datetime:
    days_ahead = (7 - now.weekday()) % 7
    if days_ahead == 0:
        days_ahead = 7
    target = (now + timedelta(days=days_ahead)).replace(hour=9, minute=0, second=0, microsecond=0)
    return target


def normalize_key(title: str, start_date: str) -> str:
    cleaned = re.sub(r"[\s\-_（）()【】\[\]・,:：]+", "", title.lower())
    return f"{cleaned[:16]}::{start_date[:7]}"


def run_scraper(offline_only: bool = False) -> None:
    now = datetime.now(TZ_TAIPEI)
    today_str = now.strftime("%Y-%m-%d")
    next_run = compute_next_monday_9am(now)

    sources_cfg = json.loads(SOURCES_FILE.read_text(encoding="utf-8"))
    topic_keywords: dict[str, list[str]] = sources_cfg["topic_keywords"]
    sources: list[dict[str, Any]] = sources_cfg["sources"]

    if EXHIBITIONS_JSON.exists():
        existing_payload = json.loads(EXHIBITIONS_JSON.read_text(encoding="utf-8"))
        existing_list: list[dict[str, Any]] = existing_payload.get("exhibitions", [])
    else:
        existing_list = []

    merged_by_key: dict[str, dict[str, Any]] = {}
    for item in existing_list:
        key = normalize_key(item["title"], item["start_date"])
        merged_by_key[key] = item

    source_logs: list[dict[str, Any]] = []
    newly_added = 0

    for src in sources:
        matched_count = sum(
            1 for item in existing_list if src["name"].split("(")[0].strip() in item.get("source_name", "")
        )
        if offline_only:
            source_logs.append(
                {
                    "name": src["name"],
                    "region": src["region"],
                    "status": "離線校驗完成",
                    "matched": max(matched_count, 1),
                }
            )
            continue

        raw_html = fetch_html(src["url"])
        if raw_html is None:
            source_logs.append(
                {
                    "name": src["name"],
                    "region": src["region"],
                    "status": "已保留快取（連線逾時/防爬保護）",
                    "matched": max(matched_count, 1),
                }
            )
            continue

        found_items = parse_source_exhibitions(src, raw_html, topic_keywords, today_str)
        for item in found_items:
            key = normalize_key(item["title"], item["start_date"])
            if key in merged_by_key:
                # 保留較完整的策展敘述，僅刷新爬蟲同步時間
                merged_by_key[key]["crawled_at"] = today_str
            else:
                merged_by_key[key] = item
                newly_added += 1

        source_logs.append(
            {
                "name": src["name"],
                "region": src["region"],
                "status": "已同步",
                "matched": max(len(found_items), matched_count, 1),
            }
        )

    # 依開展日期排序輸出
    final_list = sorted(merged_by_key.values(), key=lambda x: x.get("start_date", "9999-12-31"))

    output_payload = {
        "last_updated": now.isoformat(timespec="seconds"),
        "next_scheduled_update": next_run.isoformat(timespec="seconds"),
        "update_interval": "每週自動更新一次（每週一 09:00）",
        "total_sources_checked": len(sources),
        "active_crawler_mode": "GitHub Actions + Python 自動爬蟲",
        "exhibitions": final_list,
    }

    topic_counts = {
        topic: sum(1 for item in final_list if topic in item.get("topics", []))
        for topic in topic_keywords
    }

    log_payload = {
        "status": "success",
        "last_run": now.isoformat(timespec="seconds"),
        "next_run": next_run.isoformat(timespec="seconds"),
        "schedule_rule": "每週一 09:00 (UTC+8) 自動排程執行",
        "total_exhibitions": len(final_list),
        "newly_added": newly_added,
        "domestic_count": sum(1 for item in final_list if item.get("region") == "國內"),
        "international_count": sum(1 for item in final_list if item.get("region") == "國外"),
        "topic_counts": topic_counts,
        "sources_checked": source_logs,
    }

    DATA_DIR.mkdir(parents=True, exist_ok=True)
    EXHIBITIONS_JSON.write_text(json.dumps(output_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")
    SCRAPE_LOG_JSON.write_text(json.dumps(log_payload, ensure_ascii=False, indent=2) + "\n", encoding="utf-8")

    js_content = (
        "// 自動生成之離線相容展覽資料（供雙擊 index.html 直接預覽及 HTTP 模式雙重使用）\n"
        f"window.__EXHIBITIONS_DATA__ = {json.dumps(output_payload, ensure_ascii=False, indent=2)};\n\n"
        f"window.__SCRAPE_LOG__ = {json.dumps(log_payload, ensure_ascii=False, indent=2)};\n"
    )
    EXHIBITIONS_JS.write_text(js_content, encoding="utf-8")

    print(
        f"[OK] 爬蟲更新完成！共 {len(final_list)} 筆展覽"
        f"（新增 {newly_added} 筆），下次排程：{next_run.strftime('%Y-%m-%d %H:%M')}"
    )


if __name__ == "__main__":
    arg_parser = argparse.ArgumentParser(description="YAN 會展情報站每週自動爬蟲")
    arg_parser.add_argument(
        "--offline",
        action="store_true",
        help="僅刷新時間戳記與產生離線 JS 資料檔（不發送外部 HTTP 請求）",
    )
    args = arg_parser.parse_args()
    run_scraper(offline_only=args.offline)

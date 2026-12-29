#!/usr/bin/env python3
"""
Fetches and cleans all content from https://www.apsubhakanta.in/ (Blogger)
and the Alochana with AP podcast feed (Hubhopper), producing static JSON files
and data/site-data.js for zero-backend standalone hosting (including file://).

Re-run anytime to sync new posts, pages, comments, or podcast episodes:
    python3 build_site_data.py
"""

from __future__ import annotations

import html
import json
import os
import re
import urllib.request
import xml.etree.ElementTree as ET
from datetime import datetime
from html.parser import HTMLParser
from urllib.parse import urlparse

BLOG_BASE = "https://www.apsubhakanta.in"
PODCAST_RSS = "https://feeds.hubhopper.com/b120b0604b29ef77c353b9356be3af1d.rss"
OUT_DIR = os.path.join(os.path.dirname(os.path.abspath(__file__)), "data")

# Published header / portrait assets discovered on apsubhakanta.in
SITE_ASSETS = {
    "bannerImage": (
        "https://blogger.googleusercontent.com/img/a/"
        "AVvXsEiof302s0Z_qFL-mheN7Bk7JqQBkYoltnW4bCOpLs9peElUGq2VP9X4wD9aE4CBjC6a7o9K_LcF1aDZiD6_ZufhTE1gIb6XCz6Vf1i-8bFBxcHzcC7__XBzFTcdkZiFY6Dc9vDnYy7NLbB5lFb4soecmIvkrWXglZr2o2xIBibGXRVLtwIIzY3WioS6TQ=s1600"
    ),
    "authorPortrait": (
        "https://blogger.googleusercontent.com/img/b/R29vZ2xl/"
        "AVvXsEi5-erJ-qk6LW_zqv8zkhaku73ULp4SjZhovXkY5P9R8e1U-VBHAvQkiyXAo0RjMqfnJyTP2mZ_6v5gUjApOin4I3JQcnAIpcHGRfVALFrkWz_bMlR6rlyuiZl2VEj_M1El7mCc1b-P1uTN/s1000/IMG_20200226_152049.jpg"
    ),
    "ogImage": (
        "https://blogger.googleusercontent.com/img/a/"
        "AVvXsEjv47TX13MkbY0jDL4fp_54253XHqCewrwCoMMN2TYvK5wraObj3s_og35JktbZnMwVCHVMx1HJBH0d5LGastH8UlyXqUBGkZralCNWV4sQCR37sCcbQNL8nYfoi0UClLhHCeIs9vv4V1L0kQ-p1fWMgZgn1_b5MWvnRw4oMHzIMvX_hm9J9tHzki5iTg=s1200"
    ),
}

SOCIAL_LINKS = [
    {"name": "Facebook", "url": "https://www.facebook.com/zubun98/", "handle": "@zubun98"},
    {"name": "X (Twitter)", "url": "https://twitter.com/zubun98", "handle": "@zubun98"},
    {"name": "Instagram", "url": "https://instagram.com/zubun98", "handle": "@zubun98"},
    {"name": "Shubhdristi", "url": "https://www.shubhdristi.in/", "handle": "ଶୁଭଦୃଷ୍ଟି"},
]

# Most popular post slugs surfaced on the live blog homepage
POPULAR_KEYWORDS = [
    "madho-singh",
    "bansidhar-panda",
    "satyanarayana-rajguru",
]


def fetch_text(url: str) -> str:
    req = urllib.request.Request(
        url,
        headers={
            "User-Agent": (
                "Mozilla/5.0 (compatible; BlogArchiver/1.0; +https://www.apsubhakanta.in)"
            )
        },
    )
    with urllib.request.urlopen(req, timeout=30) as resp:
        return resp.read().decode("utf-8", errors="replace")


def upgrade_blogger_img(url: str, target_size: str = "w1200") -> str:
    if not url:
        return ""
    url = url.replace("http://", "https://").strip()
    if "blogger.googleusercontent.com" in url or "bp.blogspot.com" in url:
        # Handle trailing =sXXXX parameters (img/a/...)
        url = re.sub(r"=s\d+(-[a-z]+)?$", f"={target_size}", url)
        # Handle path segment sizes (img/b/.../s72-c/file.jpg or /w400-h300/)
        url = re.sub(
            r"/(s\d+(?:-[a-z0-9]+)*|w\d+-h\d+(?:-[a-z0-9]+)*|w\d+)/",
            f"/{target_size}/",
            url,
        )
    return url


def is_odia_text(text: str) -> bool:
    odia_chars = sum(1 for ch in text if "\u0b00" <= ch <= "\u0b7f")
    return odia_chars >= 3


def strip_html(raw: str) -> str:
    raw = re.sub(r"<script[^>]*>.*?</script>", " ", raw, flags=re.S | re.I)
    raw = re.sub(r"<style[^>]*>.*?</style>", " ", raw, flags=re.S | re.I)
    raw = re.sub(r"<br\s*/?>", " ", raw, flags=re.I)
    raw = re.sub(r"</(p|div|li|h[1-6]|blockquote)>", " ", raw, flags=re.I)
    raw = re.sub(r"<[^>]+>", "", raw)
    return re.sub(r"\s+", " ", html.unescape(raw)).strip()


def make_slug(url: str, title: str, fallback: str) -> str:
    path = urlparse(url).path.rstrip("/")
    base = os.path.basename(path)
    if base.endswith(".html"):
        base = base[:-5]
    base = re.sub(r"[^a-zA-Z0-9_-]+", "-", base).strip("-").lower()
    if base:
        return base
    slug = re.sub(r"[^a-zA-Z0-9]+", "-", title.lower()).strip("-")
    return slug or fallback


ALLOWED_TAGS = {
    "p", "h2", "h3", "h4", "h5", "b", "strong", "i", "em", "u", "s", "del",
    "blockquote", "ul", "ol", "li", "a", "img", "br", "hr", "figure",
    "figcaption", "table", "thead", "tbody", "tr", "th", "td", "iframe",
    "sup", "sub", "code", "pre",
}

VOID_TAGS = {"img", "br", "hr"}

SKIP_CONTENT_TAGS = {"script", "style", "noscript"}


class BloggerHTMLCleaner(HTMLParser):
    """Sanitizes Blogger post HTML into clean editorial markup."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.out: list[str] = []
        self.skip_depth = 0
        self.in_block_stack: list[str] = []
        self.images_seen: list[str] = []

    def handle_starttag(self, tag: str, attrs: list[tuple[str, str | None]]) -> None:
        tag = tag.lower()
        if tag in SKIP_CONTENT_TAGS:
            self.skip_depth += 1
            return
        if self.skip_depth:
            return

        attr_map = {k.lower(): (v or "") for k, v in attrs}

        # Map Blogger's heavy <div> wrappers into paragraphs / breaks cleanly
        if tag in ("div", "section"):
            # Only emit paragraph break if not empty
            self.out.append("\n<p>")
            self.in_block_stack.append("p")
            return
        if tag == "span":
            return
        if tag == "h1":
            tag = "h2"
        if tag not in ALLOWED_TAGS:
            return

        if tag == "img":
            src = attr_map.get("src", "").strip()
            if not src:
                return
            src = upgrade_blogger_img(src, "w1200")
            alt = html.escape(attr_map.get("alt", "").strip(), quote=True)
            self.images_seen.append(src)
            self.out.append(f'<img src="{html.escape(src, quote=True)}" alt="{alt}" loading="lazy" decoding="async" />')
            return

        if tag == "a":
            href = attr_map.get("href", "").strip()
            if not href or href.lower().startswith("javascript:"):
                return
            # Strip Blogger image lightbox wrapper links cleanly
            if "blogger.googleusercontent.com/img/" in href or "bp.blogspot.com/" in href:
                self.in_block_stack.append("skip_a")
                return
            is_ext = href.startswith("http") and "apsubhakanta.in" not in href
            extra = ' target="_blank" rel="noopener noreferrer"' if is_ext else ""
            self.out.append(f'<a href="{html.escape(href, quote=True)}"{extra}>')
            self.in_block_stack.append("a")
            return

        if tag == "iframe":
            src = attr_map.get("src", "").strip()
            if not src:
                return
            self.out.append(
                f'<div class="video-embed"><iframe src="{html.escape(src, quote=True)}" '
                'loading="lazy" allowfullscreen frameborder="0"></iframe></div>'
            )
            return

        if tag in VOID_TAGS:
            self.out.append(f"<{tag} />")
            return

        self.out.append(f"<{tag}>")
        self.in_block_stack.append(tag)

    def handle_endtag(self, tag: str) -> None:
        tag = tag.lower()
        if tag in SKIP_CONTENT_TAGS:
            if self.skip_depth:
                self.skip_depth -= 1
            return
        if self.skip_depth:
            return
        if tag in ("div", "section"):
            if self.in_block_stack and self.in_block_stack[-1] == "p":
                self.in_block_stack.pop()
                self.out.append("</p>\n")
            return
        if tag == "span":
            return
        if tag == "h1":
            tag = "h2"
        if tag == "a" and self.in_block_stack and self.in_block_stack[-1] == "skip_a":
            self.in_block_stack.pop()
            return
        if tag not in ALLOWED_TAGS or tag in VOID_TAGS:
            return
        if tag in self.in_block_stack:
            # Close back to matching tag
            while self.in_block_stack:
                top = self.in_block_stack.pop()
                if top == "skip_a":
                    continue
                self.out.append(f"</{top}>")
                if top == tag:
                    break

    def handle_data(self, data: str) -> None:
        if self.skip_depth:
            return
        self.out.append(html.escape(data))

    def get_clean_html(self) -> str:
        # Close any dangling open tags
        while self.in_block_stack:
            top = self.in_block_stack.pop()
            if top != "skip_a":
                self.out.append(f"</{top}>")
        raw = "".join(self.out)
        # Convert non-breaking spaces used for blank lines
        raw = raw.replace("\xa0", " ")
        # Remove empty <p> / <b> / <i> tags repeatedly
        for _ in range(4):
            raw = re.sub(r"<(b|strong|i|em|u)>\s*(?:<br\s*/?>\s*)*</\1>", "", raw)
            raw = re.sub(r"<p>\s*(?:<br\s*/?>\s*)*</p>", "", raw)
        # Unwrap nested <p><p>...</p></p> from Blogger divs
        raw = re.sub(r"<p>\s*<p>", "<p>", raw)
        raw = re.sub(r"</p>\s*</p>", "</p>", raw)
        # Collapse lone <p> wrapping a single <img> into a figure
        raw = re.sub(
            r"<p>\s*(<img\s+[^>]+/>)\s*</p>",
            r'<figure class="article-figure">\1</figure>',
            raw,
        )
        # Also collapse <p><br/>...</p> leading breaks inside paragraphs
        raw = re.sub(r"<p>\s*(?:<br\s*/?>\s*)+", "<p>", raw)
        raw = re.sub(r"(?:<br\s*/?>\s*)+</p>", "</p>", raw)
        # Normalize consecutive <br/> into paragraph split
        raw = re.sub(r"(?:<br\s*/?>\s*){2,}", "</p><p>", raw)
        # Clean stray empty paragraphs again
        raw = re.sub(r"<p>\s*</p>", "", raw)
        # Unwrap block elements accidentally nested inside <p>...</p>
        raw = re.sub(r"<p>\s*(<(?:ul|ol|blockquote|h[2-5]|hr|figure|div class=\"video-embed\")[^>]*>)", r"\1", raw)
        raw = re.sub(r"(</(?:ul|ol|blockquote|h[2-5]|figure|div)>)\s*</p>", r"\1", raw)
        raw = re.sub(r"<p>\s*<br\s*/?>\s*", "<p>", raw)
        raw = re.sub(r"\s*<br\s*/?>\s*</p>", "</p>", raw)
        # Remove empty lines
        raw = re.sub(r"\n{2,}", "\n", raw).strip()
        # Normalize double spaces inside text
        raw = re.sub(r"[ \t]{2,}", " ", raw)
        return raw


def clean_post_html(raw_html: str, title: str, cover_image: str) -> tuple[str, list[str], bool]:
    cleaner = BloggerHTMLCleaner()
    cleaner.feed(raw_html)
    cleaned = cleaner.get_clean_html()

    # Strip leading duplicate bold title paragraph (common in 2020 Blogger posts)
    norm_title = re.sub(r"\s+", " ", title).strip().lower().rstrip(".")
    m = re.match(r"^\s*<p>(?:\s*<(?:b|strong|h2|h3)>)?([^<]+)(?:</(?:b|strong|h2|h3)>\s*)?</p>\s*", cleaned)
    if m:
        lead_text = re.sub(r"\s+", " ", html.unescape(m.group(1))).strip().lower().rstrip(".")
        if lead_text == norm_title or (len(lead_text) > 10 and norm_title.startswith(lead_text)):
            cleaned = cleaned[m.end():].strip()

    # Strip the very first figure ONLY if it is the exact same URL as cover_image
    hero_removed = False
    if cover_image:
        cover_key = cover_image.split("/")[-1].split("?")[0]
        fig_m = re.search(r'<figure class="article-figure"><img[^>]+src="([^"]+)"[^>]*/></figure>', cleaned)
        if fig_m:
            first_src = fig_m.group(1)
            first_key = first_src.split("/")[-1].split("?")[0]
            if first_key and first_key == cover_key and fig_m.start() < max(400, len(cleaned) * 0.35):
                cleaned = cleaned[:fig_m.start()] + cleaned[fig_m.end():]
                hero_removed = True

    # Ensure orphaned text between block closing/opening tags is wrapped in <p>
    cleaned = re.sub(r"(</(?:p|figure|blockquote|ul|ol|h[2-5]|div)>)\s*([^<\s][^<]{2,})\s*(?=<(?:p|figure|blockquote|ul|ol|h[2-5]|div|br))", r"\1\n<p>\2</p>\n", cleaned)
    cleaned = re.sub(r"<p>\s*</p>", "", cleaned).strip()
    return cleaned, cleaner.images_seen, hero_removed


def format_duration(raw_dur: str) -> str:
    raw_dur = (raw_dur or "").strip()
    if not raw_dur:
        return ""
    if ":" in raw_dur:
        return raw_dur
    try:
        secs = int(raw_dur)
        h, rem = divmod(secs, 3600)
        m, s = divmod(rem, 60)
        if h:
            return f"{h}:{m:02d}:{s:02d}"
        return f"{m}:{s:02d}"
    except ValueError:
        return raw_dur


def parse_rfc_date(raw: str) -> str:
    try:
        from email.utils import parsedate_to_datetime
        return parsedate_to_datetime(raw).isoformat()
    except Exception:
        return raw


def build_all() -> None:
    os.makedirs(OUT_DIR, exist_ok=True)

    print("Fetching Blogger posts...")
    all_raw_posts = []
    start = 1
    meta = {}
    while True:
        url = f"{BLOG_BASE}/feeds/posts/default?alt=json&max-results=150&start-index={start}"
        data = json.loads(fetch_text(url))
        feed = data["feed"]
        if not meta:
            meta = {
                "title": feed.get("title", {}).get("$t", "A P Subhakanta"),
                "subtitle": feed.get("subtitle", {}).get("$t", "").replace("HIndi", "Hindi"),
                "totalPosts": int(feed.get("openSearch$totalResults", {}).get("$t", 0)),
                "siteUrl": BLOG_BASE,
            }
        entries = feed.get("entry", [])
        if not entries:
            break
        all_raw_posts.extend(entries)
        start += len(entries)
        if start > meta["totalPosts"]:
            break

    print(f"Fetched {len(all_raw_posts)} posts.")

    print("Fetching Blogger pages & comments...")
    raw_pages = json.loads(fetch_text(f"{BLOG_BASE}/feeds/pages/default?alt=json&max-results=150"))["feed"].get("entry", [])
    raw_comments = json.loads(fetch_text(f"{BLOG_BASE}/feeds/comments/default?alt=json&max-results=500"))["feed"].get("entry", [])
    print(f"Fetched {len(raw_pages)} pages, {len(raw_comments)} comments.")

    # Index comments by normalized alternate post URL
    comments_by_url: dict[str, list[dict]] = {}
    for c in raw_comments:
        post_url = c.get("thr$in-reply-to", {}).get("href", "").replace("http://", "https://").strip()
        if not post_url:
            continue
        author_obj = (c.get("author") or [{}])[0]
        author_name = author_obj.get("name", {}).get("$t", "Reader").strip()
        body_text = strip_html(c.get("content", {}).get("$t", ""))
        if not body_text:
            continue
        comments_by_url.setdefault(post_url, []).append({
            "author": author_name,
            "date": c.get("published", {}).get("$t", ""),
            "text": body_text,
        })

    for lst in comments_by_url.values():
        lst.sort(key=lambda x: x["date"])

    # Process posts
    posts = []
    seen_slugs = set()
    category_counts: dict[str, int] = {}

    for idx, entry in enumerate(all_raw_posts):
        title = entry.get("title", {}).get("$t", "").strip()
        published = entry.get("published", {}).get("$t", "")
        updated = entry.get("updated", {}).get("$t", published)
        orig_url = next(
            (l["href"].replace("http://", "https://") for l in entry.get("link", []) if l.get("rel") == "alternate"),
            "",
        )
        slug = make_slug(orig_url, title, f"post-{idx+1}")
        base_slug = slug
        counter = 2
        while slug in seen_slugs:
            slug = f"{base_slug}-{counter}"
            counter += 1
        seen_slugs.add(slug)

        categories = [c["term"].strip() for c in entry.get("category", []) if c.get("term")]
        if not categories:
            categories = ["Columns"]
        for cat in categories:
            category_counts[cat] = category_counts.get(cat, 0) + 1

        raw_html = entry.get("content", {}).get("$t", "")
        thumb_raw = entry.get("media$thumbnail", {}).get("url", "")
        # Extract first content image if present
        img_matches = re.findall(r'<img[^>]+src=["\']([^"\']+)["\']', raw_html, flags=re.I)
        best_img = img_matches[0] if img_matches else thumb_raw
        cover_image = upgrade_blogger_img(best_img, "w1200") if best_img else ""
        thumbnail = upgrade_blogger_img(best_img or thumb_raw, "w640") if (best_img or thumb_raw) else ""

        clean_html, inline_imgs, _ = clean_post_html(raw_html, title, cover_image)
        plain_text = strip_html(clean_html)
        words = len(plain_text.split())
        reading_time = max(1, round(words / 180))

        excerpt = plain_text[:210].rsplit(" ", 1)[0] + ("…" if len(plain_text) > 210 else "")
        language = "odia" if is_odia_text(title) or is_odia_text(plain_text[:400]) else "english"
        author = ((entry.get("author") or [{}])[0].get("name", {}).get("$t") or "A P Subhakanta").strip()

        post_comments = comments_by_url.get(orig_url, [])
        is_popular = any(k in slug for k in POPULAR_KEYWORDS)

        posts.append({
            "slug": slug,
            "title": title,
            "published": published,
            "updated": updated,
            "year": published[:4] if len(published) >= 4 else "",
            "categories": categories,
            "language": language,
            "author": author,
            "coverImage": cover_image,
            "thumbnail": thumbnail,
            "excerpt": excerpt,
            "contentHtml": clean_html,
            "wordCount": words,
            "readingTime": reading_time,
            "originalUrl": orig_url,
            "comments": post_comments,
            "popular": is_popular,
            "featured": idx == 0,
        })

    # Ensure newest-first order
    posts.sort(key=lambda p: p["published"], reverse=True)

    # Fetch Podcast RSS
    print("Fetching Alochana with AP podcast feed...")
    podcast = {
        "title": "Alochana with A P (ଆଲୋଚନା ୱିଥ ଏ ପି)",
        "description": (
            "A podcast series in Odia featuring insightful discussions on current issues, "
            "education, culture, history, and society in Odisha and India."
        ),
        "coverImage": "",
        "rssUrl": PODCAST_RSS,
        "episodes": [],
    }
    try:
        rss_xml = fetch_text(PODCAST_RSS)
        root = ET.fromstring(rss_xml)
        ns = {"itunes": "http://www.itunes.com/dtds/podcast-1.0.dtd"}
        ch = root.find("channel")
        if ch is not None:
            podcast["title"] = ch.findtext("title", podcast["title"]).strip()
            podcast["description"] = strip_html(ch.findtext("description", podcast["description"]))
            img_el = ch.find("itunes:image", ns)
            if img_el is not None:
                podcast["coverImage"] = img_el.attrib.get("href", "")
            for ep_idx, it in enumerate(ch.findall("item"), 1):
                ep_title = it.findtext("title", "").strip()
                ep_desc = strip_html(it.findtext("description", ""))
                ep_pub = parse_rfc_date(it.findtext("pubDate", ""))
                ep_dur = format_duration(it.findtext("itunes:duration", "", ns))
                enc = it.find("enclosure")
                ep_audio = enc.attrib.get("url", "").strip() if enc is not None else ""
                ep_img_el = it.find("itunes:image", ns)
                ep_img = ep_img_el.attrib.get("href", podcast["coverImage"]) if ep_img_el is not None else podcast["coverImage"]
                if ep_audio:
                    podcast["episodes"].append({
                        "number": len(ch.findall("item")) - ep_idx + 1,
                        "title": ep_title,
                        "description": ep_desc,
                        "published": ep_pub,
                        "duration": ep_dur,
                        "audioUrl": ep_audio,
                        "image": ep_img,
                    })
        print(f"Fetched {len(podcast['episodes'])} podcast episodes.")
    except Exception as exc:
        print(f"Warning: Could not fetch podcast RSS: {exc}")

    # About & Contact structured details (pulled verbatim from Blogger pages)
    about_info = {
        "name": "A P Subhakanta Samal",
        "shortName": "A P Subhakanta",
        "tagline": "Writer, Educator & Entrepreneur from Odisha",
        "portrait": SITE_ASSETS["authorPortrait"],
        "bio": meta["subtitle"],
        "highlights": [
            {"role": "Pedagogy Educator", "org": "Adda247", "note": "Mentoring aspiring teachers and educators across Odisha"},
            {"role": "Founder & Chief Editor", "org": "Shubhdristi (ଶୁଭଦୃଷ୍ଟି)", "note": "Independent Odia e-Magazine", "url": "https://www.shubhdristi.in/"},
            {"role": "Founder", "org": "Ama Janajaati e-Magazine", "note": "Celebrating tribal heritage and voices"},
            {"role": "Co-founder", "org": "Abhilasha Hindi e-Magazine", "note": "Cross-cultural Hindi literary platform"},
            {"role": "Former PRT (Contractual)", "org": "Kendriya Vidyalaya, Puri", "note": "Odisha"},
            {"role": "Host", "org": "Alochana with A P", "note": "Odia podcast on education, history & current affairs"},
        ],
    }

    contact_info = {
        "name": "A P Subhakanta",
        "address": "Haripur, Kharianga, Jajpur, Odisha 755049",
        "phone": "8280130605",
        "email": "apsubhakanta@gmail.com",
    }

    site_data = {
        "meta": {
            **meta,
            "generatedAt": datetime.utcnow().strftime("%Y-%m-%dT%H:%M:%SZ"),
            "copyright": "All Rights Reserved © 2018 – 2026 A P Subhakanta",
            "categoryCounts": category_counts,
            "languageCounts": {
                "odia": sum(1 for p in posts if p["language"] == "odia"),
                "english": sum(1 for p in posts if p["language"] == "english"),
            },
            "totalComments": sum(len(p["comments"]) for p in posts),
            "totalEpisodes": len(podcast["episodes"]),
        },
        "assets": SITE_ASSETS,
        "social": SOCIAL_LINKS,
        "about": about_info,
        "contact": contact_info,
        "podcast": podcast,
        "posts": posts,
    }

    # Write portable JSON exports + zero-CORS JS bundle
    with open(os.path.join(OUT_DIR, "posts.json"), "w", encoding="utf-8") as f:
        json.dump(posts, f, ensure_ascii=False, indent=2)
    with open(os.path.join(OUT_DIR, "podcast.json"), "w", encoding="utf-8") as f:
        json.dump(podcast, f, ensure_ascii=False, indent=2)
    with open(os.path.join(OUT_DIR, "site-data.js"), "w", encoding="utf-8") as f:
        f.write("window.SITE_DATA = ")
        json.dump(site_data, f, ensure_ascii=False, separators=(",", ":"))
        f.write(";\n")

    size_kb = os.path.getsize(os.path.join(OUT_DIR, "site-data.js")) / 1024
    print(f"\nDone! Built data/site-data.js ({size_kb:.1f} KB)")
    print(f"  Posts: {len(posts)} | Categories: {category_counts}")
    print(f"  Comments: {site_data['meta']['totalComments']} | Podcast episodes: {len(podcast['episodes'])}")
    print(f"  Languages: {site_data['meta']['languageCounts']}")


if __name__ == "__main__":
    build_all()

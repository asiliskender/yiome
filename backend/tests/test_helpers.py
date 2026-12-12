import feedparser
import pytest

from app import db, feeds, obsidian


def test_normalize_tags_dedupes_case_insensitively():
    assert db.normalize_tags(["#Python", "python", " machine learning ", ""]) == ["Python", "machine-learning"]


def test_fts_query_quotes_every_word():
    assert db.fts_query('hello "world') == '"hello"* "world"*'
    assert db.fts_query("  !!  ") is None


def test_safe_filename_removes_characters_obsidian_rejects():
    assert obsidian.safe_filename('a/b: c? [d] #e', "x") == "a b c d e"
    assert obsidian.safe_filename("...", "fallback") == "fallback"


def test_clean_folder_refuses_parent_folders():
    assert obsidian.clean_folder("/Readwise//yiome/") == "Readwise/yiome"
    with pytest.raises(obsidian.ObsidianError):
        obsidian.clean_folder("../etc")


OPML = b"""<?xml version="1.0"?>
<opml version="2.0"><body>
  <outline text="Tech">
    <outline type="rss" text="Julia Evans" xmlUrl="https://jvns.ca/atom.xml"/>
    <outline type="rss" title="Bad" xmlUrl="javascript:alert(1)"/>
  </outline>
</body></opml>"""


def test_parse_opml_keeps_only_web_feeds():
    assert feeds.parse_opml(OPML) == [("https://jvns.ca/atom.xml", "Julia Evans")]


def test_parse_opml_rejects_junk():
    with pytest.raises(feeds.FeedError):
        feeds.parse_opml(b"not xml")
    with pytest.raises(feeds.FeedError):
        feeds.parse_opml(b"<opml><body/></opml>")


def test_export_opml_round_trips():
    rows = [{"title": 'A & "B"', "url": "https://a.example/feed", "site_url": "https://a.example"}]
    assert feeds.parse_opml(feeds.export_opml(rows).encode()) == [("https://a.example/feed", 'A & "B"')]


ATOM = """<?xml version="1.0" encoding="utf-8"?>
<feed xmlns="http://www.w3.org/2005/Atom">
  <title>Example blog</title>
  <entry>
    <id>tag:example.com,2026:1</id>
    <title>First &amp;amp; best post</title>
    <link href="https://example.com/first"/>
    <updated>2026-12-01T10:00:00Z</updated>
    <author><name>Ada</name></author>
    <content type="html">{body}</content>
  </entry>
</feed>"""


def test_build_document_uses_the_feed_text_when_it_is_complete(no_network):
    body = "&lt;p&gt;" + "A full sentence of the post. " * 60 + "&lt;/p&gt;"
    entry = feedparser.parse(ATOM.format(body=body)).entries[0]
    ex = feeds.build_document(entry, "https://example.com")
    assert ex.title == "First & best post"
    assert ex.author == "Ada"
    assert ex.url == "https://example.com/first"
    assert "full sentence" in ex.content_text
    assert feeds.entry_guid(entry) == "tag:example.com,2026:1"
    assert feeds.entry_time(entry) == "2026-12-01T10:00:00Z"


def test_build_document_falls_back_to_the_teaser_when_the_page_cannot_be_fetched(no_network):
    entry = feedparser.parse(ATOM.format(body="&lt;p&gt;Short teaser.&lt;/p&gt;")).entries[0]
    ex = feeds.build_document(entry, "https://example.com")
    assert ex.content_text.strip() == "Short teaser."
    assert ex.site_name == "example.com"

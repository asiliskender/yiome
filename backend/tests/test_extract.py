from app import extract


def test_clean_title_drops_site_suffix():
    assert extract.clean_title("Coffee - Wikipedia", "Wikipedia", "https://en.wikipedia.org/wiki/Coffee") == "Coffee"


def test_clean_title_keeps_dashes_that_are_part_of_the_title():
    assert extract.clean_title("A - B: the story", "Example", "https://x.com/a") == "A - B: the story"


def test_clean_title_matches_the_host_when_there_is_no_site_name():
    assert extract.clean_title("How to work | Paul Graham", None, "https://paulgraham.com/x.html") == "How to work"


def test_youtube_id():
    assert extract.youtube_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract.youtube_id("https://youtu.be/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract.youtube_id("https://example.com/watch?v=x") is None


def test_html_to_text_keeps_words_apart():
    text = extract.html_to_text("<p>one</p><p>two</p><ul><li>three</li><li>four</li></ul>")
    assert text.split() == ["one", "two", "three", "four"]


def test_word_count():
    assert extract.word_count("one two  three\nfour") == 4
    assert extract.word_count("") == 0


def test_clean_fragment_strips_scripts_and_resolves_links():
    html, text = extract.clean_fragment(
        '<p>Hi <a href="/about">there</a></p><script>alert(1)</script>', "https://example.com/post"
    )
    assert "<script" not in html
    assert "alert" not in text
    assert 'href="https://example.com/about"' in html
    assert text.strip() == "Hi there"


def test_extract_html_finds_title_and_body():
    page = (
        "<html><head><title>My essay - Example</title>"
        '<meta property="og:site_name" content="Example"></head>'
        "<body><nav>Home About</nav><article>"
        + "<p>This is a long paragraph about something worth reading. </p>" * 20
        + "</article></body></html>"
    )
    ex = extract.extract_html(page, "https://example.com/essay")
    assert ex.kind == "article"
    assert ex.title == "My essay"
    assert "worth reading" in ex.content_text


def test_parse_iso_duration():
    assert extract.parse_iso_duration("PT3M34S") == 214
    assert extract.parse_iso_duration("PT1H2M3S") == 3723
    assert extract.parse_iso_duration("PT45S") == 45
    assert extract.parse_iso_duration("PT") is None
    assert extract.parse_iso_duration("nonsense") is None


def test_youtube_duration_from_watch_page():
    html = '<meta itemprop="duration" content="PT3M34S"> ... "lengthSeconds":"213"'
    assert extract.youtube_duration_from_html(html) == 214
    assert extract.youtube_duration_from_html('{"lengthSeconds":"95"}') == 95
    assert extract.youtube_duration_from_html("<html></html>") is None


def test_transcript_duration_is_where_the_transcript_ends():
    assert extract.transcript_duration([{"start": 0, "dur": 2, "text": "a"}, {"start": 118.4, "dur": 3.1, "text": "b"}]) == 122
    assert extract.transcript_duration([]) is None
    assert extract.transcript_duration(None) is None


def test_first_content_image_skips_icons_and_pixels():
    html = (
        '<p><img src="data:image/gif;base64,R0lG"></p>'
        '<p><img src="https://example.com/logo.png"></p>'
        '<p><img src="https://example.com/a.jpg" width="40" height="40"></p>'
        '<p><img src="https://example.com/icons/rss.svg"></p>'
        '<figure><img src="https://example.com/photo.jpg" width="800"></figure>'
    )
    assert extract.first_content_image(html) == "https://example.com/photo.jpg"
    assert extract.first_content_image("<p>No pictures here.</p>") is None
    assert extract.first_content_image(None) is None


def test_extract_html_uses_a_body_image_when_there_is_no_og_image():
    body = "<p>" + "Words about models and data. " * 30 + "</p>"
    html = f"""<html><head><title>A post</title></head><body><article>
      <h1>A post</h1><img src="/img/chart.png" width="640" height="360">{body}</article></body></html>"""
    ex = extract.extract_html(html, "https://blog.example.com/post")
    assert ex.image_url == "https://blog.example.com/img/chart.png"


def test_pdf_thumbnail_renders_the_first_page():
    from io import BytesIO

    from pypdf import PdfWriter

    w = PdfWriter()
    w.add_blank_page(width=300, height=400)
    buf = BytesIO()
    w.write(buf)
    image = extract.pdf_thumbnail(buf.getvalue())
    assert image is not None and image[:3] == b"\xff\xd8\xff"  # JPEG
    assert extract.pdf_thumbnail(b"%PDF-1.4 not really a pdf") is None


def test_first_content_image_keeps_words_that_only_contain_icon_or_logo():
    assert extract.first_content_image('<img src="https://example.com/silicon-valley.jpg">') == "https://example.com/silicon-valley.jpg"
    assert extract.first_content_image('<img src="https://example.com/site_logo.png">') is None


def test_extract_html_skips_spacers_even_though_readability_drops_their_size():
    body = "<p>" + "An essay about doing great work. " * 40 + "</p>"
    html = f"""<html><head><title>Essay</title></head><body><table><tr><td>
      <img src="https://cdn.example.com/spacer_gif.gif" height="1" width="26">
      <img src="https://cdn.example.com/heading.gif" width="185" height="18">{body}</td></tr></table></body></html>"""
    assert extract.extract_html(html, "https://essays.example.com/work.html").image_url is None

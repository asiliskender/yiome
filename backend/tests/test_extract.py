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

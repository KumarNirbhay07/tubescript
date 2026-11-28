import math
import re
import unicodedata
from collections import Counter
from typing import Dict, List, Optional, Sequence, Tuple

from models import ChapterItem, KeyTakeaway, TimelineBin, TranscriptSegment

ENGLISH_STOPWORDS = {
    "a", "about", "above", "across", "actually", "after", "again", "against", "all",
    "almost", "alone", "along", "already", "also", "although", "always", "am", "among",
    "an", "and", "another", "any", "anybody", "anyone", "anything", "anywhere", "are",
    "aren't", "around", "as", "ask", "asked", "asking", "at", "away", "back", "basically",
    "be", "became", "because", "become", "becomes", "been", "before", "being", "below",
    "between", "both", "but", "by", "call", "called", "can", "can't", "cannot", "come",
    "could", "couldn't", "day", "did", "didn't", "different", "do", "does", "doesn't",
    "doing", "don't", "done", "down", "during", "each", "either", "else", "enough",
    "even", "ever", "every", "everybody", "everyone", "everything", "few", "find",
    "first", "for", "from", "further", "get", "gets", "getting", "give", "given", "go",
    "goes", "going", "gonna", "good", "got", "great", "had", "hadn't", "has", "hasn't",
    "have", "haven't", "having", "he", "he'd", "he'll", "he's", "her", "here", "here's",
    "hers", "herself", "him", "himself", "his", "how", "how's", "however", "i", "i'd",
    "i'll", "i'm", "i've", "if", "in", "into", "is", "isn't", "it", "it's", "its",
    "itself", "just", "keep", "kind", "know", "known", "knows", "last", "least", "less",
    "let", "let's", "like", "likely", "little", "long", "look", "looking", "lot", "made",
    "make", "makes", "making", "many", "may", "maybe", "me", "mean", "means", "might",
    "more", "most", "much", "must", "my", "myself", "need", "never", "new", "next", "no",
    "nobody", "none", "nor", "not", "nothing", "now", "of", "off", "often", "oh", "okay",
    "ok", "old", "on", "once", "one", "only", "or", "other", "others", "ought", "our",
    "ours", "ourselves", "out", "over", "own", "part", "people", "per", "perhaps", "place",
    "please", "point", "put", "quite", "rather", "really", "right", "said", "same",
    "say", "saying", "says", "see", "seem", "seemed", "seems", "seen", "several", "she",
    "she'd", "she'll", "she's", "should", "shouldn't", "show", "since", "so", "some",
    "somebody", "someone", "something", "somewhere", "still", "such", "sure", "take",
    "taken", "taking", "talk", "talking", "tell", "than", "that", "that's", "the",
    "their", "theirs", "them", "themselves", "then", "there", "there's", "these",
    "they", "they'd", "they'll", "they're", "they've", "thing", "things", "think",
    "thinking", "this", "those", "though", "three", "through", "thus", "time", "to",
    "today", "together", "too", "toward", "try", "trying", "two", "uh", "um", "under",
    "until", "up", "upon", "us", "use", "used", "using", "very", "want", "wanted",
    "wants", "was", "wasn't", "way", "ways", "we", "we'd", "we'll", "we're", "we've",
    "well", "went", "were", "weren't", "what", "what's", "whatever", "when", "when's",
    "where", "where's", "whether", "which", "while", "who", "who's", "whom", "whose",
    "why", "why's", "will", "with", "within", "without", "won't", "work", "working",
    "would", "wouldn't", "yeah", "year", "years", "yes", "yet", "you", "you'd",
    "you'll", "you're", "you've", "your", "yours", "yourself", "yourselves", "wanna",
    "video", "channel", "subscribe", "guys", "welcome", "hello", "watch", "watching",
}

HINDI_DEVANAGARI_STOPWORDS = {
    "है", "हैं", "था", "थी", "थे", "हो", "होता", "होती", "होते", "होना", "हूँ", "हूं",
    "होंगे", "होगी", "होगा", "कर", "करना", "करते", "करती", "करता", "किया", "किए", "की",
    "के", "का", "को", "में", "से", "पर", "ने", "और", "या", "तो", "भी", "ही", "नहीं", "न",
    "ना", "मत", "यह", "ये", "वह", "वे", "इस", "उस", "इन", "उन", "जो", "जिसे", "जिस",
    "जिन", "क्या", "क्यों", "कैसे", "कब", "कहाँ", "कहां", "कौन", "किस", "किसे", "मैं", "हम",
    "तुम", "आप", "मेरा", "मेरी", "मेरे", "हमारा", "हमारी", "हमारे", "तेरा", "तुम्हारा", "आपका",
    "अपना", "अपनी", "अपने", "इसका", "उसका", "उनका", "तथा", "एवं", "लेकिन", "मगर", "परन्तु",
    "किन्तु", "क्योंकि", "इसलिए", "अगर", "यदि", "जब", "तब", "अभी", "यहाँ", "यहां", "वहाँ",
    "वहां", "जहाँ", "जहां", "सब", "सभी", "कुछ", "कोई", "बहुत", "ज्यादा", "कम", "एक", "दो",
    "तीन", "साथ", "बाद", "पहले", "अंदर", "बाहर", "ऊपर", "नीचे", "पास", "लिए", "द्वारा",
    "तक", "जैसा", "जैसे", "जैसी", "वाला", "वाली", "वाले", "रहा", "रही", "रहे", "गया",
    "गयी", "गई", "गए", "सकता", "सकती", "सकते", "चाहिए", "मतलब", "देखो", "देखिए",
    "सुनो", "बताओ", "बात", "चीज", "तरह", "साल", "दिन", "आज", "कल", "जी", "अरे", "ओह",
    "चलो", "हाँ", "हां", "ठीक", "अच्छा", "कि", "वगैरह", "आदि", "सिर्फ", "केवल", "बस",
    "फिर", "दिया", "दिए", "दी", "ले", "लिया", "ली", "आया", "आए", "आई", "जाता", "जाती",
    "जाते", "जाना", "हुआ", "हुई", "हुए", "करके", "करने", "होने", "इसमें", "उसमें", "इसके",
    "उसके", "उनके", "तभी", "वही", "यही", "कभी", "कहीं", "यहीं", "वहीं", "थोड़ा", "पूरी",
    "पूरा", "सारे", "सारा", "हमें", "उन्हें", "इन्हें", "किसे", "जिनका", "जिसका", "जिनके",
    "वाले", "बोला", "बोल", "कहा", "कहते", "बताया", "बताते", "दोस्तों", "भाई", "यार",
    "वीडियो", "चैनल", "सब्सक्राइब", "लाइक", "शेयर", "नमस्ते", "स्वागत", "बारे",
}

HINGLISH_STOPWORDS = {
    "hai", "hain", "tha", "thi", "the", "hoga", "hogi", "honge", "hona", "hota",
    "hoti", "hote", "hua", "hui", "hue", "kar", "karna", "karte", "karti", "karta",
    "kiya", "kiye", "karo", "karenge", "karega", "karke", "karne", "mein", "main",
    "me", "se", "par", "pe", "ne", "ko", "ka", "ki", "ke", "aur", "ya", "toh", "to",
    "bhi", "hi", "nahi", "nhi", "na", "mat", "yeh", "ye", "woh", "wo", "is", "us",
    "in", "un", "jo", "jisse", "jis", "jin", "kya", "kyu", "kyon", "kyuki", "kyunki",
    "kaise", "kab", "kahan", "kaun", "kis", "hum", "tum", "aap", "mera", "meri",
    "mere", "hamara", "humara", "tumhara", "aapka", "apna", "apni", "apne", "iska",
    "uska", "unka", "isme", "usme", "iske", "uske", "lekin", "magar", "isliye",
    "agar", "jab", "tab", "abhi", "yahan", "wahan", "jahan", "sab", "sabhi", "kuch",
    "koi", "bahut", "bohot", "zyada", "jyada", "kam", "ek", "do", "teen", "saath",
    "sath", "baad", "pehle", "pahle", "liye", "tak", "jaise", "jaisa", "jaisi",
    "wala", "wali", "wale", "waala", "waali", "waale", "raha", "rahi", "rahe",
    "gaya", "gayi", "gaye", "sakta", "sakti", "sakte", "chahiye", "matlab", "dekho",
    "dekhiye", "batao", "baat", "cheez", "tarah", "aaj", "kal", "haan", "han",
    "theek", "thik", "accha", "achha", "sirf", "bas", "phir", "fir", "diya", "liya",
    "aaya", "jata", "jaata", "jana", "jaana", "bhai", "yaar", "dosto", "doston",
    "chalo", "samajh", "samjho", "baare", "bare", "wala", "bilkul", "shuru", "aage",
}

STOPWORDS = ENGLISH_STOPWORDS | HINDI_DEVANAGARI_STOPWORDS | HINGLISH_STOPWORDS

SIGNAL_WORDS = {
    "important", "crucial", "key", "means", "because", "therefore", "reason",
    "summary", "remember", "essentially", "difference", "problem", "solution",
    "example", "result", "conclusion", "fundamental", "principle", "process",
    "महत्वपूर्ण", "मुख्य", "कारण", "परिणाम", "निष्कर्ष", "उदाहरण", "सिद्धांत", "तरीका",
    "प्रक्रिया", "अंतर", "समस्या", "समाधान", "जरूरी", "ज़रूरी", "सीखने", "समझना",
    "jaroori", "zaroori", "mukhya", "karan", "udaharan", "fayda", "nuksan",
}

SENTENCE_END_CHARS = (".", "!", "?", "।", "॥")

# Matches words across Latin, Devanagari (excluding danda \u0964-\u0965), and other Unicode scripts,
# keeping combining marks (matras, virama, nukta, accents) attached to their base letters.
UNICODE_WORD_RE = re.compile(
    r"[^\W\d_\u0964\u0965][\w\u0900-\u0963\u0966-\u096F\u0971-\u097F\u0980-\u0DFF\u0300-\u036F'-]*",
    re.UNICODE,
)


def _strip_edge_punctuation(token: str) -> str:
    """Strip leading/trailing punctuation while preserving internal combining marks and apostrophes."""
    start = 0
    end = len(token)
    while start < end and (
        unicodedata.category(token[start]).startswith("P") or token[start] in {"'", "-"}
    ):
        start += 1
    while end > start and (
        unicodedata.category(token[end - 1]).startswith("P") or token[end - 1] in {"'", "-"}
    ):
        end -= 1
    return token[start:end]


def _is_valid_keyword_token(token: str) -> bool:
    if not token or token in STOPWORDS:
        return False
    # Exclude pure numbers
    if all(ch.isdigit() for ch in token):
        return False
    # Count base letters (non-combining marks)
    base_letters = [
        ch for ch in token if not unicodedata.category(ch).startswith("M") and ch not in {"'", "-"}
    ]
    if not base_letters:
        return False
    is_ascii = all(ord(ch) < 128 for ch in token)
    if is_ascii:
        return len(base_letters) >= 3
    # Non-Latin scripts (e.g., Devanagari) can have valid 2-letter roots like "मन", "बल", "धन"
    return len(base_letters) >= 2


def tokenize_words(text: str) -> List[str]:
    """Tokenize multilingual text (English, Hindi/Devanagari, Hinglish, etc.) into normalized words."""
    if not text:
        return []
    tokens: List[str] = []
    for raw in UNICODE_WORD_RE.findall(text.lower()):
        cleaned = _strip_edge_punctuation(raw)
        if cleaned:
            tokens.append(cleaned)
    return tokens


def compute_speaking_pace_wpm(word_count: int, duration_seconds: float) -> int:
    """Calculate speaking pace in words per minute."""
    if word_count <= 0 or duration_seconds <= 1.0:
        return 0
    return max(1, int(round((word_count / duration_seconds) * 60.0)))


def extract_top_keywords(text: str, limit: int = 10) -> List[str]:
    """Extract top meaningful multilingual keywords from text, excluding stopwords."""
    if not text:
        return []

    counts: Counter[str] = Counter()
    for token in tokenize_words(text):
        if _is_valid_keyword_token(token):
            counts[token] += 1

    return [word for word, _ in counts.most_common(limit)]


def _clean_sentence_text(text: str) -> str:
    cleaned = re.sub(r"\s+", " ", text).strip()
    return cleaned


def _build_complete_sentences(segments: Sequence[TranscriptSegment]) -> List[Tuple[int, KeyTakeaway]]:
    """Build complete, boundary-aligned sentences with starting segment index and timestamp."""
    sentences: List[Tuple[int, KeyTakeaway]] = []
    buffer_parts: List[str] = []
    chunk_start_time = 0.0
    chunk_start_idx = 0
    char_count = 0
    prev_end: Optional[float] = None

    for idx, seg in enumerate(segments):
        text = seg.text.strip()
        if not text:
            continue
        # Skip non-speech captions like [Music] or (Applause)
        if re.fullmatch(r"[\[(][^\]\)]+[\])]", text):
            continue

        gap = (seg.start - prev_end) if prev_end is not None else 0.0
        # If there's a large pause before this segment and buffer wasn't punctuated, flush cleanly first
        if buffer_parts and gap >= 2.8:
            joined = _clean_sentence_text(" ".join(buffer_parts))
            if joined:
                sentences.append((chunk_start_idx, KeyTakeaway(text=joined, start=round(chunk_start_time, 2))))
            buffer_parts = []
            char_count = 0

        if not buffer_parts:
            chunk_start_time = seg.start
            chunk_start_idx = idx

        buffer_parts.append(text)
        char_count += len(text) + 1
        prev_end = seg.start + max(0.0, seg.duration)

        ends_with_punct = text.endswith(SENTENCE_END_CHARS)
        # For unpunctuated auto-captions, flush only on clean segment boundaries once long enough
        if ends_with_punct or char_count >= 240:
            joined = _clean_sentence_text(" ".join(buffer_parts))
            if joined:
                sentences.append((chunk_start_idx, KeyTakeaway(text=joined, start=round(chunk_start_time, 2))))
            buffer_parts = []
            char_count = 0

    if buffer_parts:
        joined = _clean_sentence_text(" ".join(buffer_parts))
        if joined:
            sentences.append((chunk_start_idx, KeyTakeaway(text=joined, start=round(chunk_start_time, 2))))

    return sentences


def _score_sentence(sentence: str, keyword_weights: Dict[str, float]) -> float:
    tokens = tokenize_words(sentence)
    meaningful = [tok for tok in tokens if tok not in STOPWORDS]
    if len(tokens) < 5 or len(sentence) < 30:
        return 0.0

    unique_hits = {tok for tok in meaningful if tok in keyword_weights}
    kw_score = sum(keyword_weights[tok] for tok in meaningful if tok in keyword_weights)
    signal_bonus = sum(0.9 for tok in set(tokens) if tok in SIGNAL_WORDS)
    punct_bonus = 0.6 if sentence.endswith(SENTENCE_END_CHARS) else 0.0

    return (kw_score + len(unique_hits) * 1.6 + signal_bonus + punct_bonus) / max(
        3.5, math.sqrt(len(tokens))
    )


def extract_key_takeaways(
    segments: List[TranscriptSegment],
    top_keywords: List[str],
    limit: int = 5,
    duration_seconds: float = 0.0,
) -> List[KeyTakeaway]:
    """Divide the full video into equal time buckets and pick the best complete sentence per bucket."""
    sentence_entries = _build_complete_sentences(segments)
    if not sentence_entries:
        return []

    keyword_weights: Dict[str, float] = {}
    if top_keywords:
        keyword_weights = {
            kw: max(1.0, (len(top_keywords) - idx) / len(top_keywords) * 2.5)
            for idx, kw in enumerate(top_keywords)
        }

    # Determine full span of video
    min_start = min(item.start for _, item in sentence_entries)
    max_seg_end = (
        max(seg.start + max(0.0, seg.duration) for seg in segments)
        if segments
        else min_start
    )
    total_end = max(duration_seconds, max_seg_end, min_start + 1.0)
    span = max(1.0, total_end - min_start)

    num_buckets = min(limit, len(sentence_entries))
    bucket_size = span / num_buckets

    scored_all: List[Tuple[int, float, KeyTakeaway]] = []
    for order_idx, (_, item) in enumerate(sentence_entries):
        score = _score_sentence(item.text, keyword_weights)
        scored_all.append((order_idx, score, item))

    chosen_order_indices: set[int] = set()
    chosen_prefixes: set[str] = set()
    bucket_picks: List[Tuple[int, KeyTakeaway]] = []

    def _prefix_key(text: str) -> str:
        return " ".join(tokenize_words(text)[:6])

    for b in range(num_buckets):
        b_start = min_start + b * bucket_size
        b_end = min_start + (b + 1) * bucket_size
        is_last = b == num_buckets - 1

        in_bucket = [
            entry
            for entry in scored_all
            if entry[0] not in chosen_order_indices
            and (
                (b_start <= entry[2].start <= b_end)
                if is_last
                else (b_start <= entry[2].start < b_end)
            )
        ]

        # Sort candidates inside this time bucket by score descending
        in_bucket.sort(key=lambda e: e[1], reverse=True)
        for order_idx, score, item in in_bucket:
            pkey = _prefix_key(item.text)
            if pkey and pkey in chosen_prefixes:
                continue
            # Prefer sentences with score > 0; if all are short, still pick highest in bucket
            chosen_order_indices.add(order_idx)
            if pkey:
                chosen_prefixes.add(pkey)
            bucket_picks.append((order_idx, item))
            break

    # Backfill if any bucket was empty (e.g., long music/silent gap) up to `num_buckets`
    if len(bucket_picks) < num_buckets:
        remaining = sorted(
            (e for e in scored_all if e[0] not in chosen_order_indices),
            key=lambda e: e[1],
            reverse=True,
        )
        for order_idx, _, item in remaining:
            pkey = _prefix_key(item.text)
            if pkey and pkey in chosen_prefixes:
                continue
            chosen_order_indices.add(order_idx)
            if pkey:
                chosen_prefixes.add(pkey)
            bucket_picks.append((order_idx, item))
            if len(bucket_picks) >= num_buckets:
                break

    bucket_picks.sort(key=lambda pair: pair[0])
    return [item for _, item in bucket_picks]


def parse_chapters_from_description(
    description: str, duration_seconds: float
) -> List[Dict[str, object]]:
    """Extract timestamped chapter markers from a YouTube video description if >= 2 exist."""
    if not description:
        return []

    ts_line_re = re.compile(
        r"^\s*(?:\[|\()?(?:(\d{1,2}):)?(\d{1,2}):(\d{2})(?:\]|\))?\s*[-–—|:]?\s*(.+?)\s*$"
    )
    raw_markers: List[Tuple[float, str]] = []
    for line in description.splitlines():
        m = ts_line_re.match(line)
        if not m:
            continue
        hrs = int(m.group(1) or 0)
        mins = int(m.group(2))
        secs = int(m.group(3))
        if mins >= 60 or secs >= 60:
            continue
        title = m.group(4).strip(" -–—|:")
        if not title:
            continue
        start_sec = float(hrs * 3600 + mins * 60 + secs)
        raw_markers.append((start_sec, title))

    if len(raw_markers) < 2:
        return []

    raw_markers.sort(key=lambda item: item[0])
    # Deduplicate identical start times
    deduped: List[Tuple[float, str]] = []
    for start_sec, title in raw_markers:
        if not deduped or start_sec > deduped[-1][0] + 1.0:
            deduped.append((start_sec, title))

    if len(deduped) < 2:
        return []

    chapters: List[Dict[str, object]] = []
    for idx, (start_sec, title) in enumerate(deduped):
        end_sec = (
            deduped[idx + 1][0]
            if idx + 1 < len(deduped)
            else max(duration_seconds, start_sec + 1.0)
        )
        chapters.append(
            {
                "title": title,
                "start_time": round(start_sec, 2),
                "end_time": round(end_sec, 2),
            }
        )
    return chapters


def _format_chapter_title(keywords: List[str], fallback_idx: int) -> str:
    if not keywords:
        return f"Part {fallback_idx}"

    formatted: List[str] = []
    for kw in keywords[:3]:
        if all(ord(c) < 128 for c in kw):
            formatted.append(kw.capitalize())
        else:
            formatted.append(kw)
    if len(formatted) == 1:
        return formatted[0]
    if len(formatted) == 2:
        return f"{formatted[0]} & {formatted[1]}"
    return f"{formatted[0]}, {formatted[1]} & {formatted[2]}"


def _build_summary_snippet(
    segments: Sequence[TranscriptSegment], indices: List[int]
) -> str:
    if not indices:
        return ""
    texts = [segments[i].text.strip() for i in indices if segments[i].text.strip()]
    if not texts:
        return ""
    joined = re.sub(r"\s+", " ", " ".join(texts[:4])).strip()
    # Trim cleanly at sentence boundary if within 160 chars, else word boundary
    for end_ch in SENTENCE_END_CHARS:
        pos = joined.find(end_ch)
        if 35 <= pos <= 170:
            return joined[: pos + 1]
    if len(joined) <= 155:
        return joined
    cutoff = joined[:152].rsplit(" ", 1)[0]
    return f"{cutoff}..."


def build_chapters(
    segments: List[TranscriptSegment],
    duration_seconds: float,
    official_chapters: Optional[List[Dict[str, object]]] = None,
) -> Tuple[List[ChapterItem], str]:
    """
    Build 4-8 logical chapters using official YouTube chapters when available,
    or algorithmic topic-shift detection via rolling vocabulary overlap & pause gaps.
    """
    if not segments:
        return [], "auto"

    # 1. Prefer official chapters if >= 2 are available
    if official_chapters and len(official_chapters) >= 2:
        built_official: List[ChapterItem] = []
        for idx, ch in enumerate(official_chapters):
            start_t = float(ch.get("start_time", 0.0))
            end_t = float(ch.get("end_time", duration_seconds or start_t))
            title = str(ch.get("title") or f"Chapter {idx + 1}").strip()
            is_last = idx == len(official_chapters) - 1
            indices = [
                i
                for i, seg in enumerate(segments)
                if (
                    start_t <= seg.start <= end_t
                    if is_last
                    else start_t <= seg.start < end_t
                )
            ]
            # Ensure even short chapters get a reasonable snippet
            snippet_indices = indices
            if not snippet_indices:
                nearest_idx = min(
                    range(len(segments)),
                    key=lambda i: abs(segments[i].start - start_t),
                )
                snippet_indices = [nearest_idx]
            built_official.append(
                ChapterItem(
                    title=title,
                    start_time=round(start_t, 2),
                    end_time=round(max(end_t, start_t), 2),
                    summary_snippet=_build_summary_snippet(segments, snippet_indices),
                    segment_indices=indices,
                )
            )
        return built_official, "official"

    # 2. Algorithmic Auto-Chaptering (4-8 chapters via rolling vocabulary overlap + pauses)
    n = len(segments)
    if n <= 3:
        single_indices = list(range(n))
        ch_text = " ".join(s.text for s in segments)
        kws = extract_top_keywords(ch_text, limit=3)
        end_t = round(max(duration_seconds, segments[-1].start + segments[-1].duration), 2)
        return [
            ChapterItem(
                title=_format_chapter_title(kws, 1),
                start_time=round(segments[0].start, 2),
                end_time=end_t,
                summary_snippet=_build_summary_snippet(segments, single_indices),
                segment_indices=single_indices,
            )
        ], "auto"

    # Choose target chapter count between 4 and 8 (capped by available segments)
    if duration_seconds >= 1500:
        desired_chapters = 8
    elif duration_seconds >= 900:
        desired_chapters = 6
    elif duration_seconds >= 420:
        desired_chapters = 5
    else:
        desired_chapters = 4
    target_chapters = min(desired_chapters, max(4, n // 2)) if n >= 8 else min(4, n)

    # Precompute meaningful tokens per segment
    seg_tokens: List[set[str]] = [
        {tok for tok in tokenize_words(seg.text) if _is_valid_keyword_token(tok)}
        for seg in segments
    ]

    window = max(2, min(6, n // (target_chapters * 2) or 2))
    boundary_scores: List[Tuple[int, float]] = []

    for i in range(1, n):
        left_start = max(0, i - window)
        right_end = min(n, i + window)

        left_vocab: set[str] = set()
        for k in range(left_start, i):
            left_vocab.update(seg_tokens[k])

        right_vocab: set[str] = set()
        for k in range(i, right_end):
            right_vocab.update(seg_tokens[k])

        union_size = len(left_vocab | right_vocab)
        jaccard = (len(left_vocab & right_vocab) / union_size) if union_size > 0 else 0.0
        novelty_score = 1.0 - jaccard

        prev_end = segments[i - 1].start + max(0.0, segments[i - 1].duration)
        gap = max(0.0, segments[i].start - prev_end)
        pause_bonus = min(1.5, gap / 2.0) if gap >= 1.5 else 0.0
        punct_bonus = 0.35 if segments[i - 1].text.strip().endswith(SENTENCE_END_CHARS) else 0.0

        total_score = novelty_score + pause_bonus + punct_bonus
        boundary_scores.append((i, total_score))

    # Select (target_chapters - 1) well-spaced topic-shift boundaries
    num_splits = max(0, target_chapters - 1)
    min_seg_gap = max(1, n // (target_chapters * 2))
    min_time_gap = max(5.0, (duration_seconds / (target_chapters * 2.2)) if duration_seconds > 0 else 5.0)

    ranked = sorted(boundary_scores, key=lambda pair: pair[1], reverse=True)
    chosen_splits: List[int] = []

    for candidate_idx, _ in ranked:
        if len(chosen_splits) >= num_splits:
            break
        cand_time = segments[candidate_idx].start
        too_close_to_edges = (
            candidate_idx < min_seg_gap
            or (n - candidate_idx) < min_seg_gap
            or (cand_time - segments[0].start) < min_time_gap * 0.6
        )
        if too_close_to_edges:
            continue
        too_close_to_other = any(
            abs(candidate_idx - existing) < min_seg_gap
            or abs(cand_time - segments[existing].start) < min_time_gap
            for existing in chosen_splits
        )
        if too_close_to_other:
            continue
        chosen_splits.append(candidate_idx)

    # Fallback even spacing if strict thresholds left fewer than target splits
    if len(chosen_splits) < num_splits and n >= target_chapters:
        step = n / target_chapters
        for k in range(1, target_chapters):
            if len(chosen_splits) >= num_splits:
                break
            approx_idx = int(round(k * step))
            approx_idx = max(1, min(n - 1, approx_idx))
            if all(abs(approx_idx - existing) >= 1 for existing in chosen_splits):
                chosen_splits.append(approx_idx)

    chosen_splits.sort()
    boundaries = [0, *chosen_splits, n]

    auto_chapters: List[ChapterItem] = []
    for ch_idx in range(len(boundaries) - 1):
        start_i = boundaries[ch_idx]
        end_i = boundaries[ch_idx + 1]
        if start_i >= end_i:
            continue
        seg_indices = list(range(start_i, end_i))
        chapter_text = " ".join(segments[i].text for i in seg_indices)
        chapter_keywords = extract_top_keywords(chapter_text, limit=3)

        start_t = round(segments[start_i].start, 2)
        if ch_idx + 1 < len(boundaries) - 1 and end_i < n:
            end_t = round(segments[end_i].start, 2)
        else:
            last_seg = segments[end_i - 1]
            end_t = round(max(duration_seconds, last_seg.start + max(0.0, last_seg.duration)), 2)

        auto_chapters.append(
            ChapterItem(
                title=_format_chapter_title(chapter_keywords, ch_idx + 1),
                start_time=start_t,
                end_time=max(end_t, start_t),
                summary_snippet=_build_summary_snippet(segments, seg_indices),
                segment_indices=seg_indices,
            )
        )

    return auto_chapters, "auto"


def compute_analytics_timeline(
    segments: List[TranscriptSegment],
    top_keywords: List[str],
    duration_seconds: float,
    num_bins: int = 24,
) -> Tuple[List[TimelineBin], float]:
    """
    Split the video into 20-30 uniform time bins in a single fast O(N) pass,
    computing per-bin WPM, information density (0-100), dominant topic, and vocabulary richness.
    """
    if not segments:
        return [], 0.0

    bins_count = max(20, min(30, num_bins))
    min_start = max(0.0, min(seg.start for seg in segments))
    max_seg_end = max(seg.start + max(0.0, seg.duration) for seg in segments)
    total_end = max(duration_seconds, max_seg_end, min_start + 1.0)
    span = max(1.0, total_end - min_start)
    bin_width = span / bins_count

    top_kw_set = {kw.lower() for kw in top_keywords}

    bin_words: List[int] = [0] * bins_count
    bin_kw_hits: List[int] = [0] * bins_count
    bin_topic_counts: List[Counter[str]] = [Counter() for _ in range(bins_count)]

    total_meaningful = 0
    unique_meaningful: set[str] = set()

    for seg in segments:
        tokens = tokenize_words(seg.text)
        if not tokens:
            continue
        b_idx = int(((seg.start - min_start) / span) * bins_count)
        if b_idx < 0:
            b_idx = 0
        elif b_idx >= bins_count:
            b_idx = bins_count - 1

        bin_words[b_idx] += len(tokens)
        tc = bin_topic_counts[b_idx]
        for tok in tokens:
            if _is_valid_keyword_token(tok):
                total_meaningful += 1
                unique_meaningful.add(tok)
                tc[tok] += 1
                if tok in top_kw_set:
                    bin_kw_hits[b_idx] += 1

    vocab_richness = (
        round(min(100.0, (len(unique_meaningful) / total_meaningful) * 100.0), 1)
        if total_meaningful > 0
        else 0.0
    )

    raw_densities: List[float] = []
    wpms: List[int] = []
    for i in range(bins_count):
        wpm = int(round((bin_words[i] / bin_width) * 60.0)) if bin_words[i] > 0 else 0
        wpms.append(min(360, wpm))
        unique_bin = len(bin_topic_counts[i])
        raw_density = (unique_bin * 1.4 + bin_kw_hits[i] * 2.0 + bin_words[i] * 0.15) / max(
            1.0, bin_width / 10.0
        )
        raw_densities.append(raw_density)

    max_density = max(raw_densities) if raw_densities else 0.0

    timeline: List[TimelineBin] = []
    for i in range(bins_count):
        b_start = round(min_start + i * bin_width, 2)
        b_end = round(min_start + (i + 1) * bin_width, 2)
        norm_density = (
            round((raw_densities[i] / max_density) * 100.0, 1)
            if max_density > 0.0
            else 0.0
        )

        most_common = bin_topic_counts[i].most_common(1)
        if most_common:
            raw_topic = most_common[0][0]
            topic = raw_topic.capitalize() if all(ord(c) < 128 for c in raw_topic) else raw_topic
        else:
            topic = "Pause / Transition"

        timeline.append(
            TimelineBin(
                start_sec=b_start,
                end_sec=b_end,
                wpm=wpms[i],
                density_score=norm_density,
                dominant_topic=topic,
            )
        )

    return timeline, vocab_richness

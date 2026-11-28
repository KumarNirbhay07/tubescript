import math
import re
from collections import Counter
from typing import List

from models import KeyTakeaway, TranscriptSegment

STOPWORDS = {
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
    "old", "on", "once", "one", "only", "or", "other", "others", "ought", "our", "ours",
    "ourselves", "out", "over", "own", "part", "people", "per", "perhaps", "place",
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
}

SIGNAL_WORDS = {
    "important", "crucial", "key", "means", "because", "therefore", "reason",
    "summary", "remember", "essentially", "difference", "problem", "solution",
    "example", "result", "conclusion", "fundamental", "principle", "process",
}

WORD_TOKEN_RE = re.compile(r"[A-Za-z][A-Za-z'-]{2,}")


def compute_speaking_pace_wpm(word_count: int, duration_seconds: float) -> int:
    """Calculate speaking pace in words per minute."""
    if word_count <= 0 or duration_seconds <= 1.0:
        return 0
    return max(1, int(round((word_count / duration_seconds) * 60.0)))


def extract_top_keywords(text: str, limit: int = 10) -> List[str]:
    """Extract top meaningful keywords from text, excluding stopwords."""
    if not text:
        return []

    counts: Counter[str] = Counter()
    for raw_token in WORD_TOKEN_RE.findall(text.lower()):
        token = raw_token.strip("'-")
        if len(token) < 3 or token in STOPWORDS:
            continue
        counts[token] += 1

    return [word for word, _ in counts.most_common(limit)]


def _build_timestamped_sentences(segments: List[TranscriptSegment]) -> List[KeyTakeaway]:
    """Group raw transcript segments into sentence-like chunks with their starting timestamp."""
    sentences: List[KeyTakeaway] = []
    buffer_parts: List[str] = []
    chunk_start: float = 0.0
    char_count = 0

    for seg in segments:
        text = seg.text.strip()
        if not text:
            continue
        # Skip non-speech captions like [Music] or (Applause)
        if re.fullmatch(r"[\[(][^\]\)]+[\])]", text):
            continue

        if not buffer_parts:
            chunk_start = seg.start

        buffer_parts.append(text)
        char_count += len(text) + 1

        ends_sentence = text.endswith((".", "!", "?"))
        if ends_sentence or char_count >= 210:
            joined = re.sub(r"\s+", " ", " ".join(buffer_parts)).strip()
            if joined:
                sentences.append(KeyTakeaway(text=joined, start=round(chunk_start, 2)))
            buffer_parts = []
            char_count = 0

    if buffer_parts:
        joined = re.sub(r"\s+", " ", " ".join(buffer_parts)).strip()
        if joined:
            sentences.append(KeyTakeaway(text=joined, start=round(chunk_start, 2)))

    return sentences


def extract_key_takeaways(
    segments: List[TranscriptSegment],
    top_keywords: List[str],
    limit: int = 5,
) -> List[KeyTakeaway]:
    """Score sentences by keyword density and return top extractive takeaways chronologically."""
    candidates = _build_timestamped_sentences(segments)
    if not candidates:
        return []

    keyword_weights = {
        kw: max(1.0, (len(top_keywords) - idx) / len(top_keywords) * 2.0)
        for idx, kw in enumerate(top_keywords)
    }

    scored: List[tuple[float, int, KeyTakeaway]] = []
    seen_prefixes: set[str] = set()

    for idx, item in enumerate(candidates):
        tokens = [t.strip("'-") for t in WORD_TOKEN_RE.findall(item.text.lower())]
        if len(tokens) < 7 or len(item.text) < 40:
            continue

        prefix = " ".join(tokens[:6])
        if prefix in seen_prefixes:
            continue
        seen_prefixes.add(prefix)

        unique_kw_hits = {tok for tok in tokens if tok in keyword_weights}
        kw_score = sum(keyword_weights[tok] for tok in tokens if tok in keyword_weights)
        signal_bonus = sum(0.8 for tok in set(tokens) if tok in SIGNAL_WORDS)

        density = (kw_score + len(unique_kw_hits) * 1.5 + signal_bonus) / max(
            4.0, math.sqrt(len(tokens))
        )
        scored.append((density, idx, item))

    if not scored:
        return candidates[:limit]

    scored.sort(key=lambda entry: entry[0], reverse=True)
    top_items = sorted(scored[:limit], key=lambda entry: entry[1])
    return [entry[2] for entry in top_items]

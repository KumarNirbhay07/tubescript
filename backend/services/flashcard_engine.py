import csv
import hashlib
import io
import random
import re
from typing import Dict, List, Optional, Sequence, Tuple

from models import (
    FlashcardItem,
    QuizQuestion,
    StudyDeckResponse,
    TranscriptResponse,
)
from services import format_timestamp_human
from services.nlp_engine import (
    STOPWORDS,
    _build_complete_sentences,
    extract_top_keywords,
    tokenize_words,
)
from services.study_radar import analyze_study_radar

CONCEPT_SPLIT_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (re.compile(r"^(.{3,70}?)\s+(?:is|are)\s+defined\s+as\s+(.+)$", re.IGNORECASE), "Define: {subj}"),
    (re.compile(r"^(.{3,70}?)\s+(?:refers\s+to|means\s+that|is\s+called|known\s+as)\s+(.+)$", re.IGNORECASE), "What does {subj} refer to / mean?"),
    (re.compile(r"^(.{3,70}?)\s+stands\s+for\s+(.+)$", re.IGNORECASE), "What does {subj} stand for?"),
    (re.compile(r"^(.{3,70}?)\s+(?:ka\s+matlab|iska\s+matlab)\s+(?:hai\s+ki|hai|hota\s+hai)?\s*(.+)$", re.IGNORECASE), "{subj} का क्या मतलब है? (Meaning)"),
    (re.compile(r"^(.{3,70}?)\s+(?:का\s+मतलब|का\s+अर्थ)\s+(.+)$"), "{subj} का क्या अर्थ है?"),
    (re.compile(r"^(.{3,70}?)\s+(?:का\s+सूत्र|का\s+फ़ॉर्मूला)\s+(.+)$"), "{subj} का सूत्र / फ़ॉर्मूला क्या है?"),
]

FALLBACK_DISTRACTORS = [
    "Caching",
    "Recursion",
    "Indexing",
    "Gradient",
    "Latency",
    "Encryption",
]


def _slug_tag(value: str) -> str:
    cleaned = re.sub(r"[^A-Za-z0-9\u0900-\u097F]+", "_", (value or "").strip()).strip("_")
    return cleaned[:40] or "lecture"


def _mask_term_in_sentence(sentence: str, term: str) -> Optional[Tuple[str, str]]:
    """Mask first whole-token occurrence of `term` in `sentence` with `[____]`."""
    escaped = re.escape(term)
    is_ascii = all(ord(c) < 128 for c in term)
    if is_ascii and term[-1].isalnum():
        pat = re.compile(rf"(?<![A-Za-z0-9_])({escaped})(?![A-Za-z0-9_])", re.IGNORECASE)
    else:
        pat = re.compile(rf"({escaped})", re.IGNORECASE)

    match = pat.search(sentence)
    if not match:
        return None
    matched_text = match.group(1)
    masked = f"{sentence[:match.start()]}[____]{sentence[match.end():]}"
    return masked, matched_text


def _find_best_mask_term(sentence: str, ranked_terms: Sequence[str]) -> Optional[Tuple[str, str]]:
    for term in ranked_terms:
        if len(term) < 3:
            continue
        res = _mask_term_in_sentence(sentence, term)
        if res is not None:
            return res

    # Fallback for short/edge transcripts: pick longest non-stopword content token in sentence
    tokens = [
        tok
        for tok in tokenize_words(sentence)
        if tok not in STOPWORDS and len(tok) >= 4 and not tok.isdigit()
    ]
    tokens.sort(key=len, reverse=True)
    for tok in tokens:
        res = _mask_term_in_sentence(sentence, tok)
        if res is not None:
            return res
    return None


def generate_study_deck(data: TranscriptResponse) -> StudyDeckResponse:
    """Deterministically generate Cloze cards, Concept Q&A cards, and MCQ quiz from a transcript."""
    radar = data.study_radar or analyze_study_radar(data.segments)
    sentence_entries = _build_complete_sentences(data.segments)

    # Build ranked term pool (tech entities first, then top keywords)
    ranked_terms: List[str] = []
    seen_low: set[str] = set()
    for ent in radar.tech_entities:
        low = ent.term.lower()
        if low not in seen_low:
            seen_low.add(low)
            ranked_terms.append(ent.term)
    top_kws = data.top_keywords or extract_top_keywords(data.paragraph_text, limit=12)
    for kw in top_kws:
        low = kw.lower()
        if low not in seen_low:
            seen_low.add(low)
            ranked_terms.append(kw)

    base_tag = f"video_{data.video_id}"
    title_tag = _slug_tag(data.title)

    flashcards: List[FlashcardItem] = []
    used_cloze_sentences: set[str] = set()
    cloze_sources: List[Tuple[str, float, str, str]] = []  # (masked, answer, full_sentence, ts)

    # Prioritize high-signal sentences: definitions, metrics, key takeaways, then general sentences
    candidate_sentences: List[Tuple[str, float]] = []
    for item in radar.definitions_and_rules:
        candidate_sentences.append((item.text, item.start))
    for item in radar.metrics_and_facts:
        candidate_sentences.append((item.text, item.start))
    for tk in data.key_takeaways:
        candidate_sentences.append((tk.text, tk.start))
    for _, sent in sentence_entries:
        candidate_sentences.append((sent.text, sent.start))

    # 1. Cloze Deletion Cards (up to 10)
    cloze_count = 0
    for text, start in candidate_sentences:
        cleaned = text.strip()
        if len(cleaned) < 25 or len(cleaned.split()) < 5:
            continue
        norm = cleaned.lower()[:75]
        if norm in used_cloze_sentences:
            continue

        masked_res = _find_best_mask_term(cleaned, ranked_terms)
        if masked_res is None:
            continue

        masked_sentence, exact_answer = masked_res
        used_cloze_sentences.add(norm)
        cloze_sources.append((masked_sentence, exact_answer, cleaned, str(round(start, 2))))

        if cloze_count < 10:
            cloze_count += 1
            ts_tag = f"ts_{format_timestamp_human(start).replace(':', 'm')}s"
            flashcards.append(
                FlashcardItem(
                    id=f"cloze-{cloze_count}",
                    card_type="cloze",
                    front=masked_sentence,
                    back=exact_answer,
                    hint=f"At {format_timestamp_human(start)} in {data.title}",
                    timestamp=round(start, 2),
                    tags=["tubescript", "cloze", base_tag, title_tag, ts_tag],
                )
            )

    # 2. Concept Recall Cards from definitions & speaker questions
    concept_count = 0
    seen_concept_fronts: set[str] = set()

    for def_item in radar.definitions_and_rules:
        if concept_count >= 6:
            break
        front_text: Optional[str] = None
        for pat, tmpl in CONCEPT_SPLIT_PATTERNS:
            m = pat.match(def_item.text.strip())
            if m:
                subj = m.group(1).strip(" ,:-")
                if 2 <= len(subj) <= 70:
                    front_text = tmpl.format(subj=subj)
                    break
        if not front_text:
            front_text = f"Explain the key {def_item.tag or 'concept'} discussed at [{format_timestamp_human(def_item.start)}]."

        if front_text.lower() in seen_concept_fronts:
            continue
        seen_concept_fronts.add(front_text.lower())
        concept_count += 1
        ts_tag = f"ts_{format_timestamp_human(def_item.start).replace(':', 'm')}s"
        flashcards.append(
            FlashcardItem(
                id=f"concept-{concept_count}",
                card_type="concept",
                front=front_text,
                back=def_item.text,
                hint=f"Jump to {format_timestamp_human(def_item.start)}",
                timestamp=round(def_item.start, 2),
                tags=["tubescript", "concept", base_tag, title_tag, ts_tag],
            )
        )

    # Turn speaker questions into Concept Q&A cards paired with the immediately following sentence
    for q_item in radar.questions_raised:
        if concept_count >= 8:
            break
        follow_idx = next(
            (i for i, (_, s) in enumerate(sentence_entries) if s.start > q_item.start and s.start - q_item.start <= 25.0),
            None,
        )
        if follow_idx is None:
            continue
        answer_sentence = sentence_entries[follow_idx][1].text
        if answer_sentence.endswith("?") or len(answer_sentence.split()) < 4:
            continue
        if q_item.text.lower() in seen_concept_fronts:
            continue
        seen_concept_fronts.add(q_item.text.lower())
        concept_count += 1
        ts_tag = f"ts_{format_timestamp_human(q_item.start).replace(':', 'm')}s"
        flashcards.append(
            FlashcardItem(
                id=f"concept-{concept_count}",
                card_type="concept",
                front=q_item.text,
                back=answer_sentence,
                hint=f"Speaker answers at {format_timestamp_human(sentence_entries[follow_idx][1].start)}",
                timestamp=round(q_item.start, 2),
                tags=["tubescript", "qna", base_tag, title_tag, ts_tag],
            )
        )

    # Edge-case guarantee: ensure very short videos with 0 definitions still get at least 1 concept card
    if concept_count == 0 and sentence_entries:
        first_sent = sentence_entries[0][1]
        flashcards.append(
            FlashcardItem(
                id="concept-1",
                card_type="concept",
                front=f"Summarize the opening idea from \"{data.title}\" ({format_timestamp_human(first_sent.start)})",
                back=first_sent.text,
                hint=f"At {format_timestamp_human(first_sent.start)}",
                timestamp=round(first_sent.start, 2),
                tags=["tubescript", "summary", base_tag, title_tag],
            )
        )

    # 3. Quick MCQ Quiz (5-10 questions using real in-video distractors)
    seed_int = int(hashlib.sha256(data.video_id.encode("utf-8")).hexdigest()[:8], 16)
    rng = random.Random(seed_int)

    # Build distractor pool from real in-video entities & keywords
    distractor_pool: List[str] = []
    pool_seen: set[str] = set()
    for term in ranked_terms:
        low = term.lower()
        if low not in pool_seen:
            pool_seen.add(low)
            distractor_pool.append(term)
    for tok in tokenize_words(data.paragraph_text):
        if tok not in STOPWORDS and len(tok) >= 4 and tok.lower() not in pool_seen:
            pool_seen.add(tok.lower())
            distractor_pool.append(tok.capitalize() if all(ord(c) < 128 for c in tok) else tok)
            if len(distractor_pool) >= 24:
                break

    quiz: List[QuizQuestion] = []
    for idx, (masked_sentence, answer, full_sentence, ts_str) in enumerate(cloze_sources[:10], start=1):
        start_val = float(ts_str)
        answer_low = answer.lower()
        candidates = [
            d for d in distractor_pool
            if d.lower() != answer_low and answer_low not in d.lower() and d.lower() not in answer_low
        ]
        rng.shuffle(candidates)
        chosen_distractors = candidates[:3]

        # Backfill only if ultra-short transcript had < 3 distinct in-video words
        if len(chosen_distractors) < 3:
            for fb in FALLBACK_DISTRACTORS:
                if fb.lower() != answer_low and fb.lower() not in {c.lower() for c in chosen_distractors}:
                    chosen_distractors.append(fb)
                if len(chosen_distractors) == 3:
                    break

        options = [answer, *chosen_distractors]
        rng.shuffle(options)
        correct_idx = options.index(answer)

        quiz.append(
            QuizQuestion(
                id=f"quiz-{idx}",
                question=f"Complete this concept from [{format_timestamp_human(start_val)}]:\n\"{masked_sentence}\"",
                options=options,
                correct_index=correct_idx,
                explanation=full_sentence,
                timestamp=round(start_val, 2),
            )
        )

    return StudyDeckResponse(
        video_id=data.video_id,
        title=data.title,
        flashcards=flashcards,
        quiz=quiz,
    )


def build_anki_export_payload(
    flashcards: List[FlashcardItem],
    video_id: str,
    title: str,
    delimiter: str = "csv",
) -> Tuple[str, str, str]:
    """Serialize flashcards into an Anki-importable CSV or TSV file (Front, Back, Tags)."""
    is_tsv = delimiter.strip().lower() == "tsv"
    delim = "\t" if is_tsv else ","
    ext = "tsv" if is_tsv else "csv"
    media_type = (
        "text/tab-separated-values; charset=utf-8"
        if is_tsv
        else "text/csv; charset=utf-8"
    )

    buf = io.StringIO()
    writer = csv.writer(buf, delimiter=delim, quoting=csv.QUOTE_MINIMAL, lineterminator="\n")
    writer.writerow(["Front", "Back", "Tags"])

    safe_title_tag = _slug_tag(title)
    for card in flashcards:
        ts_str = format_timestamp_human(card.timestamp)
        back_with_source = f"{card.back} [{ts_str} · {title}]"
        tags = list(dict.fromkeys([*card.tags, f"video_{video_id}", safe_title_tag]))
        writer.writerow([card.front, back_with_source, " ".join(tags)])

    filename = f"tubescript-anki-{video_id}.{ext}"
    return buf.getvalue(), media_type, filename

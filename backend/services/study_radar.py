import re
from typing import Dict, List, Optional, Sequence, Tuple

from models import (
    StudyEntityItem,
    StudyRadarPayload,
    StudyRadarSentence,
    TranscriptSegment,
)
from services.nlp_engine import STOPWORDS, _build_complete_sentences

# Curated technical & academic entity dictionaries: (lowercase term -> (display label, category))
KNOWN_TECH_TERMS: Dict[str, Tuple[str, str]] = {
    # Programming languages
    "python": ("Python", "language"),
    "javascript": ("JavaScript", "language"),
    "typescript": ("TypeScript", "language"),
    "java": ("Java", "language"),
    "c++": ("C++", "language"),
    "c#": ("C#", "language"),
    "rust": ("Rust", "language"),
    "golang": ("Go", "language"),
    "sql": ("SQL", "language"),
    "kotlin": ("Kotlin", "language"),
    "swift": ("Swift", "language"),
    "php": ("PHP", "language"),
    "ruby": ("Ruby", "language"),
    "bash": ("Bash", "language"),
    "html": ("HTML", "language"),
    "css": ("CSS", "language"),
    "solidity": ("Solidity", "language"),
    # Frameworks & tools
    "react": ("React", "framework"),
    "next.js": ("Next.js", "framework"),
    "nextjs": ("Next.js", "framework"),
    "fastapi": ("FastAPI", "framework"),
    "django": ("Django", "framework"),
    "flask": ("Flask", "framework"),
    "node.js": ("Node.js", "framework"),
    "nodejs": ("Node.js", "framework"),
    "pytorch": ("PyTorch", "framework"),
    "tensorflow": ("TensorFlow", "framework"),
    "keras": ("Keras", "framework"),
    "scikit-learn": ("scikit-learn", "framework"),
    "pandas": ("Pandas", "framework"),
    "numpy": ("NumPy", "framework"),
    "docker": ("Docker", "framework"),
    "kubernetes": ("Kubernetes", "framework"),
    "git": ("Git", "framework"),
    "github": ("GitHub", "framework"),
    "redis": ("Redis", "framework"),
    "postgresql": ("PostgreSQL", "framework"),
    "postgres": ("PostgreSQL", "framework"),
    "mongodb": ("MongoDB", "framework"),
    "graphql": ("GraphQL", "framework"),
    "tailwind": ("Tailwind CSS", "framework"),
    "aws": ("AWS", "framework"),
    "linux": ("Linux", "framework"),
    # Algorithms & Data Structures
    "binary search": ("Binary Search", "algorithm"),
    "quicksort": ("Quicksort", "algorithm"),
    "quick sort": ("Quicksort", "algorithm"),
    "mergesort": ("Mergesort", "algorithm"),
    "merge sort": ("Mergesort", "algorithm"),
    "heapsort": ("Heapsort", "algorithm"),
    "bfs": ("BFS", "algorithm"),
    "dfs": ("DFS", "algorithm"),
    "dijkstra": ("Dijkstra", "algorithm"),
    "dynamic programming": ("Dynamic Programming", "algorithm"),
    "backtracking": ("Backtracking", "algorithm"),
    "recursion": ("Recursion", "algorithm"),
    "memoization": ("Memoization", "algorithm"),
    "gradient descent": ("Gradient Descent", "algorithm"),
    "backpropagation": ("Backpropagation", "algorithm"),
    "softmax": ("Softmax", "algorithm"),
    "transformer": ("Transformer", "algorithm"),
    "attention": ("Attention", "algorithm"),
    "cnn": ("CNN", "algorithm"),
    "rnn": ("RNN", "algorithm"),
    "lstm": ("LSTM", "algorithm"),
    "hash map": ("Hash Map", "algorithm"),
    "hashmap": ("Hash Map", "algorithm"),
    "hash table": ("Hash Table", "algorithm"),
    "linked list": ("Linked List", "algorithm"),
    "binary tree": ("Binary Tree", "algorithm"),
    "bst": ("BST", "algorithm"),
    "trie": ("Trie", "algorithm"),
    "graph": ("Graph", "algorithm"),
    "heap": ("Heap", "algorithm"),
    "stack": ("Stack", "algorithm"),
    "queue": ("Queue", "algorithm"),
    "array": ("Array", "algorithm"),
    "matrix": ("Matrix", "algorithm"),
    "tensor": ("Tensor", "algorithm"),
    "vector": ("Vector", "algorithm"),
    "sigmoid": ("Sigmoid", "algorithm"),
    "relu": ("ReLU", "algorithm"),
    "convolution": ("Convolution", "algorithm"),
    "बाइनरी सर्च": ("बाइनरी सर्च", "algorithm"),
    "रिकर्शन": ("रिकर्शन", "algorithm"),
    "एल्गोरिदम": ("एल्गोरिदम", "algorithm"),
    "डेटा स्ट्रक्चर": ("डेटा स्ट्रक्चर", "algorithm"),
    # CS & Math concepts
    "big o": ("Big O", "cs_math"),
    "time complexity": ("Time Complexity", "cs_math"),
    "space complexity": ("Space Complexity", "cs_math"),
    "latency": ("Latency", "cs_math"),
    "throughput": ("Throughput", "cs_math"),
    "caching": ("Caching", "cs_math"),
    "indexing": ("Indexing", "cs_math"),
    "sharding": ("Sharding", "cs_math"),
    "acid": ("ACID", "cs_math"),
    "cap theorem": ("CAP Theorem", "cs_math"),
    "http": ("HTTP", "cs_math"),
    "https": ("HTTPS", "cs_math"),
    "tcp": ("TCP", "cs_math"),
    "udp": ("UDP", "cs_math"),
    "dns": ("DNS", "cs_math"),
    "jwt": ("JWT", "cs_math"),
    "oauth": ("OAuth", "cs_math"),
    "cors": ("CORS", "cs_math"),
    "api": ("API", "cs_math"),
    "json": ("JSON", "cs_math"),
    "rest": ("REST", "cs_math"),
    "eigenvalue": ("Eigenvalue", "cs_math"),
    "eigenvector": ("Eigenvector", "cs_math"),
    "derivative": ("Derivative", "cs_math"),
    "integral": ("Integral", "cs_math"),
    "probability": ("Probability", "cs_math"),
    "entropy": ("Entropy", "cs_math"),
    "variance": ("Variance", "cs_math"),
    "loss function": ("Loss Function", "cs_math"),
    "neural network": ("Neural Network", "cs_math"),
    "neural networks": ("Neural Networks", "cs_math"),
    "multilayer perceptron": ("Multilayer Perceptron", "cs_math"),
    "perceptron": ("Perceptron", "cs_math"),
    "neuron": ("Neuron", "cs_math"),
    "neurons": ("Neurons", "cs_math"),
    "activation": ("Activation", "cs_math"),
    "weights": ("Weights", "cs_math"),
    "bias": ("Bias", "cs_math"),
    "biases": ("Biases", "cs_math"),
    "machine learning": ("Machine Learning", "cs_math"),
    "deep learning": ("Deep Learning", "cs_math"),
    "artificial intelligence": ("Artificial Intelligence", "cs_math"),
    "hidden layers": ("Hidden Layers", "cs_math"),
    "database": ("Database", "cs_math"),
    "databases": ("Databases", "cs_math"),
    "कृत्रिम बुद्धिमत्ता": ("कृत्रिम बुद्धिमत्ता", "cs_math"),
    "मशीन लर्निंग": ("मशीन लर्निंग", "cs_math"),
    "न्यूरल नेटवर्क": ("न्यूरल नेटवर्क", "cs_math"),
    "डेटाबेस": ("डेटाबेस", "cs_math"),
    "कॉम्प्लेक्सिटी": ("कॉम्प्लेक्सिटी", "cs_math"),
}

ACRONYM_RE = re.compile(r"\b([A-Z]{2,6})\b")
NON_TECH_ACRONYMS = {
    "THE", "AND", "FOR", "YOU", "ARE", "NOT", "BUT", "ALL", "CAN", "HER", "WAS",
    "ONE", "OUR", "OUT", "DAY", "HAD", "HAS", "HIS", "HOW", "MAN", "NEW", "NOW",
    "OLD", "SEE", "TWO", "WAY", "WHO", "BOY", "DID", "ITS", "LET", "PUT", "SAY",
    "SHE", "TOO", "USE", "USA", "UK", "OK", "TV", "AM", "PM", "VS", "ETC", "TED",
}

PROPER_NOUN_RE = re.compile(r"(?<=[a-z,]\s)([A-Z][a-zA-Z0-9+#.-]{2,})\b")

QUESTION_START_RE = re.compile(
    r"^\s*(?:"
    r"what\s+(?:is|are|was|were|does|do|did|makes|happens)|"
    r"why\s+(?:is|are|does|do|did|would|should|can)|"
    r"how\s+(?:does|do|did|can|could|would|to|many|much)|"
    r"when\s+(?:should|do|does|is|are)|"
    r"which\s+(?:one|is|are|method|algorithm)|"
    r"can\s+(?:we|you|this|it)|"
    r"kya\s+|kyon\s+|kyun\s+|kaise\s+|kab\s+|"
    r"क्या\s+|क्यों\s+|कैसे\s+|कब\s+"
    r")",
    re.IGNORECASE,
)

BIG_O_RE = re.compile(
    r"\bO\(\s*(?:1|n|log\s*n|n\s*log\s*n|n\s*\^?\s*2|n²|2\s*\^?\s*n|V\s*\+\s*E|E\s*log\s*V|k|m\s*\+\s*n)\s*\)",
    re.IGNORECASE,
)
PERCENT_RE = re.compile(r"\b\d+(?:\.\d+)?\s*(?:%|percent|प्रतिशत)\b", re.IGNORECASE)
EQUATION_RE = re.compile(
    r"(?:\b[a-zA-Z]\s*=\s*[-+*/()\w\d.^]+|\d+\s*[×x*÷/+-]\s*\d+\s*=\s*\d+|<=|>=|\b\d+\s*\^\s*\d+)"
)
METRIC_UNIT_RE = re.compile(
    r"\b\d[\d,]*(?:\.\d+)?\s*(?:"
    r"ms|sec|seconds|minutes|hours|hrs|fps|wpm|rpm|hz|khz|mhz|ghz|"
    r"bytes|kb|mb|gb|tb|bits|pixels|px|layers|neurons|parameters|weights|biases|"
    r"million|billion|trillion|thousand|hundred|lakh|crore|हज़ार|लाख|करोड़"
    r")\b",
    re.IGNORECASE,
)
COMPARISON_RE = re.compile(
    r"\b(?:"
    r"\d+(?:\.\d+)?\s*(?:x|times)\s+(?:faster|slower|bigger|smaller|more|less)|"
    r"faster\s+than|slower\s+than|better\s+than|worse\s+than|compared\s+to|"
    r"versus|\bvs\.?\b|से\s+तेज़|से\s+बेहतर|गुना\s+(?:तेज़|अधिक|कम)"
    r")\b",
    re.IGNORECASE,
)
YEAR_RE = re.compile(r"\b(?:19\d{2}|20[0-3]\d)\b")

DEFINITION_PATTERNS: List[Tuple[re.Pattern[str], str]] = [
    (re.compile(r"\b(?:is|are)\s+defined\s+as\b", re.IGNORECASE), "Definition"),
    (re.compile(r"\b(?:refers\s+to|stands\s+for|is\s+called|known\s+as|basically\s+means|simply\s+means)\b", re.IGNORECASE), "Concept"),
    (re.compile(r"\b(?:means\s+that|in\s+simple\s+terms|in\s+other\s+words|is\s+a\s+type\s+of)\b", re.IGNORECASE), "Explanation"),
    (re.compile(r"\b(?:rule\s+of\s+thumb|key\s+rule|golden\s+rule|remember\s+that|important\s+to\s+note|the\s+formula\s+for|formula\s+is)\b", re.IGNORECASE), "Rule / Formula"),
    (re.compile(r"\b(?:step\s+(?:1|2|3|one|two|three)|first\s+step|second\s+step)\b", re.IGNORECASE), "Step"),
    (re.compile(r"\b(?:ka\s+matlab|iska\s+matlab|matlab\s+hai|matlab\s+hota|ko\s+kehte\s+hain|ko\s+bolte\s+hain)\b", re.IGNORECASE), "Definition (Hinglish)"),
    (re.compile(r"\b(?:ka\s+formula|formula\s+hai|yaad\s+rakho|yaad\s+rakhna|pehla\s+step|rule\s+hai)\b", re.IGNORECASE), "Rule / Formula"),
    (re.compile(r"(?:का\s+मतलब|का\s+अर्थ|कहा\s+जाता\s+है|कहते\s+हैं|परिभाषा)"), "परिभाषा"),
    (re.compile(r"(?:का\s+सूत्र|का\s+फ़ॉर्मूला|याद\s+रखें|याद\s+रखना|पहला\s+चरण|नियम\s+यह\s+है)"), "नियम / सूत्र"),
]


def _compile_known_term_patterns() -> List[Tuple[re.Pattern[str], str, str]]:
    # Sort longest first so multi-word phrases ("neural networks", "binary search") match cleanly
    sorted_terms = sorted(KNOWN_TECH_TERMS.items(), key=lambda kv: len(kv[0]), reverse=True)
    compiled: List[Tuple[re.Pattern[str], str, str]] = []
    for raw_term, (display, category) in sorted_terms:
        escaped = re.escape(raw_term)
        if all(ord(c) < 128 for c in raw_term) and raw_term[-1].isalnum():
            pat = re.compile(rf"(?<![A-Za-z0-9_]){escaped}(?![A-Za-z0-9_])", re.IGNORECASE)
        else:
            pat = re.compile(escaped, re.IGNORECASE)
        compiled.append((pat, display, category))
    return compiled


COMPILED_TECH_PATTERNS = _compile_known_term_patterns()


def _extract_tech_entities(segments: Sequence[TranscriptSegment]) -> List[StudyEntityItem]:
    entity_hits: Dict[str, Dict[str, object]] = {}

    def _record(term_key: str, display: str, category: str, ts: float, known: bool) -> None:
        bucket = entity_hits.get(term_key)
        if bucket is None:
            entity_hits[term_key] = {
                "term": display,
                "category": category,
                "count": 1,
                "first_timestamp": round(ts, 2),
                "timestamps": [round(ts, 2)],
                "known": known,
            }
        else:
            bucket["count"] = int(bucket["count"]) + 1  # type: ignore[arg-type]
            ts_list: List[float] = bucket["timestamps"]  # type: ignore[assignment]
            rounded = round(ts, 2)
            if len(ts_list) < 5 and (not ts_list or abs(rounded - ts_list[-1]) >= 4.0):
                ts_list.append(rounded)

    for seg in segments:
        text = seg.text.strip()
        if not text:
            continue

        matched_spans: List[Tuple[int, int]] = []
        for pat, display, category in COMPILED_TECH_PATTERNS:
            for match in pat.finditer(text):
                span = match.span()
                # Avoid double-counting overlapping sub-terms like "neural" inside "neural network"
                if any(s <= span[0] and span[1] <= e for s, e in matched_spans):
                    continue
                matched_spans.append(span)
                _record(display.lower(), display, category, seg.start, known=True)

        # Acronym detection (e.g. GPU, LLM, SQL, BFS)
        for acr_match in ACRONYM_RE.finditer(text):
            acr = acr_match.group(1)
            if acr in NON_TECH_ACRONYMS:
                continue
            key = acr.lower()
            if key in entity_hits and entity_hits[key]["known"]:
                continue
            _record(key, acr, "cs_math", seg.start, known=False)

        # Mid-sentence proper noun detection (e.g., Kubernetes, TensorFlow, Dijkstra)
        for prop_match in PROPER_NOUN_RE.finditer(text):
            word = prop_match.group(1).strip(".,;:")
            low = word.lower()
            if low in STOPWORDS or len(word) < 3:
                continue
            if low in KNOWN_TECH_TERMS or low in entity_hits:
                continue
            _record(low, word, "concept", seg.start, known=False)

    items: List[StudyEntityItem] = []
    for entry in entity_hits.values():
        count = int(entry["count"])  # type: ignore[arg-type]
        is_known = bool(entry["known"])
        # Require >= 2 mentions for heuristic proper nouns/acronyms unless in known dictionary
        if not is_known and count < 2:
            continue
        items.append(
            StudyEntityItem(
                term=str(entry["term"]),
                category=str(entry["category"]),
                count=count,
                first_timestamp=float(entry["first_timestamp"]),  # type: ignore[arg-type]
                timestamps=list(entry["timestamps"]),  # type: ignore[arg-type]
            )
        )

    items.sort(key=lambda item: (item.count, -item.first_timestamp), reverse=True)
    return items[:20]


def analyze_study_radar(segments: Sequence[TranscriptSegment]) -> StudyRadarPayload:
    """Analyze transcript segments with zero-cost pure-Python heuristics for CS/engineering study."""
    if not segments:
        return StudyRadarPayload()

    tech_entities = _extract_tech_entities(segments)
    sentence_entries = _build_complete_sentences(segments)

    questions_raised: List[StudyRadarSentence] = []
    metrics_and_facts: List[StudyRadarSentence] = []
    definitions_and_rules: List[StudyRadarSentence] = []

    seen_q: set[str] = set()
    seen_m: set[str] = set()
    seen_d: set[str] = set()

    for _, item in sentence_entries:
        text = item.text.strip()
        if len(text) < 20:
            continue
        words = text.split()
        norm_key = text.lower()[:80]

        # 1. Questions raised by speaker
        if len(questions_raised) < 15 and norm_key not in seen_q:
            is_question = text.endswith("?") or (
                len(words) >= 5 and bool(QUESTION_START_RE.search(text))
            )
            if is_question and len(words) >= 4:
                seen_q.add(norm_key)
                questions_raised.append(
                    StudyRadarSentence(text=text, start=item.start, tag="Question")
                )

        # 2. Metrics, complexities, percentages & facts
        if len(metrics_and_facts) < 15 and norm_key not in seen_m:
            metric_tag: Optional[str] = None
            big_o = BIG_O_RE.search(text)
            if big_o:
                metric_tag = big_o.group(0)
            elif PERCENT_RE.search(text):
                metric_tag = "%"
            elif EQUATION_RE.search(text):
                metric_tag = "Formula"
            elif METRIC_UNIT_RE.search(text):
                metric_tag = "Metric"
            elif COMPARISON_RE.search(text):
                metric_tag = "Comparison"
            elif YEAR_RE.search(text) and len(words) >= 6:
                metric_tag = "Timeline"

            if metric_tag:
                seen_m.add(norm_key)
                metrics_and_facts.append(
                    StudyRadarSentence(text=text, start=item.start, tag=metric_tag)
                )

        # 3. Definitions, rules & formulas
        if len(definitions_and_rules) < 15 and norm_key not in seen_d:
            matched_tag: Optional[str] = None
            for pat, label in DEFINITION_PATTERNS:
                if pat.search(text):
                    matched_tag = label
                    break
            if matched_tag and len(words) >= 5:
                seen_d.add(norm_key)
                definitions_and_rules.append(
                    StudyRadarSentence(text=text, start=item.start, tag=matched_tag)
                )

    return StudyRadarPayload(
        tech_entities=tech_entities,
        questions_raised=questions_raised,
        metrics_and_facts=metrics_and_facts,
        definitions_and_rules=definitions_and_rules,
    )

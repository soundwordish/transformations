import json
import re
from collections import Counter
import spacy

# Load English model
nlp = spacy.load("en_core_web_sm")

# Tags already supported by your sketch_primordial.js (FUNCTION_POOLS + pos_vocab_cache.json)
SUPPORTED_TAGS = {"DET", "ADJ", "NOUN", "VERB", "ADP", "PRON", "AUX", "CCONJ", "SCONJ"}

# Path to your Hopkins corpus text file
INPUT_FILE = "H-m spacy downloadopkins.txt"
OUTPUT_FILE = "hopkins_syntax.json"

MIN_WORDS = 7
MAX_WORDS = 15
TOP_N = 50  # Set to None to keep every single structure Hopkins used

with open(INPUT_FILE, "r", encoding="utf-8") as f:
    raw_text = f.read()

# Split into clauses on major punctuation
clauses = re.split(r'[.;:!?—\n]+', raw_text)

pattern_counts = Counter()

for clause in clauses:
    clause = clause.strip()
    if not clause:
        continue

    doc = nlp(clause)
    tags = []
    valid = True

    for token in doc:
        if token.is_punct or token.is_space:
            continue
        pos = token.pos_
        # Map proper nouns to NOUN so they pull from your NOUN vocabulary
        if pos == "PROPN":
            pos = "NOUN"
        # Skip clauses with unsupported tags (like INTJ or NUM) so JS never stalls
        if pos not in SUPPORTED_TAGS:
            valid = False
            break
        tags.append(pos)

    if valid and MIN_WORDS <= len(tags) <= MAX_WORDS:
        pattern_counts[tuple(tags)] += 1

# Keep either the top N most common or all of them
selected = pattern_counts.most_common(TOP_N) if TOP_N else pattern_counts.most_common()
total_occurrences = sum(count for _, count in selected)

output_data = {
    "source": "Gerard Manley Hopkins",
    "total_clauses_analyzed": total_occurrences,
    "unique_structures": len(selected),
    "structures": [
        {
            "pos": list(pattern),
            "count": count,
            "probability": round(count / total_occurrences, 5)
        }
        for pattern, count in selected
    ]
}

with open(OUTPUT_FILE, "w", encoding="utf-8") as f:
    json.dump(output_data, f, indent=2)

print(f"Saved {len(selected)} Hopkins sentence structures to {OUTPUT_FILE}.")
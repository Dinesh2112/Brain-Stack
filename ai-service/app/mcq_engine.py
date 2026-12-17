import logging
import os
import random
import re
from pathlib import Path
from typing import List, Dict, Any, Tuple
import numpy as np
from fastembed import TextEmbedding
from sklearn.feature_extraction.text import TfidfVectorizer

logger = logging.getLogger(__name__)

DEFINITION_PATTERNS = [
    # "Amazon S3 is an object storage service..."
    re.compile(
        r"^([A-Z][A-Za-z0-9\-\.\+/]*(?:\s+[A-Z0-9][A-Za-z0-9\-\.\+/]*){0,4})\s+"
        r"(is|are|refers to|represents|provides|enables|allows)\s+([^.;]{25,160})[.;]",
    ),
    # "Serverless computing allows developers to..."
    re.compile(
        r"^([A-Za-z][A-Za-z0-9\-\s]{3,36}?)\s+(is defined as|is a|is an|refers to)\s+([^.;]{25,160})[.;]",
    ),
]

STOP_TERMS = {
    "this", "that", "these", "those", "there", "which", "where", "when", "while",
    "however", "therefore", "moreover", "addition", "example", "company", "system",
    "service", "services", "process", "method", "approach", "many", "most", "some",
    "other", "various", "several", "using", "used", "based", "including", "allows",
    "provides", "within", "between", "through", "during", "first", "second", "third",
    "time", "year", "years", "cold", "warm", "high", "low", "new", "old", "main",
    "january", "february", "march", "april", "may", "june", "july", "august",
    "september", "october", "november", "december",
    "monday", "tuesday", "wednesday", "thursday", "friday", "saturday", "sunday",
}


def _normalize_option(text: str) -> str:
    norm = re.sub(r"^(?:a|an|the)\s+", "", text.strip().lower())
    return re.sub(r"\s+", " ", norm)


class LocalMCQEngine:
    """Generates grounded MCQs, topics, and analytical explanations using ONNX embeddings + TF-IDF + NLP."""

    def __init__(self) -> None:
        self._embedder: TextEmbedding | None = None

    def _get_embedder(self) -> TextEmbedding:
        if self._embedder is None:
            cache_dir = os.getenv("FASTEMBED_CACHE_PATH") or str(
                Path(__file__).resolve().parent.parent / ".model_cache"
            )
            logger.info("Loading fastembed ONNX model (BAAI/bge-small-en-v1.5)...")
            self._embedder = TextEmbedding(
                model_name="BAAI/bge-small-en-v1.5",
                cache_dir=cache_dir,
            )
        return self._embedder

    def _embed_texts(self, texts: List[str]) -> np.ndarray:
        if not texts:
            return np.zeros((0, 384), dtype=np.float32)
        vectors = list(self._get_embedder().embed(texts))
        mat = np.array(vectors, dtype=np.float32)
        norms = np.linalg.norm(mat, axis=1, keepdims=True)
        norms[norms == 0] = 1.0
        return mat / norms

    def _split_sentences(self, text: str) -> List[str]:
        raw = re.split(r"(?<=[.!?])\s+(?=[A-Z0-9])", text)
        sentences = []
        for s in raw:
            clean = re.sub(r"\[[0-9]+\]", "", s).strip()
            clean = re.sub(r"\s+", " ", clean)
            words = clean.split()
            if 9 <= len(words) <= 42 and not clean.endswith("?"):
                sentences.append(clean)
        return sentences

    def _extract_candidate_terms(self, texts: List[str], top_k: int = 80) -> List[str]:
        candidates: List[str] = []
        seen_lower: set[str] = set()

        # 1. Extract capitalized technical terms / acronyms / proper nouns
        joined = " ".join(texts)
        for match in re.findall(
            r"\b(?:[A-Z]{2,}[A-Za-z0-9\-]*|[A-Z][a-zA-Z0-9]+(?:\s+[A-Z][a-zA-Z0-9]+){0,2})\b",
            joined,
        ):
            term = match.strip()
            low = term.lower()
            if 3 <= len(term) <= 40 and low not in STOP_TERMS and low not in seen_lower:
                seen_lower.add(low)
                candidates.append(term)

        # 2. Extract high-scoring TF-IDF unigrams & bigrams
        if len(texts) >= 1:
            try:
                vec = TfidfVectorizer(
                    stop_words="english",
                    ngram_range=(1, 2),
                    max_features=top_k,
                )
                tfidf = vec.fit_transform(texts)
                scores = np.asarray(tfidf.sum(axis=0)).ravel()
                feature_names = vec.get_feature_names_out()
                ranked_idx = np.argsort(scores)[::-1]
                for idx in ranked_idx:
                    term = str(feature_names[idx]).strip()
                    low = term.lower()
                    if 4 <= len(term) <= 35 and low not in STOP_TERMS and low not in seen_lower and not term.isdigit():
                        seen_lower.add(low)
                        candidates.append(term.title() if term.islower() and " " in term else term)
            except ValueError:
                pass

        return candidates[:top_k]

    def _infer_section_topic(self, section_topic: str, section_text: str, topic_hint: str | None) -> str:
        # Clean generic headings into specific topic names for Verdict charts
        if section_topic and section_topic.lower() not in {"core concepts", "overview", "general"}:
            return section_topic[:36]
        terms = self._extract_candidate_terms([section_text], top_k=5)
        if terms:
            return terms[0][:36]
        return (topic_hint or "Core Concepts")[:36]

    def _pick_semantic_distractors(
        self,
        answer: str,
        answer_vec: np.ndarray,
        candidate_pool: List[str],
        candidate_vecs: np.ndarray,
        count: int = 3,
        forbidden_text: str = "",
    ) -> List[str]:
        if len(candidate_pool) == 0:
            return []

        sims = candidate_vecs @ answer_vec
        ranked_indices = np.argsort(sims)[::-1]
        ans_norm = _normalize_option(answer)
        forbidden_low = forbidden_text.lower()

        distractors: List[str] = []
        used_norms = {ans_norm}

        for idx in ranked_indices:
            cand = candidate_pool[int(idx)].strip()
            cand_norm = _normalize_option(cand)
            if not cand_norm or cand_norm in used_norms:
                continue
            # Avoid substring overlaps with answer or any already-selected distractor
            if any(prev in cand_norm or cand_norm in prev for prev in used_norms):
                continue
            # Avoid terms that already appear directly inside the question stem
            if forbidden_low and re.search(rf"(?<!\w){re.escape(cand.lower())}(?!\w)", forbidden_low):
                continue
            # Keep distractor length somewhat comparable to answer
            if len(cand) > max(85, len(answer) * 3):
                continue
            used_norms.add(cand_norm)
            distractors.append(cand)
            if len(distractors) == count:
                break

        return distractors

    def _build_question_from_sentence(
        self,
        sentence: str,
        section_topic: str,
        difficulty: str,
        candidate_terms: List[str],
        candidate_vecs: np.ndarray,
        description_pool: List[str],
        description_vecs: np.ndarray,
    ) -> Dict[str, Any] | None:
        # Strategy 1: Definition / Concept-Description Question
        for pattern in DEFINITION_PATTERNS:
            m = pattern.match(sentence)
            if m:
                subject = m.group(1).strip()
                verb = m.group(2).strip()
                desc = m.group(3).strip()
                if subject.lower() in STOP_TERMS or len(subject) < 2:
                    continue

                # Alternate between asking for the concept vs asking for its description
                if len(description_pool) >= 4 and len(desc) <= 110 and random.random() < 0.45:
                    ans_vec = self._embed_texts([desc])[0]
                    distractors = self._pick_semantic_distractors(
                        desc, ans_vec, description_pool, description_vecs, count=3, forbidden_text=subject
                    )
                    if len(distractors) == 3:
                        options = distractors + [desc]
                        random.shuffle(options)
                        return {
                            "question": f"Which of the following accurately describes {subject}?",
                            "options": options,
                            "correctAnswer": desc,
                            "explanation": f"Source analysis ({section_topic}): {sentence}",
                            "difficulty": difficulty,
                            "topic": section_topic,
                        }

                ans_vec = self._embed_texts([subject])[0]
                distractors = self._pick_semantic_distractors(
                    subject, ans_vec, candidate_terms, candidate_vecs, count=3, forbidden_text=desc
                )
                if len(distractors) == 3:
                    options = distractors + [subject]
                    random.shuffle(options)
                    return {
                        "question": f"Which concept or component {verb} {desc.rstrip('.')}?",
                        "options": options,
                        "correctAnswer": subject,
                        "explanation": f"Based on {section_topic}: {sentence}",
                        "difficulty": difficulty,
                        "topic": section_topic,
                    }

        # Strategy 2: Contextual Key-Concept Cloze Question
        # Find the most specific candidate term that appears as a whole word inside this sentence
        matching_terms = [
            t for t in candidate_terms
            if re.search(rf"(?<!\w){re.escape(t)}(?!\w)", sentence) and len(t) >= 3
        ]
        if not matching_terms:
            return None

        # Prefer longer / multi-word / capitalized technical terms
        matching_terms.sort(key=lambda t: (t[0].isupper(), len(t)), reverse=True)
        target = matching_terms[0]

        blanked = re.sub(
            rf"(?<!\w){re.escape(target)}(?!\w)",
            "______",
            sentence,
            count=1,
        )
        if blanked == sentence:
            return None

        ans_vec = self._embed_texts([target])[0]
        distractors = self._pick_semantic_distractors(
            target, ans_vec, candidate_terms, candidate_vecs, count=3, forbidden_text=blanked
        )
        if len(distractors) < 3:
            return None

        options = distractors + [target]
        random.shuffle(options)

        return {
            "question": f"In the context of {section_topic}, which term correctly completes the statement: \"{blanked}\"",
            "options": options,
            "correctAnswer": target,
            "explanation": f"Verified from {section_topic}: {sentence}",
            "difficulty": difficulty,
            "topic": section_topic,
        }

    def generate_mcqs(
        self,
        sections: List[Dict[str, str]],
        count: int = 5,
        difficulty: str = "MEDIUM",
        topic_hint: str | None = None,
    ) -> List[Dict[str, Any]]:
        if not sections:
            return []

        all_texts = [s["text"] for s in sections if s.get("text")]
        candidate_terms = self._extract_candidate_terms(all_texts, top_k=90)
        if len(candidate_terms) < 4:
            return []

        candidate_vecs = self._embed_texts(candidate_terms)

        # Collect sentence items with resolved sub-topic labels
        sentence_items: List[Tuple[str, str]] = []
        description_pool: List[str] = []

        for sec in sections:
            sec_topic = self._infer_section_topic(sec.get("topic", ""), sec["text"], topic_hint)
            sents = self._split_sentences(sec["text"])
            for s in sents:
                sentence_items.append((sec_topic, s))
                for pattern in DEFINITION_PATTERNS:
                    m = pattern.match(s)
                    if m:
                        desc = m.group(3).strip()
                        if 25 <= len(desc) <= 110:
                            description_pool.append(desc)

        if not sentence_items:
            return []

        # Rank sentences by semantic relevance to the topic/corpus centroid
        sent_texts = [item[1] for item in sentence_items]
        sent_vecs = self._embed_texts(sent_texts)

        if topic_hint:
            query_vec = self._embed_texts([f"{topic_hint} key concepts architecture features"])[0]
        else:
            centroid = np.mean(sent_vecs, axis=0)
            norm = np.linalg.norm(centroid)
            query_vec = centroid / (norm if norm > 0 else 1.0)

        relevance_scores = sent_vecs @ query_vec
        ranked_order = np.argsort(relevance_scores)[::-1]

        # Adjust sentence selection window by requested difficulty
        total_sents = len(ranked_order)
        if difficulty == "EASY":
            ordered_indices = ranked_order[: max(total_sents, count * 3)]
        elif difficulty == "HARD" and total_sents > count * 2:
            # Mix deeper technical sentences with top ones
            ordered_indices = np.concatenate([ranked_order[total_sents // 4 :], ranked_order[: total_sents // 4]])
        else:
            ordered_indices = ranked_order

        description_pool = list(dict.fromkeys(description_pool))
        description_vecs = self._embed_texts(description_pool) if description_pool else np.zeros((0, 384), dtype=np.float32)

        mcqs: List[Dict[str, Any]] = []
        used_answers: set[str] = set()
        used_questions: set[str] = set()

        for idx in ordered_indices:
            if len(mcqs) >= count:
                break
            sec_topic, sentence = sentence_items[int(idx)]
            mcq = self._build_question_from_sentence(
                sentence=sentence,
                section_topic=sec_topic,
                difficulty=difficulty,
                candidate_terms=candidate_terms,
                candidate_vecs=candidate_vecs,
                description_pool=description_pool,
                description_vecs=description_vecs,
            )
            if not mcq:
                continue

            ans_key = mcq["correctAnswer"].lower()
            q_key = mcq["question"].lower()
            if ans_key in used_answers or q_key in used_questions:
                continue

            used_answers.add(ans_key)
            used_questions.add(q_key)
            mcqs.append(mcq)

        return mcqs


mcq_engine = LocalMCQEngine()

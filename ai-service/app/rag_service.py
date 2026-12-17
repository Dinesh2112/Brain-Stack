import logging
import re
from typing import List, Dict
import httpx

logger = logging.getLogger(__name__)

WIKIPEDIA_API = "https://en.wikipedia.org/w/api.php"
HEADERS = {
    "User-Agent": "BrainStackAI/1.0 (https://github.com/Dinesh2112/Brain-Stack)"
}


class RAGService:
    """Retrieves structured factual context from Wikipedia for topic prompts or parses document sections."""

    async def retrieve_topic_sections(self, topic: str, max_articles: int = 3) -> List[Dict[str, str]]:
        clean_topic = topic.strip()
        if not clean_topic:
            return []

        try:
            async with httpx.AsyncClient(timeout=12.0, headers=HEADERS) as client:
                search_resp = await client.get(
                    WIKIPEDIA_API,
                    params={
                        "action": "query",
                        "list": "search",
                        "srsearch": clean_topic,
                        "srlimit": max_articles + 4,
                        "format": "json",
                    },
                )
                search_resp.raise_for_status()
                search_hits = search_resp.json().get("query", {}).get("search", [])
                if not search_hits:
                    return []

                # Skip disambiguation pages and select top relevant titles
                titles = [
                    hit["title"]
                    for hit in search_hits
                    if hit.get("title")
                    and "disambiguation" not in hit["title"].lower()
                    and "may refer to:" not in (hit.get("snippet") or "").lower()
                ][:max_articles]
                if not titles:
                    return []

                extract_resp = await client.get(
                    WIKIPEDIA_API,
                    params={
                        "action": "query",
                        "prop": "extracts",
                        "explaintext": 1,
                        "titles": "|".join(titles),
                        "format": "json",
                    },
                )
                extract_resp.raise_for_status()
                pages = extract_resp.json().get("query", {}).get("pages", {})

                sections: List[Dict[str, str]] = []
                # Preserve search ranking order where possible
                title_to_page = {
                    p.get("title"): p for p in pages.values() if p.get("title")
                }
                for title in titles:
                    page = title_to_page.get(title)
                    if not page:
                        continue
                    extract = page.get("extract") or ""
                    if not extract or "may refer to:" in extract[:250].lower():
                        continue
                    sections.extend(self._split_wiki_sections(title, extract))

                return sections
        except Exception as exc:
            logger.warning("Wikipedia RAG retrieval failed for '%s': %s", clean_topic, exc)
            return []

    def _split_wiki_sections(self, article_title: str, raw_text: str) -> List[Dict[str, str]]:
        # Skip boilerplate tail sections
        ignored = {
            "see also",
            "references",
            "external links",
            "further reading",
            "notes",
            "bibliography",
        }
        parts = re.split(r"\n(={2,3}\s*[^=\n]+\s*={2,3})\n", raw_text)
        sections: List[Dict[str, str]] = []

        intro = re.sub(r"\s+", " ", parts[0]).strip()
        if len(intro) >= 120:
            sections.append({"topic": f"{article_title} Overview", "text": intro})

        for idx in range(1, len(parts), 2):
            heading = parts[idx].strip("= \t").strip()
            body = parts[idx + 1] if idx + 1 < len(parts) else ""
            body = re.sub(r"\s+", " ", body).strip()
            if heading.lower() in ignored or len(body) < 120:
                continue
            sections.append({"topic": heading[:40], "text": body})

        return sections

    def split_document_sections(self, text: str, default_topic: str = "Core Concepts") -> List[Dict[str, str]]:
        cleaned = re.sub(r"\r\n?", "\n", text).strip()
        paragraphs = [re.sub(r"\s+", " ", p).strip() for p in re.split(r"\n{2,}", cleaned) if len(p.strip()) >= 80]
        if not paragraphs:
            single = re.sub(r"\s+", " ", cleaned).strip()
            return [{"topic": default_topic, "text": single}] if single else []

        # Group paragraphs into balanced sections
        sections: List[Dict[str, str]] = []
        chunk_size = max(1, (len(paragraphs) + 3) // 4)
        for i in range(0, len(paragraphs), chunk_size):
            chunk_text = " ".join(paragraphs[i : i + chunk_size])
            sections.append({"topic": default_topic, "text": chunk_text})
        return sections


rag_service = RAGService()

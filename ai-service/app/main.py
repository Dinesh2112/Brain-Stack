import logging
from typing import Optional
from fastapi import FastAPI, File, HTTPException, UploadFile
from pydantic import BaseModel, Field

from app.ocr_service import ocr_service
from app.rag_service import rag_service
from app.mcq_engine import mcq_engine

logging.basicConfig(level=logging.INFO)
logger = logging.getLogger(__name__)

app = FastAPI(
    title="BrainStack.AI Local Inference & OCR Engine",
    description="Hybrid PyMuPDF + PaddleOCR (ONNX) PDF parser and Wikipedia RAG + Transformer Embeddings MCQ fallback engine.",
    version="1.0.0",
)


class GenerateRequest(BaseModel):
    content: str = ""
    topic_hint: Optional[str] = None
    count: int = Field(default=5, ge=1, le=50)
    difficulty: str = "MEDIUM"


@app.get("/")
@app.get("/health")
def health():
    return {
        "name": "BrainStack.AI Local Engine",
        "status": "operational",
        "ocr": "PyMuPDF + PaddleOCR (PP-OCRv4 ONNX)",
        "embeddings": "BAAI/bge-small-en-v1.5 (ONNX)",
    }


@app.post("/parse-pdf")
async def parse_pdf(file: UploadFile = File(...)):
    pdf_bytes = await file.read()
    if not pdf_bytes:
        raise HTTPException(status_code=400, detail="Empty PDF file uploaded.")

    try:
        result = ocr_service.parse_pdf(pdf_bytes)
        if not result["text"]:
            raise HTTPException(status_code=422, detail="No readable text found in PDF even after OCR.")
        return {"success": True, **result}
    except HTTPException:
        raise
    except Exception as exc:
        logger.exception("PDF OCR failed")
        raise HTTPException(status_code=500, detail=f"PDF parsing failed: {exc}")


@app.post("/generate-mcqs")
async def generate_mcqs(req: GenerateRequest):
    difficulty = req.difficulty.upper()
    if difficulty not in {"EASY", "MEDIUM", "HARD"}:
        difficulty = "MEDIUM"

    sections = []
    source_mode = "document"

    # If a short topic prompt was provided (e.g., "AWS"), retrieve factual knowledge via Wikipedia RAG
    if req.topic_hint and len(req.topic_hint.strip()) > 0:
        source_mode = "wikipedia_rag"
        sections = await rag_service.retrieve_topic_sections(req.topic_hint.strip(), max_articles=3)

    # Fall back to provided content text (PDF/URL/custom content)
    if not sections and req.content.strip():
        source_mode = "document_nlp"
        sections = rag_service.split_document_sections(
            req.content,
            default_topic=(req.topic_hint or "Core Concepts"),
        )

    if not sections:
        raise HTTPException(status_code=422, detail="Could not retrieve enough factual content to generate MCQs.")

    mcqs = mcq_engine.generate_mcqs(
        sections=sections,
        count=req.count,
        difficulty=difficulty,
        topic_hint=req.topic_hint,
    )

    if not mcqs:
        raise HTTPException(status_code=422, detail="Local AI engine could not extract enough distinct questions.")

    return {
        "success": True,
        "engine": source_mode,
        "count": len(mcqs),
        "mcqs": mcqs,
    }

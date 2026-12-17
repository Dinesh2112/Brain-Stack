# BrainStack.AI — Local AI & OCR Microservice (`ai-service`)

A lightweight Python FastAPI microservice that handles:
1. **Hybrid PDF Parsing (`PyMuPDF` + `PaddleOCR PP-OCRv4 ONNX`)**: Extracts selectable text natively with `PyMuPDF`, and automatically runs PaddleOCR via ONNX Runtime on scanned/image-only pages.
2. **Offline Topic & Document MCQ Fallback (`Wikipedia RAG` + `BAAI/bge-small-en-v1.5` Embeddings + `TF-IDF`)**:
   - When all cloud LLMs (Gemini, OpenAI, Groq) fail or hit rate limits:
   - **Topic Mode (e.g., `"AWS"`)**: Retrieves factual article sections via Wikipedia RAG and derives sub-topic tags + analytical explanations.
   - **Document / URL Mode**: Extracts key terms with TF-IDF + NLP patterns, scores sentence relevance using transformer embeddings, and selects semantically close distractors via **cosine similarity**.

---

## Local Development

```bash
cd ai-service
.venv\Scripts\python.exe -m uvicorn app.main:app --host 127.0.0.1 --port 7860 --reload
```

In `backend/.env` (optional locally, since `http://127.0.0.1:7860` is the default):
```env
AI_SERVICE_URL="http://127.0.0.1:7860"
```

---

## Free Cloud Deployment (Hugging Face Spaces)

1. Create a new **Docker Space** on Hugging Face Spaces (free 16GB RAM CPU).
2. Upload the `ai-service/` directory (the `Dockerfile` exposes port `7860` and pre-caches `BAAI/bge-small-en-v1.5`).
3. Set `AI_SERVICE_URL="https://<your-space>.hf.space"` in your Vercel backend environment variables.

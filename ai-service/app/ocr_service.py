import io
import logging
from typing import Dict, Any, List
import pymupdf
import numpy as np
from PIL import Image
from rapidocr_onnxruntime import RapidOCR

logger = logging.getLogger(__name__)


class HybridOCRService:
    """Extracts text from PDFs using native PyMuPDF first and PaddleOCR (ONNX) for scanned pages."""

    def __init__(self) -> None:
        self._ocr_engine: RapidOCR | None = None

    def _get_ocr(self) -> RapidOCR:
        if self._ocr_engine is None:
            logger.info("Initializing RapidOCR (PaddleOCR PP-OCRv4 ONNX) engine...")
            self._ocr_engine = RapidOCR()
        return self._ocr_engine

    def parse_pdf(self, pdf_bytes: bytes, max_pages: int = 15) -> Dict[str, Any]:
        doc = pymupdf.open(stream=pdf_bytes, filetype="pdf")
        total_pages = len(doc)
        pages_to_read = min(total_pages, max_pages)

        extracted_pages: List[str] = []
        ocr_pages = 0
        native_pages = 0

        try:
            for page_idx in range(pages_to_read):
                page = doc.load_page(page_idx)
                native_text = (page.get_text("text") or "").strip()

                # Use native extraction when meaningful text exists on the page
                if len(native_text) >= 40:
                    extracted_pages.append(native_text)
                    native_pages += 1
                    continue

                # Fall back to PaddleOCR (PP-OCRv4 ONNX) for scanned/image-only pages
                pix = page.get_pixmap(matrix=pymupdf.Matrix(2.0, 2.0), alpha=False)
                img = Image.open(io.BytesIO(pix.tobytes("png"))).convert("RGB")
                img_np = np.array(img)

                ocr_result, _ = self._get_ocr()(img_np)
                del pix, img, img_np
                if ocr_result:
                    lines = [
                        item[1].strip()
                        for item in ocr_result
                        if len(item) >= 3 and item[1] and float(item[2]) >= 0.45
                    ]
                    page_text = " ".join(lines).strip()
                    if page_text:
                        extracted_pages.append(page_text)
                ocr_pages += 1
        finally:
            doc.close()

        full_text = "\n\n".join(extracted_pages).strip()
        if ocr_pages > 0 and native_pages > 0:
            mode = "hybrid_pymupdf_paddleocr"
        elif ocr_pages > 0:
            mode = "paddleocr_onnx"
        else:
            mode = "pymupdf_native"

        return {
            "text": full_text,
            "total_pages": total_pages,
            "pages_processed": pages_to_read,
            "native_pages": native_pages,
            "ocr_pages": ocr_pages,
            "extraction_mode": mode,
        }


ocr_service = HybridOCRService()

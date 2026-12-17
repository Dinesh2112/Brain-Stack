"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.localAIService = exports.LocalAIService = void 0;
const axios_1 = __importDefault(require("axios"));
const AI_SERVICE_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:7860').replace(/\/+$/, '');
class LocalAIService {
    async parsePDF(buffer) {
        const formData = new FormData();
        const blob = new Blob([new Uint8Array(buffer)], { type: 'application/pdf' });
        formData.append('file', blob, 'document.pdf');
        const response = await axios_1.default.post(`${AI_SERVICE_URL}/parse-pdf`, formData, {
            timeout: 45000,
        });
        if (response.data?.success && typeof response.data.text === 'string' && response.data.text.trim()) {
            console.log(`[AI-SERVICE] PDF extracted via ${response.data.extraction_mode} (${response.data.pages_processed} pages, ${response.data.ocr_pages} OCR)`);
            return response.data.text;
        }
        throw new Error('AI service returned empty PDF text');
    }
    async generateMCQs(content, count = 5, difficulty = 'MEDIUM', topicHint) {
        const response = await axios_1.default.post(`${AI_SERVICE_URL}/generate-mcqs`, {
            content,
            topic_hint: topicHint || null,
            count,
            difficulty,
        }, {
            timeout: 30000,
        });
        if (response.data?.success && Array.isArray(response.data.mcqs) && response.data.mcqs.length > 0) {
            console.log(`[AI-SERVICE] Local AI (${response.data.engine}) generated ${response.data.mcqs.length} MCQs`);
            return response.data.mcqs;
        }
        throw new Error('AI service did not return valid MCQs');
    }
}
exports.LocalAIService = LocalAIService;
exports.localAIService = new LocalAIService();
//# sourceMappingURL=local-ai.service.js.map
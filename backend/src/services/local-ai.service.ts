import axios from 'axios';
import { MCQ } from './gemini.service';

const AI_SERVICE_URL = (process.env.AI_SERVICE_URL || 'http://127.0.0.1:7860').replace(/\/+$/, '');

export class LocalAIService {
    async parsePDF(buffer: Buffer): Promise<string> {
        const formData = new FormData();
        const blob = new Blob([new Uint8Array(buffer)], { type: 'application/pdf' });
        formData.append('file', blob, 'document.pdf');

        const response = await axios.post(`${AI_SERVICE_URL}/parse-pdf`, formData, {
            timeout: 45000,
        });

        if (response.data?.success && typeof response.data.text === 'string' && response.data.text.trim()) {
            console.log(
                `[AI-SERVICE] PDF extracted via ${response.data.extraction_mode} (${response.data.pages_processed} pages, ${response.data.ocr_pages} OCR)`
            );
            return response.data.text;
        }

        throw new Error('AI service returned empty PDF text');
    }

    async generateMCQs(
        content: string,
        count: number = 5,
        difficulty: string = 'MEDIUM',
        topicHint?: string
    ): Promise<MCQ[]> {
        const response = await axios.post(
            `${AI_SERVICE_URL}/generate-mcqs`,
            {
                content,
                topic_hint: topicHint || null,
                count,
                difficulty,
            },
            {
                timeout: 30000,
            }
        );

        if (response.data?.success && Array.isArray(response.data.mcqs) && response.data.mcqs.length > 0) {
            console.log(
                `[AI-SERVICE] Local AI (${response.data.engine}) generated ${response.data.mcqs.length} MCQs`
            );
            return response.data.mcqs;
        }

        throw new Error('AI service did not return valid MCQs');
    }
}

export const localAIService = new LocalAIService();

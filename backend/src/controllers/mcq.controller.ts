import { Request, Response } from 'express';
import { z } from 'zod';
import { parserService } from '../services/parser.service';
import { generatorService } from '../services/generator.service';

const difficultySchema = z.enum(['EASY', 'MEDIUM', 'HARD']).default('MEDIUM');
const countSchema = z.coerce.number().int().min(1).max(50).default(5);

const topicRequestSchema = z.object({
    topic: z.string().trim().min(1, 'Topic is required').max(200),
    difficulty: difficultySchema,
    count: countSchema,
});

const urlRequestSchema = z.object({
    url: z.string().trim().url('Valid URL is required').refine(
        (val) => val.startsWith('http://') || val.startsWith('https://'),
        'URL must use http or https'
    ),
    difficulty: difficultySchema,
    count: countSchema,
});

const fileOptionsSchema = z.object({
    difficulty: difficultySchema,
    count: countSchema,
});

export class MCQController {
    async generateFromTopic(req: Request, res: Response) {
        const parsed = topicRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Topic is required'
            });
        }
        const { topic, difficulty, count } = parsed.data;

        try {
            const content = `The topic is ${topic}. Please generate accurate and high-quality MCQs covering key concepts, definitions, and applications related to this topic.`;
            const mcqs = await generatorService.generateMCQs(content, count, difficulty, topic);
            res.json({ success: true, mcqs });
        } catch (error: any) {
            res.status(500).json({ success: false, error: error.message });
        }
    }

    async generateFromURL(req: Request, res: Response) {
        const parsed = urlRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Valid URL is required'
            });
        }
        const { url, difficulty, count } = parsed.data;

        try {
            const content = await parserService.parseWebsite(url);
            const mcqs = await generatorService.generateMCQs(content, count, difficulty);
            res.json({ success: true, mcqs });
        } catch (error: any) {
            res.status(500).json({ success: false, error: error.message });
        }
    }

    async generateFromFile(req: Request, res: Response) {
        const parsed = fileOptionsSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Invalid file generation options'
            });
        }
        const { difficulty, count } = parsed.data;
        const file = req.file;
        if (!file) return res.status(400).json({ success: false, error: "No file uploaded" });

        try {
            let content = "";
            if (file.mimetype === 'application/pdf') {
                content = await parserService.parsePDF(file.buffer);
            } else if (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || file.mimetype === 'application/msword') {
                content = await parserService.parseWord(file.buffer);
            } else {
                return res.status(400).json({ success: false, error: `Unsupported file type: ${file.mimetype}` });
            }

            // Check content length to avoid token limits (advanced chunking will follow)
            if (content.length > 30000) {
                content = content.substring(0, 30000); // Temporary limit for basic version
            }

            const mcqs = await generatorService.generateMCQs(content, count, difficulty);
            res.json({ success: true, mcqs });
        } catch (error: any) {
            console.error("Controller Error:", error);
            res.status(500).json({ success: false, error: error.message });
        }
    }
}

export const mcqController = new MCQController();

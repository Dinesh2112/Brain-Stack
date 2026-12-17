"use strict";
Object.defineProperty(exports, "__esModule", { value: true });
exports.mcqController = exports.MCQController = void 0;
const zod_1 = require("zod");
const parser_service_1 = require("../services/parser.service");
const generator_service_1 = require("../services/generator.service");
const difficultySchema = zod_1.z.enum(['EASY', 'MEDIUM', 'HARD']).default('MEDIUM');
const countSchema = zod_1.z.coerce.number().int().min(1).max(50).default(5);
const topicRequestSchema = zod_1.z.object({
    topic: zod_1.z.string().trim().min(1, 'Topic is required').max(200),
    difficulty: difficultySchema,
    count: countSchema,
});
const urlRequestSchema = zod_1.z.object({
    url: zod_1.z.string().trim().url('Valid URL is required').refine((val) => val.startsWith('http://') || val.startsWith('https://'), 'URL must use http or https'),
    difficulty: difficultySchema,
    count: countSchema,
});
const fileOptionsSchema = zod_1.z.object({
    difficulty: difficultySchema,
    count: countSchema,
});
class MCQController {
    async generateFromTopic(req, res) {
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
            const mcqs = await generator_service_1.generatorService.generateMCQs(content, count, difficulty, topic);
            res.json({ success: true, mcqs });
        }
        catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    }
    async generateFromURL(req, res) {
        const parsed = urlRequestSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Valid URL is required'
            });
        }
        const { url, difficulty, count } = parsed.data;
        try {
            const content = await parser_service_1.parserService.parseWebsite(url);
            const mcqs = await generator_service_1.generatorService.generateMCQs(content, count, difficulty);
            res.json({ success: true, mcqs });
        }
        catch (error) {
            res.status(500).json({ success: false, error: error.message });
        }
    }
    async generateFromFile(req, res) {
        const parsed = fileOptionsSchema.safeParse(req.body);
        if (!parsed.success) {
            return res.status(400).json({
                success: false,
                error: parsed.error.issues[0]?.message || 'Invalid file generation options'
            });
        }
        const { difficulty, count } = parsed.data;
        const file = req.file;
        if (!file)
            return res.status(400).json({ success: false, error: "No file uploaded" });
        try {
            let content = "";
            if (file.mimetype === 'application/pdf') {
                content = await parser_service_1.parserService.parsePDF(file.buffer);
            }
            else if (file.mimetype === 'application/vnd.openxmlformats-officedocument.wordprocessingml.document' || file.mimetype === 'application/msword') {
                content = await parser_service_1.parserService.parseWord(file.buffer);
            }
            else {
                return res.status(400).json({ success: false, error: `Unsupported file type: ${file.mimetype}` });
            }
            // Check content length to avoid token limits (advanced chunking will follow)
            if (content.length > 30000) {
                content = content.substring(0, 30000); // Temporary limit for basic version
            }
            const mcqs = await generator_service_1.generatorService.generateMCQs(content, count, difficulty);
            res.json({ success: true, mcqs });
        }
        catch (error) {
            console.error("Controller Error:", error);
            res.status(500).json({ success: false, error: error.message });
        }
    }
}
exports.MCQController = MCQController;
exports.mcqController = new MCQController();
//# sourceMappingURL=mcq.controller.js.map
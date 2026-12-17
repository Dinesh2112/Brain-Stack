"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.generatorService = exports.GeneratorService = void 0;
const gemini_service_1 = require("./gemini.service");
const openai_service_1 = require("./openai.service");
const groq_service_1 = require("./groq.service");
const local_ai_service_1 = require("./local-ai.service");
const mock_service_1 = require("./mock.service");
const prisma_service_1 = __importDefault(require("./prisma.service"));
const crypto_1 = __importDefault(require("crypto"));
class GeneratorService {
    generateCacheKey(content, difficulty) {
        // Use SHA-256 for a stable, unique key based on content and difficulty
        const hash = crypto_1.default.createHash('sha256').update(content + difficulty).digest('hex');
        return hash;
    }
    async generateMCQs(content, count = 5, difficulty = "MEDIUM", topicHint) {
        const cacheKey = this.generateCacheKey(content, difficulty);
        // --- LAYER 0: PERSISTENT CACHE (Speed & Cost Optimization) ---
        try {
            const cachedResult = await prisma_service_1.default.cache.findUnique({
                where: { key: cacheKey }
            });
            if (cachedResult && Array.isArray(cachedResult.questions) && cachedResult.questions.length >= count) {
                console.log(`[GENERATOR] Cache Hit: Returning ${count} stored questions for ${cacheKey.substring(0, 8)}`);
                const allQs = cachedResult.questions;
                return allQs.slice(0, count);
            }
        }
        catch (cacheErr) {
            console.warn("[GENERATOR] Cache read failed, proceeding to live AI...");
        }
        console.log(`[GENERATOR] Initializing Neural Cascade for: ${content.substring(0, 30)}...`);
        // --- NEURAL CASCADE (Provider Failover Strategy) ---
        // Strategy 1: Gemini (Primary - High Context/Reasoning)
        try {
            console.log("[GENERATOR] Attempting Strategy 1: Google Gemini...");
            const mcqs = await gemini_service_1.geminiService.generateMCQs(content, count, difficulty);
            if (mcqs?.length > 0)
                return await this.persistAndReturn(cacheKey, difficulty, mcqs);
        }
        catch (e) {
            console.error(`[GENERATOR] Strategy 1 (Gemini) Failed: ${e.message}`);
        }
        // Strategy 2: OpenAI (Secondary - High Reliability)
        try {
            console.log("[GENERATOR] Attempting Strategy 2: OpenAI GPT...");
            const mcqs = await openai_service_1.openAIService.generateMCQs(content, count, difficulty);
            if (mcqs?.length > 0)
                return await this.persistAndReturn(cacheKey, difficulty, mcqs);
        }
        catch (e) {
            console.error(`[GENERATOR] Strategy 2 (OpenAI) Failed: ${e.message}`);
        }
        // Strategy 3: Groq (Tertiary - Fast Fallback)
        try {
            console.log("[GENERATOR] Attempting Strategy 3: Groq Llama...");
            const mcqs = await groq_service_1.groqService.generateMCQs(content, count, difficulty);
            if (mcqs?.length > 0)
                return await this.persistAndReturn(cacheKey, difficulty, mcqs);
        }
        catch (e) {
            console.error(`[GENERATOR] Strategy 3 (Groq) Failed: ${e.message}`);
        }
        // Strategy 4: Local Python AI Service (Wikipedia RAG + ONNX Embeddings + NLP)
        try {
            console.log("[GENERATOR] Attempting Strategy 4: Local AI Microservice (RAG + Embeddings)...");
            const mcqs = await local_ai_service_1.localAIService.generateMCQs(content, count, difficulty, topicHint);
            if (mcqs?.length > 0)
                return await this.persistAndReturn(cacheKey, difficulty, mcqs);
        }
        catch (e) {
            console.error(`[GENERATOR] Strategy 4 (Local AI) Failed: ${e.message}`);
        }
        // --- LAYER INFINITY: GLOBAL FAILSAFE (Mock Backup) ---
        console.warn("[GENERATOR] CRITICAL: All AI Neural Paths Exhausted. Deploying Mock Engine.");
        return await mock_service_1.mockService.getMockMCQs(count);
    }
    async persistAndReturn(key, difficulty, mcqs) {
        try {
            await prisma_service_1.default.cache.upsert({
                where: { key },
                update: { questions: mcqs },
                create: {
                    key,
                    difficulty,
                    questions: mcqs
                }
            });
            console.log(`[GENERATOR] Persistence Successful: Cached ${mcqs.length} questions.`);
        }
        catch (err) {
            console.warn("[GENERATOR] Persistence Failed: Questions served but not cached.");
        }
        return mcqs;
    }
}
exports.GeneratorService = GeneratorService;
exports.generatorService = new GeneratorService();
//# sourceMappingURL=generator.service.js.map
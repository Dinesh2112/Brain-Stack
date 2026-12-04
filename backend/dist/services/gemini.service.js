"use strict";
var __importDefault = (this && this.__importDefault) || function (mod) {
    return (mod && mod.__esModule) ? mod : { "default": mod };
};
Object.defineProperty(exports, "__esModule", { value: true });
exports.geminiService = exports.GeminiService = void 0;
const generative_ai_1 = require("@google/generative-ai");
const dotenv_1 = __importDefault(require("dotenv"));
dotenv_1.default.config();
const genAI = new generative_ai_1.GoogleGenerativeAI(process.env.GEMINI_API_KEY || "");
const PRIMARY_MODEL = "gemini-2.5-flash";
const FALLBACK_MODEL = "gemini-2.0-flash";
class GeminiService {
    model;
    getModel(useFallback = false) {
        const apiKey = process.env.GEMINI_API_KEY;
        if (!apiKey) {
            console.error("[GEMINI] CRITICAL: GEMINI_API_KEY is missing from environment.");
            throw new Error("AI Service configuration missing.");
        }
        const modelName = useFallback ? FALLBACK_MODEL : PRIMARY_MODEL;
        this.model = genAI.getGenerativeModel({ model: modelName });
        console.log(`[GEMINI] Service initialized with model: ${modelName}`);
        return this.model;
    }
    constructor() {
        // Model initialized lazily when needed
    }
    chunkContent(content, maxLen = 20000) {
        if (content.length <= maxLen)
            return content;
        const third = Math.floor(maxLen / 3);
        const start = content.substring(0, third);
        const mid = content.substring(content.length / 2 - third / 2, content.length / 2 + third / 2);
        const end = content.substring(content.length - third);
        return `${start}\n...[truncated]...\n${mid}\n...[truncated]...\n${end}`;
    }
    async generateMCQs(content, count = 5, difficulty = "MEDIUM", retryCount = 2) {
        // Use the current model or initialize it
        const useFallback = retryCount === 0;
        const currentModel = this.model || this.getModel(useFallback);
        console.log(`[GEMINI] Generating MCQs with model: ${useFallback ? FALLBACK_MODEL : PRIMARY_MODEL}...`);
        const processedContent = this.chunkContent(content);
        const prompt = `
      You are an expert educational AI specialized in ${difficulty} level assessments. 
      Generate exactly ${count} high-quality Multiple Choice Questions (MCQs) in JSON format from the following content.
      
      Content:
      ${processedContent}
      
      Requirements:
      1. Difficulty: ${difficulty}
      2. Smart Distractors: Options must be plausible and target common misconceptions.
      3. Focus on: Extracting the most critical concepts, definitions, and logic.
      4. Format: Valid JSON array of objects.
      
      JSON Structure:
      [
        {
          "question": "...",
          "options": ["...", "...", "...", "..."],
          "correctAnswer": "The exact string from options",
          "explanation": "Briefly explain the concept and why the other options are wrong.",
          "difficulty": "${difficulty}",
          "topic": "Specific sub-topic or concept name"
        }
      ]
    `;
        try {
            const result = await currentModel.generateContent(prompt);
            const response = await result.response;
            const text = response.text();
            const jsonMatch = text.match(/\[.*\]/s);
            if (!jsonMatch) {
                throw new Error("Invalid response format from AI");
            }
            return JSON.parse(jsonMatch[0]);
        }
        catch (error) {
            // Handle 404 by switching model
            if (error.status === 404 || error.message.includes("404") || error.message.includes("not found")) {
                console.warn(`[GEMINI] Model ${PRIMARY_MODEL} not found. Retrying with fallback...`);
                this.model = this.getModel(true); // Switch to fallback
                if (retryCount > 0) {
                    return this.generateMCQs(content, count, difficulty, retryCount - 1);
                }
            }
            // Retry logic for 503 / Service Unavailable
            if (retryCount > 0 && (error.message.includes("503") || error.message.includes("Service Unavailable") || error.message.includes("overloaded"))) {
                console.warn(`[GEMINI] Service busy, retrying... (${retryCount} retries left)`);
                await new Promise(resolve => setTimeout(resolve, 2000));
                return this.generateMCQs(content, count, difficulty, retryCount - 1);
            }
            console.error("Gemini Error Details:", error);
            throw new Error(`Failed to generate MCQs: ${error.message}`);
        }
    }
}
exports.GeminiService = GeminiService;
exports.geminiService = new GeminiService();
//# sourceMappingURL=gemini.service.js.map
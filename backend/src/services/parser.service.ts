import PDFParser from 'pdf2json';
import mammoth from 'mammoth';
import axios from 'axios';
import * as cheerio from 'cheerio';
import { localAIService } from './local-ai.service';

export class ParserService {
    private safeDecode(token: string): string {
        try {
            return decodeURIComponent(token);
        } catch {
            return token;
        }
    }

    async parsePDF(buffer: Buffer): Promise<string> {
        // Prefer Hybrid PyMuPDF + PaddleOCR service when available (supports scanned PDFs)
        try {
            const aiText = await localAIService.parsePDF(buffer);
            if (aiText.trim().length > 0) {
                return aiText;
            }
        } catch (err: any) {
            console.warn(`[PARSER] AI OCR service unavailable (${err?.message}), falling back to pdf2json...`);
        }

        return new Promise((resolve, reject) => {
            const pdfParser = new PDFParser();

            pdfParser.on("pdfParser_dataError", (errData: any) =>
                reject(new Error(errData?.parserError || "Failed to parse PDF"))
            );
            pdfParser.on("pdfParser_dataReady", (pdfData: any) => {
                const pages = pdfData?.formImage?.Pages || pdfData?.Pages || [];
                const text = pages
                    .map((page: any) =>
                        (page?.Texts || [])
                            .map((textObj: any) =>
                                (textObj?.R || [])
                                    .map((run: any) => this.safeDecode(run?.T || ""))
                                    .join("")
                            )
                            .join(" ")
                    )
                    .join("\n")
                    .trim();

                if (!text) {
                    reject(new Error("No readable text found in PDF."));
                    return;
                }
                resolve(text);
            });

            pdfParser.parseBuffer(buffer);
        });
    }

    async parseWord(buffer: Buffer): Promise<string> {
        const data = await mammoth.extractRawText({ buffer });
        const text = (data.value || "").trim();
        if (!text) {
            throw new Error("No readable text found in document.");
        }
        return text;
    }

    async parseWebsite(url: string): Promise<string> {
        const { data } = await axios.get(url, {
            timeout: 15000,
            headers: {
                "User-Agent": "Mozilla/5.0 (compatible; BrainStackBot/1.0)"
            }
        });
        const $ = cheerio.load(data);

        // Clean up content: remove ads, navbars, scripts, footers
        $('script, style, nav, header, footer, noscript, iframe').remove();

        let text = $('main').text() || $('article').text() || $('body').text();
        // basic cleaning
        text = text.replace(/\s\s+/g, ' ').trim();

        if (!text) {
            throw new Error("Could not extract readable text from the provided URL.");
        }

        return text;
    }
}

export const parserService = new ParserService();

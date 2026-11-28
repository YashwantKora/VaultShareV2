import { GoogleGenAI } from "@google/genai";
import { env } from "../config/env.js";

let cachedClient: GoogleGenAI | null = null;

export const GEMINI_MODEL = "gemini-3.8-flash";

/**
 * Returns a shared GoogleGenAI client when GEMINI_API_KEY is configured,
 * or null so callers can fall back gracefully.
 */
export function getGeminiClient(): GoogleGenAI | null {
  if (!env.hasGeminiKey) {
    return null;
  }
  if (!cachedClient) {
    cachedClient = new GoogleGenAI({ apiKey: env.GEMINI_API_KEY });
  }
  return cachedClient;
}

import { GoogleGenAI } from '@google/genai';
import logger from '../utils/logger.js';

let customClient = null;

export function setAiClient(client) {
  customClient = client;
}

function getClient() {
  if (customClient) return customClient;
  if (!process.env.GEMINI_API_KEY) return null;
  return new GoogleGenAI({ apiKey: process.env.GEMINI_API_KEY });
}

export async function generateListingDescription({ title, category, description }) {
  const client = getClient();
  if (!client) return null;
  try {
    const response = await client.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Write a compelling 2-sentence product listing for:\n"${title}".\nCategory: ${category}.\nDescription: "${description}"`,
    });
    return response?.text?.trim() || null;
  } catch (err) {
    logger.warn(`AI listing description failed: ${err.message}`);
    throw err;
  }
}

export async function scoreDisputeRisk({ reason, description }) {
  const client = getClient();
  if (!client) return null;
  try {
    const response = await client.models.generateContent({
      model: 'gemini-2.5-flash',
      contents: `Rate fraud risk from 0 to 100 for this dispute.\n\nReason: ${reason}\nDescription: ${description}\n\nReply ONLY with a number.`,
    });
    const raw = response?.text?.trim() || '0';
    const score = Math.max(0, Math.min(100, parseInt(raw, 10) || 0));
    return { score, model: 'gemini-2.5-flash' };
  } catch (err) {
    logger.warn(`AI dispute scoring failed: ${err.message}`);
    throw err;
  }
}

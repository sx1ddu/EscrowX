import { getQueue } from './queue.js';
import Product from '../models/product.model.js';
import Dispute from '../models/dispute.model.js';
import * as ProductService from '../services/product.service.js';
import * as DisputeService from '../services/dispute.service.js';
import * as AiService from '../services/ai.service.js';
import logger from '../utils/logger.js';

let dailyDay = new Date().toISOString().slice(0, 10);
let dailyCount = 0;

function checkDailyQuota() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== dailyDay) {
    dailyDay = today;
    dailyCount = 0;
  }
  const limit = Number(process.env.AI_DAILY_LIMIT ?? 200);
  if (dailyCount >= limit) {
    return false;
  }
  dailyCount += 1;
  return true;
}

export async function handleAiJob(payload = {}) {
  const { kind, productId, disputeId } = payload;

  if (kind === 'description' && productId) {
    const product = await Product.findById(productId)
      .select('title category description aiDescriptionStatus')
      .lean();
    if (!product || product.aiDescriptionStatus === 'ready') {
      return { skipped: true };
    }
    if (!checkDailyQuota()) {
      await ProductService.setAiDescription({ productId, status: 'failed' });
      return { skipped: true, reason: 'daily_limit' };
    }
    try {
      const text = await AiService.generateListingDescription(product);
      if (text) {
        await ProductService.setAiDescription({ productId, aiDescription: text, status: 'ready' });
        return { status: 'ready' };
      }
      await ProductService.setAiDescription({ productId, status: 'failed' });
      return { status: 'failed' };
    } catch {
      await ProductService.setAiDescription({ productId, status: 'failed' });
      return { status: 'failed' };
    }
  }

  if (kind === 'dispute' && disputeId) {
    const dispute = await Dispute.findById(disputeId)
      .select('reason description aiAssessment')
      .lean();
    if (!dispute || dispute.aiAssessment?.status === 'ready') {
      return { skipped: true };
    }
    if (!checkDailyQuota()) {
      await DisputeService.setAiAssessment({ disputeId, status: 'failed' });
      return { skipped: true, reason: 'daily_limit' };
    }
    try {
      const scored = await AiService.scoreDisputeRisk(dispute);
      if (scored) {
        await DisputeService.setAiAssessment({
          disputeId,
          score: scored.score,
          model: scored.model,
          status: 'ready',
        });
        return { status: 'ready', score: scored.score };
      }
      await DisputeService.setAiAssessment({ disputeId, status: 'failed' });
      return { status: 'failed' };
    } catch {
      await DisputeService.setAiAssessment({ disputeId, status: 'failed' });
      return { status: 'failed' };
    }
  }

  return { skipped: true };
}

export function registerAiConsumer() {
  const queue = getQueue('ai-jobs');
  if (!queue) return false;
  queue.process(async (job) => handleAiJob(job.data));
  logger.info('[Worker] AI Bull consumer registered');
  return true;
}

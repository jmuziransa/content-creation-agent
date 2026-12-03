'use strict';

/**
 * Cost Guardrail Service (feature backlog v2, sections 4.3 & 10.4)
 *
 * Cost telemetry + hard budget enforcement:
 *  - every paid call is logged to a per-production cost journal
 *  - HARD intercept BEFORE the call: when a call would exceed the remaining
 *    budget, refuse it and surface a clear error (soft post-facto reporting
 *    is not enough)
 *  - pricing is configuration-driven (per-second pricing varies widely and
 *    changes often)
 *  - $0 mode is enforced at runtime, not just by configuration: any attempt
 *    to call a paid provider while $0 is on must throw and be logged
 */

// Configuration-driven price table (per unit). Defaults are conservative
// estimates; override via COST_PRICE_TABLE (JSON) because generative-video
// per-second pricing varies widely and changes often.
const DEFAULT_PRICE_TABLE = {
  text: { per_1k_tokens: 0.004 },
  image: { per_image: 0.04 },
  tts: { per_second: 0.0003 },
  generative_video: { per_second: 0.35 },
  translation: { per_1k_tokens: 0.002 }
};

const CATEGORIES = ['text', 'image', 'tts', 'generative_video', 'translation'];
const PERMISSION_LEVELS = ['draft', 'schedule', 'publish'];

class CostGuardrailService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
    this.priceTable = options.priceTable || this._loadPriceTable();
    this._zeroModeCache = null;
  }

  _loadPriceTable() {
    try {
      if (process.env.COST_PRICE_TABLE) {
        return { ...DEFAULT_PRICE_TABLE, ...JSON.parse(process.env.COST_PRICE_TABLE) };
      }
    } catch (error) { /* fall back to defaults */ }
    return DEFAULT_PRICE_TABLE;
  }

  // ---- $0 mode (runtime-enforced) ----

  async isZeroMode(production = null) {
    if (production && production.costMode === '$0') return true;
    if (production && production.cost_mode === '$0') return true;
    if (!this.db) return false;
    const value = await this.db.getSetting('cost_mode');
    return value === '$0';
  }

  /**
   * Hard pre-call intercept. Call this BEFORE any paid provider call.
   * Throws when: $0 mode is on, or the call would exceed remaining budget.
   * Returns an allowance record when the call is permitted.
   */
  async authorizeCall({ category, provider, operation, estimatedUnits, unitType, productionId, jobId, model, allowInZeroMode = false }) {
    if (!CATEGORIES.includes(category)) {
      throw new Error(`Unknown cost category "${category}"; expected one of ${CATEGORIES.join(', ')}`);
    }
    const zeroMode = await this.isZeroMode();
    if (zeroMode && !allowInZeroMode) {
      await this._journal({
        category, provider, operation, units: 0, unitType, unitPrice: 0,
        cost: 0, simulated: false, blocked: true, productionId, jobId, model,
        metadata: { reason: 'blocked_by_zero_mode' }
      });
      throw new Error(`$0 mode is ON: paid call refused (category=${category}, provider=${provider}, operation=${operation}). $0 mode is enforced at runtime; disable it or use a free/local provider.`);
    }

    const unitPrice = this.unitPrice(category, unitType);
    const estimatedCost = (Number(estimatedUnits) || 0) * unitPrice;

    const spend = await this.currentSpend(category, productionId);
    const budget = await this.getEffectiveBudget(category, productionId);

    if (budget !== null && spend.spent + estimatedCost > budget.capAmount) {
      await this._journal({
        category, provider, operation, units: 0, unitType, unitPrice,
        cost: 0, simulated: false, blocked: true, productionId, jobId, model,
        metadata: {
          reason: 'budget_exceeded',
          spent: spend.spent,
          capAmount: budget.capAmount,
          estimatedCost,
          scope: productionId ? 'per_production' : 'monthly'
        }
      });
      throw new Error(`Budget exceeded for ${category}: spent $${spend.spent.toFixed(2)} of $${budget.capAmount.toFixed(2)} and this call would add $${estimatedCost.toFixed(2)}. The call was refused before it ran (hard intercept). Raise the cap or switch to a free provider.`);
    }

    return {
      category,
      provider,
      operation,
      unitPrice,
      estimatedUnits: Number(estimatedUnits) || 0,
      estimatedCost,
      allowanceId: `${category}_${Date.now()}`,
      grantedAt: new Date().toISOString()
    };
  }

  /**
   * Record the actual outcome of a paid call (after it completes).
   */
  async recordCall({ category, provider, operation, units, unitType, unitPrice, productionId, jobId, model, simulated = false, metadata }) {
    const price = unitPrice ?? this.unitPrice(category, unitType);
    const cost = (Number(units) || 0) * price;
    const entry = await this._journal({
      category, provider, operation, units: Number(units) || 0, unitType,
      unitPrice: price, cost, simulated, blocked: false,
      productionId, jobId, model, metadata
    });
    return entry;
  }

  unitPrice(category, unitType) {
    const table = this.priceTable[category] || {};
    if (unitType && table[`per_${unitType}`] !== undefined) return table[`per_${unitType}`];
    const first = Object.values(table)[0];
    return Number(first) || 0;
  }

  // ---- Budgets ----

  async getEffectiveBudget(category, productionId) {
    if (productionId && this.db) {
      const perVideo = await this.db.getSetting(`cost_max_per_video_${category}`);
      if (perVideo !== null && Number(perVideo) > 0) {
        return { capAmount: Number(perVideo), scope: 'per_production', period: 'per_video' };
      }
    }
    if (this.db) {
      const budget = await this.db.getCostBudget(category, 'monthly');
      if (budget) return { capAmount: Number(budget.capAmount) || 0, scope: 'monthly', period: 'monthly' };
    }
    return null;
  }

  async setBudget(category, capAmount, period = 'monthly') {
    if (!this.db) throw new Error('CostGuardrailService requires a database to manage budgets');
    return this.db.setCostBudget(category, capAmount, period);
  }

  async listBudgets() {
    if (!this.db) return [];
    return this.db.listCostBudgets();
  }

  // ---- Reporting ----

  async currentSpend(category, productionId) {
    if (!this.db) return { spent: 0, calls: 0 };
    const periodStart = this._monthStart();
    if (productionId) {
      const entries = await this.db.listCostEntries({ productionId, category });
      const relevant = entries.filter(e => !e.blocked && new Date(e.createdAt) >= periodStart);
      return {
        spent: relevant.reduce((sum, e) => sum + (e.cost || 0), 0),
        calls: relevant.length,
        scope: 'per_production'
      };
    }
    const sums = await this.db.sumCostByCategory({ since: periodStart.toISOString() });
    const row = sums.find(s => s.category === category);
    return { spent: row ? row.total : 0, calls: row ? row.calls : 0, scope: 'monthly' };
  }

  async productionCostReport(productionId) {
    if (!this.db) return { productionId, total: 0, byCategory: [], entries: [] };
    const entries = await this.db.listCostEntries({ productionId, limit: 500 });
    const active = entries.filter(e => !e.blocked);
    const byCategory = CATEGORIES.map(category => {
      const rows = active.filter(e => e.category === category);
      return {
        category,
        calls: rows.length,
        cost: Number(rows.reduce((sum, e) => sum + (e.cost || 0), 0).toFixed(4)),
        units: rows.reduce((sum, e) => sum + (e.units || 0), 0)
      };
    }).filter(row => row.calls > 0);
    const total = Number(active.reduce((sum, e) => sum + (e.cost || 0), 0).toFixed(4));
    const blockedCalls = entries.filter(e => e.blocked).length;
    return {
      productionId,
      total,
      currency: 'USD',
      byCategory,
      blockedCalls,
      entries: entries.slice(0, 50),
      zeroMode: await this.isZeroMode(),
      generatedAt: new Date().toISOString()
    };
  }

  async overview() {
    const categories = [];
    for (const category of CATEGORIES) {
      const spend = await this.currentSpend(category);
      const budget = await this.getEffectiveBudget(category, null);
      categories.push({
        category,
        spent: Number(spend.spent.toFixed(4)),
        calls: spend.calls,
        capAmount: budget ? budget.capAmount : null,
        remaining: budget ? Number((budget.capAmount - spend.spent).toFixed(4)) : null,
        unitPrice: this.unitPrice(category)
      });
    }
    return {
      zeroMode: await this.isZeroMode(),
      categories,
      generatedAt: new Date().toISOString()
    };
  }

  _monthStart() {
    const now = new Date();
    return new Date(Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), 1));
  }

  async _journal(entry) {
    if (!this.db) return { skipped: true };
    try {
      return await this.db.logCostEntry(entry);
    } catch (error) {
      this.logger.warn?.(`cost journal write failed: ${error.message}`);
      return { skipped: true, error: error.message };
    }
  }
}

module.exports = { CostGuardrailService, DEFAULT_PRICE_TABLE, CATEGORIES, PERMISSION_LEVELS };

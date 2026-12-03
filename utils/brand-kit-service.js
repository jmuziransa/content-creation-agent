'use strict';

/**
 * Brand Kit Service (feature backlog v2, section 2.2)
 *
 * Per-channel brand kits with palette, fonts, logo assets, safe zones,
 * caption presets, music mood, style tags, and a character bible for
 * stickman channels. Every generated asset passes a compliance check
 * before Review, and kits are versioned: productions snapshot the kit
 * version they were approved under.
 */

const HEX_COLOR = /^#(?:[0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/;

class BrandKitService {
  constructor(options = {}) {
    this.logger = options.logger || console;
    this.db = options.db || null;
  }

  async listKits() {
    if (!this.db) return [];
    return this.db.listBrandKits();
  }

  async getKit(kitId) {
    if (!this.db) return null;
    return this.db.getBrandKit(kitId);
  }

  async createKit(kit) {
    this._validateKit(kit);
    return this.db.saveBrandKit(kit);
  }

  async updateKit(kitId, updates) {
    const current = await this.db.getBrandKit(kitId);
    if (!current) throw new Error(`Brand kit not found: ${kitId}`);
    const merged = { ...current, ...updates, id: kitId };
    this._validateKit(merged);
    return this.db.saveBrandKit(merged);
  }

  _validateKit(kit) {
    if (!kit || typeof kit !== 'object') throw new Error('Brand kit payload required');
    if (!kit.name || !String(kit.name).trim()) throw new Error('Brand kit name is required');
    const palette = kit.palette || {};
    for (const [key, value] of Object.entries(palette)) {
      if (value && !HEX_COLOR.test(String(value))) {
        throw new Error(`Palette color "${key}" is not a valid hex color (${value})`);
      }
    }
    if (kit.styleTags && !Array.isArray(kit.styleTags)) {
      throw new Error('styleTags must be an array');
    }
    if (kit.characterBible && typeof kit.characterBible !== 'object') {
      throw new Error('characterBible must be an object (proportions, expressions, palette)');
    }
  }

  /**
   * Brand Kit pre-check for generated assets (thumbnail/image/caption)
   * before they enter Review or A/B testing.
   */
  checkAssetCompliance(asset, kit, context = {}) {
    if (!kit) return { compliant: true, score: 100, violations: [], note: 'No brand kit configured; skipping checks.' };
    const violations = [];
    const details = {};

    // Palette check: asset must not use off-palette dominant colors when declared
    if (asset.palette && Array.isArray(asset.palette) && kit.palette) {
      const brandColors = Object.values(kit.palette).map(c => String(c).toLowerCase().replace('#', ''));
      const offPalette = asset.palette.filter(c => {
        const clean = String(c).toLowerCase().replace('#', '');
        return !brandColors.includes(clean);
      });
      details.paletteChecked = asset.palette.length;
      if (offPalette.length > asset.palette.length / 2) {
        violations.push({ field: 'palette', message: `${offPalette.length}/${asset.palette.length} dominant colors are off-palette`, severity: 'warning' });
      }
    }

    // Font check
    if (kit.fonts && (kit.fonts.primary || kit.fonts.secondary)) {
      const allowed = [kit.fonts.primary, kit.fonts.secondary].filter(Boolean);
      if (asset.font && !allowed.includes(asset.font)) {
        violations.push({ field: 'font', message: `Font "${asset.font}" is not in the brand kit font set (${allowed.join(', ')})`, severity: 'warning' });
      }
      details.fontsAllowed = allowed;
    }

    // Logo safe zones
    if (kit.safeZones && asset.logoPlacement) {
      const zones = kit.safeZones;
      if (zones.marginRatio && asset.logoPlacement.marginRatio !== undefined) {
        if (asset.logoPlacement.marginRatio < zones.marginRatio * 0.5) {
          violations.push({ field: 'safe_zones', message: 'Logo placement violates the brand safe zone margin', severity: 'error' });
        }
      }
    }

    // Caption style preset
    if (kit.captionPresets && kit.captionPresets.styleId && context.captionStyle) {
      if (String(context.captionStyle) !== String(kit.captionPresets.styleId)) {
        violations.push({ field: 'caption_style', message: `Caption style "${context.captionStyle}" differs from brand preset "${kit.captionPresets.styleId}"`, severity: 'warning' });
      }
    }

    // Text density for thumbnails (safe zone + density pre-checks)
    if (context.assetKind === 'thumbnail' && asset.textWords !== undefined) {
      const maxWords = (kit.safeZones && kit.safeZones.maxThumbnailWords) || 6;
      if (asset.textWords > maxWords) {
        violations.push({ field: 'text_density', message: `Thumbnail text has ${asset.textWords} words; brand kit allows ${maxWords}`, severity: 'warning' });
      }
    }

    // Character bible consistency for stickman
    if (context.assetKind === 'scene' && kit.characterBible && kit.characterBible.proportions) {
      const bible = kit.characterBible;
      if (asset.character && asset.character.headRadius && bible.proportions.headRadius) {
        const ratio = asset.character.headRadius / bible.proportions.headRadius;
        if (ratio < 0.8 || ratio > 1.25) {
          violations.push({ field: 'character_consistency', message: `Character head radius deviates ${(Math.round((1 - ratio) * 100))}% from the character bible`, severity: 'warning' });
        }
      }
    }

    const errorCount = violations.filter(v => v.severity === 'error').length;
    const warningCount = violations.filter(v => v.severity === 'warning').length;
    const score = Math.max(0, Math.round(100 - errorCount * 25 - warningCount * 8));
    return {
      compliant: errorCount === 0,
      score,
      violations,
      details,
      kitVersion: kit.version,
      checkedAt: new Date().toISOString()
    };
  }

  /**
   * Generation-time constraint injection: brand tokens to include in
   * image prompts / scene templates so assets are born on-brand.
   */
  buildPromptTokens(kit) {
    if (!kit) return '';
    const bits = [];
    if (kit.palette && Object.keys(kit.palette).length) {
      bits.push(`color palette: ${Object.entries(kit.palette).map(([k, v]) => `${k} ${v}`).join(', ')}`);
    }
    if (kit.styleTags && kit.styleTags.length) bits.push(`visual style: ${kit.styleTags.join(', ')}`);
    if (kit.fonts && kit.fonts.primary) bits.push(`typography: ${kit.fonts.primary}`);
    if (kit.characterBible && kit.characterBible.summary) bits.push(`character: ${kit.characterBible.summary}`);
    return bits.join('; ');
  }

  async snapshotForProduction(productionId) {
    if (!this.db) return null;
    const kit = await this.db.getActiveBrandKit();
    if (!kit) return null;
    return this.db.snapshotBrandKitForProduction(kit.id, productionId);
  }

  async getProductionSnapshot(productionId) {
    if (!this.db) return null;
    return this.db.getBrandKitSnapshot(productionId);
  }
}

module.exports = { BrandKitService };

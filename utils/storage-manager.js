/**
 * StorageManager — enforces the operator-configurable storage & concurrency settings:
 *
 *   storage_allocation_gb (default 1 GB)   hard cap for managed media storage.
 *                                         When usage exceeds the cap, the oldest
 *                                         media files are deleted first until the
 *                                         server is back under the allocation.
 *   video_retention_days  (default 30)     generated media older than this is
 *                                         deleted on the cleanup cycle. 0 keeps
 *                                         media forever.
 *   max_concurrent_jobs   (default 1)      read live by the generation pipeline;
 *                                         extra jobs are rejected as busy.
 *
 * Settings are read from the settings table (editable in the dashboard via
 * PUT /api/settings) with .env fallbacks (STORAGE_ALLOCATION_GB,
 * VIDEO_RETENTION_DAYS, MAX_CONCURRENT_JOBS).
 *
 * Managed media lives under the data root (default: <repo>/data) in:
 *   videos, audio, assets, captions, shorts, localizations, stock-cache,
 *   productions. The SQLite database at the data root, marker files (.gitkeep)
 * and anything outside these directories are never touched. temp/ and
 * uploads/ keep their existing cleanup rules in schedules/daily-automation.js.
 */
const fs = require('fs').promises;
const path = require('path');

const DEFAULT_STORAGE_ALLOCATION_GB = 1;
const DEFAULT_VIDEO_RETENTION_DAYS = 30;
const MIN_CLEANUP_INTERVAL_MS = 60 * 1000;

// Media directories under the data root managed by retention + allocation.
const MANAGED_DIRECTORIES = [
  'videos',
  'audio',
  'assets',
  'captions',
  'shorts',
  'localizations',
  'stock-cache',
  'productions'
];

// Files that are never deleted, regardless of age or budget pressure.
const PROTECTED_FILE_NAMES = ['.gitkeep', '.gitignore', '.DS_Store'];
const PROTECTED_EXTENSIONS = ['.db', '.db-wal', '.db-shm'];

function clampNumber(value, min, max, fallback) {
  const parsed = Number(value);
  if (!Number.isFinite(parsed)) return fallback;
  return Math.min(max, Math.max(min, parsed));
}

/** Null when the setting is absent/blank/non-numeric, so defaults can apply. */
function parseSettingNumber(value) {
  if (value === null || value === undefined) return null;
  if (typeof value === 'string' && value.trim() === '') return null;
  const parsed = Number(value);
  return Number.isFinite(parsed) ? parsed : null;
}

function isProtectedFile(filePath) {
  const base = path.basename(filePath);
  if (PROTECTED_FILE_NAMES.includes(base)) return true;
  return PROTECTED_EXTENSIONS.some(extension => base.endsWith(extension));
}

function formatBytes(bytes) {
  if (!Number.isFinite(bytes) || bytes <= 0) return '0 B';
  const units = ['B', 'KB', 'MB', 'GB', 'TB'];
  const exponent = Math.min(units.length - 1, Math.floor(Math.log(bytes) / Math.log(1024)));
  const scaled = bytes / 1024 ** exponent;
  return `${scaled >= 10 || exponent === 0 ? Math.round(scaled) : scaled.toFixed(1)} ${units[exponent]}`;
}

class StorageManager {
  constructor(db, options = {}) {
    if (!db) throw new Error('StorageManager requires a database instance');
    this.db = db;
    this.logger = options.logger || console;
    this.dataRoot = path.resolve(options.dataRoot || path.join(__dirname, '..', 'data'));
    this.cleanupIntervalMs = Math.max(
      MIN_CLEANUP_INTERVAL_MS,
      Number(options.cleanupIntervalMs) > 0 ? Number(options.cleanupIntervalMs) : 6 * 60 * 60 * 1000
    );
    this.timer = null;
    this.running = false;
    this.lastCleanup = null;
  }

  /**
   * Effective settings: dashboard setting -> .env fallback -> default.
   * Values are clamped to sane ranges so a bad stored value can never disable
   * the guardrails.
   */
  async getSettings() {
    const [rawAllocation, rawRetention, rawJobs] = await Promise.all([
      this.db.getSetting('storage_allocation_gb'),
      this.db.getSetting('video_retention_days'),
      this.db.getSetting('max_concurrent_jobs')
    ]);
    const envJobs = parseInt(process.env.MAX_CONCURRENT_JOBS || '1', 10);
    const allocation = parseSettingNumber(rawAllocation) ??
      parseSettingNumber(process.env.STORAGE_ALLOCATION_GB) ?? DEFAULT_STORAGE_ALLOCATION_GB;
    const retention = parseSettingNumber(rawRetention) ??
      parseSettingNumber(process.env.VIDEO_RETENTION_DAYS) ?? DEFAULT_VIDEO_RETENTION_DAYS;
    const jobs = parseSettingNumber(rawJobs) ??
      (Number.isInteger(envJobs) && envJobs >= 1 ? envJobs : 1);
    return {
      storageAllocationGb: clampNumber(allocation, 0.1, 1000, DEFAULT_STORAGE_ALLOCATION_GB),
      videoRetentionDays: Math.round(clampNumber(retention, 0, 3650, DEFAULT_VIDEO_RETENTION_DAYS)),
      maxConcurrentJobs: Math.round(clampNumber(jobs, 1, 16, 1))
    };
  }

  managedDirectoryPaths() {
    return MANAGED_DIRECTORIES.map(name => path.join(this.dataRoot, name));
  }

  /**
   * Recursively walk a directory, yielding every regular file with its stats.
   * Missing directories are treated as empty; symlinks are skipped so the
   * walker can never escape the data root through a link.
   */
  async walkFiles(directory) {
    const files = [];
    const stack = [directory];
    while (stack.length > 0) {
      const current = stack.pop();
      let entries = [];
      try {
        entries = await fs.readdir(current, { withFileTypes: true });
      } catch (_error) {
        continue; // missing or unreadable directory
      }
      for (const entry of entries) {
        const entryPath = path.join(current, entry.name);
        if (entry.isDirectory()) {
          stack.push(entryPath);
        } else if (entry.isFile()) {
          try {
            const stats = await fs.stat(entryPath);
            files.push({ path: entryPath, size: stats.size, mtime: stats.mtimeMs });
          } catch (_error) {
            // file disappeared between readdir and stat; skip it
          }
        }
      }
    }
    return files;
  }

  /** Current usage of the managed media directories, by directory and total. */
  async getUsage() {
    const settings = await this.getSettings();
    const limitBytes = Math.round(settings.storageAllocationGb * 1024 * 1024 * 1024);
    const byDirectory = [];
    let totalBytes = 0;
    let totalFiles = 0;
    for (const directory of this.managedDirectoryPaths()) {
      const files = await this.walkFiles(directory);
      const bytes = files.reduce((sum, file) => sum + file.size, 0);
      const oldest = files.reduce((oldestMtime, file) => Math.min(oldestMtime, file.mtime), Number.POSITIVE_INFINITY);
      totalBytes += bytes;
      totalFiles += files.length;
      byDirectory.push({
        name: path.basename(directory),
        bytes,
        files: files.length,
        oldestFileAt: Number.isFinite(oldest) ? new Date(oldest).toISOString() : null
      });
    }
    const percentUsed = limitBytes > 0 ? Math.round((totalBytes / limitBytes) * 1000) / 10 : 0;
    return {
      dataRoot: this.dataRoot,
      managedDirectories: MANAGED_DIRECTORIES,
      totalBytes,
      totalFiles,
      limitBytes,
      freeBytes: Math.max(0, limitBytes - totalBytes),
      percentUsed,
      overLimit: totalBytes > limitBytes,
      byDirectory: byDirectory.sort((a, b) => b.bytes - a.bytes)
    };
  }

  /**
   * Delete generated media files older than the retention window (by file
   * modification time). Returns what was removed; never throws on individual
   * file failures.
   */
  async enforceRetention() {
    const settings = await this.getSettings();
    const result = { retentionDays: settings.videoRetentionDays, skipped: false, cutoffAt: null, deletedFiles: 0, deletedBytes: 0, errors: 0 };
    if (settings.videoRetentionDays <= 0) {
      result.skipped = true; // retention disabled: keep media forever
      return result;
    }
    const cutoff = Date.now() - settings.videoRetentionDays * 24 * 60 * 60 * 1000;
    result.cutoffAt = new Date(cutoff).toISOString();
    for (const directory of this.managedDirectoryPaths()) {
      const files = await this.walkFiles(directory);
      for (const file of files) {
        if (file.mtime >= cutoff || isProtectedFile(file.path)) continue;
        try {
          await fs.unlink(file.path);
          result.deletedFiles += 1;
          result.deletedBytes += file.size;
        } catch (_error) {
          result.errors += 1;
        }
      }
      await this.pruneEmptySubdirectories(directory);
    }
    return result;
  }

  /**
   * Hard-cap enforcement: when managed media exceeds the storage allocation,
   * delete the oldest files first (by modification time) until usage is back
   * under the cap. Protected files are never considered.
   */
  async enforceAllocation() {
    const settings = await this.getSettings();
    const limitBytes = Math.round(settings.storageAllocationGb * 1024 * 1024 * 1024);
    let usage = await this.getUsage();
    const result = {
      storageAllocationGb: settings.storageAllocationGb,
      enforced: false,
      overByBytes: Math.max(0, usage.totalBytes - limitBytes),
      deletedFiles: 0,
      deletedBytes: 0,
      errors: 0
    };
    if (usage.totalBytes <= limitBytes) return result;
    result.enforced = true;
    // Oldest files first across all managed directories.
    const allFiles = [];
    for (const directory of this.managedDirectoryPaths()) {
      allFiles.push(...await this.walkFiles(directory));
    }
    allFiles.sort((a, b) => a.mtime - b.mtime);
    let usedBytes = usage.totalBytes;
    for (const file of allFiles) {
      if (usedBytes <= limitBytes) break;
      if (isProtectedFile(file.path)) continue;
      try {
        await fs.unlink(file.path);
        usedBytes -= file.size;
        result.deletedFiles += 1;
        result.deletedBytes += file.size;
      } catch (_error) {
        result.errors += 1;
      }
    }
    for (const directory of this.managedDirectoryPaths()) {
      await this.pruneEmptySubdirectories(directory);
    }
    return result;
  }

  /** Remove empty subdirectories (recursive, bottom-up), keeping the top-level managed directory. */
  async pruneEmptySubdirectories(directory) {
    let entries = [];
    try {
      entries = await fs.readdir(directory, { withFileTypes: true });
    } catch (_error) {
      return;
    }
    for (const entry of entries) {
      if (!entry.isDirectory()) continue;
      const entryPath = path.join(directory, entry.name);
      await this.pruneEmptySubdirectories(entryPath);
      try {
        const remaining = await fs.readdir(entryPath);
        if (remaining.length === 0) await fs.rmdir(entryPath);
      } catch (_error) {
        // not empty or already removed; fine
      }
    }
  }

  /**
   * One full cleanup pass: retention first (age-based), then allocation
   * (budget-based). The result is stored for GET /api/storage and logged.
   */
  async runCleanup(reason = 'scheduled') {
    if (this.running) return this.lastCleanup;
    this.running = true;
    try {
      const retention = await this.enforceRetention();
      const allocation = await this.enforceAllocation();
      const usageAfter = await this.getUsage();
      this.lastCleanup = {
        ranAt: new Date().toISOString(),
        reason,
        retention,
        allocation,
        usage: {
          totalBytes: usageAfter.totalBytes,
          limitBytes: usageAfter.limitBytes,
          percentUsed: usageAfter.percentUsed,
          overLimit: usageAfter.overLimit
        }
      };
      if (retention.deletedFiles > 0 || allocation.deletedFiles > 0) {
        this.logger.info(
          `Storage cleanup (${reason}): retention removed ${retention.deletedFiles} file(s), ` +
          `${formatBytes(retention.deletedBytes)}; allocation removed ${allocation.deletedFiles} file(s), ` +
          `${formatBytes(allocation.deletedBytes)}; now using ${formatBytes(usageAfter.totalBytes)} of ${formatBytes(usageAfter.limitBytes)}`
        );
      }
      return this.lastCleanup;
    } finally {
      this.running = false;
    }
  }

  /** Snapshot for the dashboard: effective settings, live usage, last cleanup. */
  async getStatus() {
    const [settings, usage] = await Promise.all([this.getSettings(), this.getUsage()]);
    return {
      settings: {
        storage_allocation_gb: settings.storageAllocationGb,
        video_retention_days: settings.videoRetentionDays,
        max_concurrent_jobs: settings.maxConcurrentJobs
      },
      usage: {
        ...usage,
        totalHuman: formatBytes(usage.totalBytes),
        limitHuman: formatBytes(usage.limitBytes),
        freeHuman: formatBytes(usage.freeBytes)
      },
      lastCleanup: this.lastCleanup
    };
  }

  /**
   * Run one cleanup pass at startup and then on a fixed interval
   * (default: every 6 hours). Cleanup errors are logged, never fatal.
   */
  start() {
    if (this.timer) return;
    this.runCleanup('startup').catch(error => this.logger.warn?.(`Storage cleanup failed: ${error.message}`));
    this.timer = setInterval(() => {
      this.runCleanup('interval').catch(error => this.logger.warn?.(`Storage cleanup failed: ${error.message}`));
    }, this.cleanupIntervalMs);
    if (typeof this.timer.unref === 'function') this.timer.unref();
    this.logger.info(
      `Storage manager active: ${MANAGED_DIRECTORIES.join(', ')} under ${this.dataRoot} ` +
      `(cleanup every ${Math.round(this.cleanupIntervalMs / 60000)} min)`
    );
  }

  stop() {
    if (this.timer) {
      clearInterval(this.timer);
      this.timer = null;
    }
  }
}

module.exports = { StorageManager, MANAGED_DIRECTORIES, formatBytes };

const { Logger } = require('./logger');
const dns = require('node:dns').promises;
const http = require('node:http');
const https = require('node:https');
const net = require('node:net');

const MAX_RESPONSE_BYTES = 2 * 1024 * 1024;
const MAX_REDIRECTS = 5;
const BLOCKED_HOST_PATTERNS = [
  /^localhost$/i,
  /\.localhost$/i,
  /\.test$/i,
  /\.invalid$/i,
  /\.example$/i,
  /^127\./,
  /^10\./,
  /^0\.0\.0\.0$/,
  /^169\.254\./,
  /^192\.168\./,
  /^172\.(1[6-9]|2\d|3[01])\./,
  /^\[?::1\]?$/,
  /^\[?fe80:/i,
  /^\[?fc00:/i,
  /^\[?fd/i,
  /\.local$/i,
  /\.internal$/i,
  /\.home\.arpa$/i
];

function ipv4Number(address) {
  return address.split('.').reduce((value, part) => (value * 256) + Number(part), 0);
}

function isPublicIpAddress(address) {
  const ip = String(address || '').replace(/^\[|\]$/g, '');
  const family = net.isIP(ip);
  if (family === 4) {
    const value = ipv4Number(ip);
    const blockedRanges = [
      ['0.0.0.0', 8], ['10.0.0.0', 8], ['100.64.0.0', 10],
      ['127.0.0.0', 8], ['169.254.0.0', 16], ['172.16.0.0', 12],
      ['192.0.0.0', 24], ['192.0.2.0', 24], ['192.88.99.0', 24],
      ['192.168.0.0', 16], ['198.18.0.0', 15], ['198.51.100.0', 24],
      ['203.0.113.0', 24], ['224.0.0.0', 4], ['240.0.0.0', 4]
    ];
    return !blockedRanges.some(([network, prefix]) => {
      const blockSize = 2 ** (32 - prefix);
      return Math.floor(value / blockSize) === Math.floor(ipv4Number(network) / blockSize);
    });
  }
  if (family === 6) {
    const firstGroup = Number.parseInt(ip.split(':')[0] || '0', 16);
    if (firstGroup < 0x2000 || firstGroup > 0x3fff) return false;
    const secondGroup = Number.parseInt(ip.split(':')[1] || '0', 16);
    if (firstGroup === 0x2001 && secondGroup <= 0x01ff) return false;
    if (firstGroup === 0x2002) return false;
    if (firstGroup === 0x3fff && secondGroup <= 0x0fff) return false;
    return true;
  }
  return false;
}

function assertSafePublicUrl(rawUrl) {
  let parsed;
  try {
    parsed = new URL(String(rawUrl || '').trim());
  } catch (_error) {
    throw new Error('Please provide a valid http:// or https:// URL');
  }
  if (!['http:', 'https:'].includes(parsed.protocol)) {
    throw new Error('Only http:// and https:// URLs are supported');
  }
  const hostname = parsed.hostname.toLowerCase();
  if (
    !hostname ||
    parsed.username ||
    parsed.password ||
    BLOCKED_HOST_PATTERNS.some(pattern => pattern.test(hostname)) ||
    (net.isIP(hostname.replace(/^\[|\]$/g, '')) && !isPublicIpAddress(hostname))
  ) {
    throw new Error('Private, loopback, and local network URLs cannot be ingested');
  }
  return parsed;
}

function decodeHtmlEntities(input = '') {
  return String(input)
    .replace(/&amp;/gi, '&')
    .replace(/&lt;/gi, '<')
    .replace(/&gt;/gi, '>')
    .replace(/&quot;/gi, '"')
    .replace(/&#39;|&apos;/gi, "'")
    .replace(/&nbsp;/gi, ' ');
}

function stripHtmlToStructuredText(html = '') {
  const source = String(html || '');
  const titleMatch =
    source.match(/<meta[^>]+property=["']og:title["'][^>]+content=["']([^"']+)["']/i) ||
    source.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const descMatch =
    source.match(/<meta[^>]+name=["']description["'][^>]+content=["']([^"']+)["']/i) ||
    source.match(/<meta[^>]+property=["']og:description["'][^>]+content=["']([^"']+)["']/i);

  const cleaned = source
    .replace(/<(script|style|noscript|svg|nav|footer|header|aside)[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<!--[\s\S]*?-->/g, ' ');

  const headings = [];
  const headingRegex = /<h[1-3][^>]*>([\s\S]*?)<\/h[1-3]>/gi;
  let match;
  while ((match = headingRegex.exec(cleaned)) !== null && headings.length < 10) {
    const text = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (text.length >= 4 && text.length <= 160) headings.push(text);
  }

  const paragraphs = [];
  const pRegex = /<(?:p|li)[^>]*>([\s\S]*?)<\/(?:p|li)>/gi;
  while ((match = pRegex.exec(cleaned)) !== null && paragraphs.length < 24) {
    const text = decodeHtmlEntities(match[1].replace(/<[^>]+>/g, ' ')).replace(/\s+/g, ' ').trim();
    if (text.length >= 30) paragraphs.push(text);
  }

  const plainText = decodeHtmlEntities(cleaned.replace(/<[^>]+>/g, ' '))
    .replace(/\s+/g, ' ')
    .trim();

  return {
    title: decodeHtmlEntities(titleMatch?.[1] || headings[0] || '').replace(/\s+/g, ' ').trim(),
    description: decodeHtmlEntities(descMatch?.[1] || '').replace(/\s+/g, ' ').trim(),
    headings: [...new Set(headings)],
    paragraphs,
    plainText: plainText.slice(0, 12000)
  };
}

function extractMarkdownPoints(markdown = '') {
  const lines = String(markdown || '').split(/\r?\n/);
  const headings = [];
  const bullets = [];
  const paragraphs = [];

  for (const rawLine of lines) {
    const line = rawLine.trim();
    if (!line || line.startsWith('```') || line.startsWith('![') || line.startsWith('[![')) continue;
    const hMatch = line.match(/^#{1,3}\s+(.+)/);
    if (hMatch) {
      const clean = hMatch[1].replace(/[*_`[\]()]/g, '').trim();
      if (clean.length >= 3 && clean.length <= 140) headings.push(clean);
      continue;
    }
    const bMatch = line.match(/^[-*+]\s+(.+)/);
    if (bMatch) {
      const clean = bMatch[1].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`]/g, '').trim();
      if (clean.length >= 16) bullets.push(clean.slice(0, 220));
      continue;
    }
    if (!line.startsWith('|') && !line.startsWith('>') && line.length >= 40) {
      const clean = line.replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').replace(/[*_`]/g, '').trim();
      if (clean.length >= 40) paragraphs.push(clean.slice(0, 320));
    }
  }

  return {
    headings: [...new Set(headings)].slice(0, 10),
    bullets: [...new Set(bullets)].slice(0, 10),
    paragraphs: paragraphs.slice(0, 8)
  };
}

class SourceIngestService {
  constructor(options = {}) {
    this.fetchImpl = options.fetchImpl || null;
    this.lookup = options.lookup || dns.lookup;
    this.logger = options.logger || new Logger('SourceIngest');
    this.timeoutMs = Number(options.timeoutMs || 15000);
  }

  async resolvePublicAddresses(hostname) {
    const normalizedHostname = hostname.replace(/^\[|\]$/g, '');
    const family = net.isIP(normalizedHostname);
    if (family) {
      if (!isPublicIpAddress(normalizedHostname)) {
        throw new Error('Private, loopback, and local network addresses cannot be ingested');
      }
      return [{ address: normalizedHostname, family }];
    }

    const records = await this.lookup(normalizedHostname, { all: true, verbatim: true });
    if (!records.length || records.some(record => !isPublicIpAddress(record.address))) {
      throw new Error('The URL hostname resolves to a private, loopback, or non-public address');
    }
    return records;
  }

  async requestText(url, headers, addresses) {
    const transport = url.protocol === 'https:' ? https : http;
    const hostname = url.hostname.replace(/^\[|\]$/g, '');
    return new Promise((resolve, reject) => {
      let settled = false;
      const finish = (error, value) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (error) reject(error);
        else resolve(value);
      };
      const lookup = (_hostname, options, callback) => {
        const requestedFamily = typeof options === 'object' ? options.family : 0;
        const selected = addresses.find(record => !requestedFamily || record.family === requestedFamily);
        if (!selected) return callback(new Error('No resolved address is available for this connection'));
        if (typeof options === 'object' && options.all) return callback(null, addresses);
        return callback(null, selected.address, selected.family);
      };
      const request = transport.request(url, {
        method: 'GET',
        headers,
        lookup,
        ...(url.protocol === 'https:' && !net.isIP(hostname) ? { servername: hostname } : {})
      }, response => {
        const status = response.statusCode || 0;
        if ([301, 302, 303, 307, 308].includes(status)) {
          const location = response.headers.location;
          response.resume();
          return finish(null, { status, location });
        }
        if (status < 200 || status >= 300) {
          response.resume();
          return finish(new Error(`Request to ${url} failed with HTTP ${status}`));
        }

        const declaredLength = Number(response.headers['content-length']);
        if (Number.isFinite(declaredLength) && declaredLength > MAX_RESPONSE_BYTES) {
          response.destroy();
          return finish(new Error(`Response from ${url} exceeds the ${MAX_RESPONSE_BYTES}-byte limit`));
        }

        const chunks = [];
        let totalBytes = 0;
        response.on('data', chunk => {
          totalBytes += chunk.length;
          if (totalBytes > MAX_RESPONSE_BYTES) {
            response.destroy();
            return finish(new Error(`Response from ${url} exceeds the ${MAX_RESPONSE_BYTES}-byte limit`));
          }
          chunks.push(chunk);
        });
        response.on('end', () => finish(null, { status, body: Buffer.concat(chunks).toString('utf8') }));
        response.on('error', error => finish(error));
      });
      const timer = setTimeout(() => request.destroy(new Error(`Request to ${url} timed out`)), this.timeoutMs);
      request.on('error', error => finish(error));
      request.end();
    });
  }

  async fetchText(url, headers = {}) {
    let currentUrl = assertSafePublicUrl(url);
    let requestHeaders = {
      'User-Agent': 'youtube-automation-agent/source-ingest',
      ...headers
    };

    for (let redirects = 0; redirects <= MAX_REDIRECTS; redirects += 1) {
      const addresses = await this.resolvePublicAddresses(currentUrl.hostname);
      let response;
      if (this.fetchImpl) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), this.timeoutMs);
        try {
          const fetched = await this.fetchImpl(currentUrl.toString(), {
            headers: requestHeaders,
            signal: controller.signal,
            redirect: 'manual'
          });
          response = {
            status: fetched.status || (fetched.ok ? 200 : 0),
            location: fetched.headers?.get?.('location'),
            body: fetched.status >= 300 && fetched.status < 400
              ? null
              : await fetched.text()
          };
        } finally {
          clearTimeout(timer);
        }
      } else {
        response = await this.requestText(currentUrl, requestHeaders, addresses);
      }

      if ([301, 302, 303, 307, 308].includes(response.status)) {
        if (!response.location) throw new Error(`Redirect from ${currentUrl} did not include a location`);
        if (redirects === MAX_REDIRECTS) throw new Error(`Too many redirects while requesting ${url}`);
        const redirectedUrl = assertSafePublicUrl(new URL(response.location, currentUrl).toString());
        if (redirectedUrl.origin !== currentUrl.origin) {
          requestHeaders = Object.fromEntries(
            Object.entries(requestHeaders).filter(([name]) => ![
              'authorization',
              'cookie',
              'proxy-authorization'
            ].includes(name.toLowerCase()))
          );
        }
        currentUrl = redirectedUrl;
        continue;
      }

      if (response.status < 200 || response.status >= 300) {
        throw new Error(`Request to ${currentUrl} failed with HTTP ${response.status}`);
      }
      if (Buffer.byteLength(response.body, 'utf8') > MAX_RESPONSE_BYTES) {
        throw new Error(`Response from ${currentUrl} exceeds the ${MAX_RESPONSE_BYTES}-byte limit`);
      }
      return response.body;
    }

    throw new Error(`Too many redirects while requesting ${url}`);
  }

  parseGitHubRepoUrl(parsedUrl) {
    if (!/^(www\.)?github\.com$/i.test(parsedUrl.hostname)) return null;
    const segments = parsedUrl.pathname.split('/').filter(Boolean);
    if (segments.length < 2) return null;
    const owner = segments[0];
    const repo = segments[1].replace(/\.git$/i, '');
    if (['topics', 'explore', 'search', 'settings', 'orgs', 'features'].includes(owner.toLowerCase())) {
      return null;
    }
    return { owner, repo, extraPath: segments.slice(2).join('/') };
  }

  async ingestGitHubRepo(parsedUrl, ghInfo) {
    const { owner, repo } = ghInfo;
    const headers = { Accept: 'application/vnd.github+json' };
    if (process.env.GITHUB_TOKEN) {
      headers.Authorization = `Bearer ${process.env.GITHUB_TOKEN}`;
    }

    let meta = {};
    try {
      meta = JSON.parse(await this.fetchText(`https://api.github.com/repos/${owner}/${repo}`, headers));
    } catch (error) {
      this.logger.warn(`GitHub metadata lookup fell back to README only: ${error.message}`);
    }

    let readmeText = '';
    const defaultBranch = meta.default_branch || 'main';
    for (const candidate of [
      `https://raw.githubusercontent.com/${owner}/${repo}/${defaultBranch}/README.md`,
      `https://raw.githubusercontent.com/${owner}/${repo}/master/README.md`
    ]) {
      try {
        readmeText = await this.fetchText(candidate);
        if (readmeText.trim()) break;
      } catch (_error) { /* try fallback branch */ }
    }

    const md = extractMarkdownPoints(readmeText);
    const title = meta.full_name || `${owner}/${repo}`;
    const description = meta.description || md.paragraphs[0] || `Open-source repository ${title}`;
    const keyPoints = [
      ...(meta.description ? [meta.description] : []),
      ...(meta.language ? [`Primary language: ${meta.language}`] : []),
      ...(meta.stargazers_count !== undefined ? [`GitHub stars at ingest: ${Number(meta.stargazers_count).toLocaleString()}`] : []),
      ...(Array.isArray(meta.topics) && meta.topics.length ? [`Topics: ${meta.topics.slice(0, 6).join(', ')}`] : []),
      ...md.bullets.slice(0, 6),
      ...md.headings.slice(0, 4)
    ].slice(0, 10);

    const suggestedTopic = `${repo}: ${description}`.slice(0, 180);
    return {
      kind: 'github_repo',
      url: parsedUrl.toString(),
      title,
      suggestedTopic,
      recommendedStyle: 'tutorial',
      recommendedRecipe: 'github-repo-explainer',
      summary: [description, ...md.paragraphs.slice(0, 2)].filter(Boolean).join(' ').slice(0, 900),
      keyPoints,
      headings: md.headings,
      excerpt: readmeText.slice(0, 4000),
      metadata: {
        owner,
        repo,
        stars: meta.stargazers_count ?? null,
        forks: meta.forks_count ?? null,
        language: meta.language || null,
        license: meta.license?.spdx_id || null,
        topics: meta.topics || []
      },
      provenanceSource: {
        title: `GitHub Repository: ${title}`,
        url: parsedUrl.toString(),
        sourceType: 'official',
        publisher: 'GitHub',
        notes: `Ingested from repository metadata and README at ${new Date().toISOString()}.`
      }
    };
  }

  async ingestUrl(rawUrl) {
    const parsedUrl = assertSafePublicUrl(rawUrl);
    const ghInfo = this.parseGitHubRepoUrl(parsedUrl);
    if (ghInfo && (!ghInfo.extraPath || /^tree\//i.test(ghInfo.extraPath))) {
      return this.ingestGitHubRepo(parsedUrl, ghInfo);
    }

    const body = await this.fetchText(parsedUrl.toString(), { Accept: 'text/html, text/markdown, text/plain;q=0.9' });
    const looksLikeHtml = /<(html|head|body|article|main|p|h1)\b/i.test(body);

    if (!looksLikeHtml) {
      const md = extractMarkdownPoints(body);
      const title = md.headings[0] || parsedUrl.hostname;
      const summary = md.paragraphs.slice(0, 2).join(' ').slice(0, 900) || body.slice(0, 500);
      return {
        kind: 'markdown',
        url: parsedUrl.toString(),
        title,
        suggestedTopic: title.slice(0, 180),
        recommendedStyle: 'explainer',
        recommendedRecipe: 'ai-tech-digest',
        summary,
        keyPoints: [...md.bullets, ...md.headings].slice(0, 10),
        headings: md.headings,
        excerpt: body.slice(0, 4000),
        metadata: { host: parsedUrl.hostname },
        provenanceSource: {
          title,
          url: parsedUrl.toString(),
          sourceType: 'article',
          publisher: parsedUrl.hostname,
          notes: `Ingested markdown/text source at ${new Date().toISOString()}.`
        }
      };
    }

    const parsed = stripHtmlToStructuredText(body);
    const title = parsed.title || parsedUrl.hostname;
    const summary = [parsed.description, ...parsed.paragraphs.slice(0, 2)].filter(Boolean).join(' ').slice(0, 900);
    const keyPoints = [...parsed.headings.slice(0, 5), ...parsed.paragraphs.slice(0, 5)].slice(0, 10);

    return {
      kind: 'webpage',
      url: parsedUrl.toString(),
      title,
      suggestedTopic: title.slice(0, 180),
      recommendedStyle: 'explainer',
      recommendedRecipe: 'ai-tech-digest',
      summary: summary || parsed.plainText.slice(0, 600),
      keyPoints,
      headings: parsed.headings,
      excerpt: parsed.plainText.slice(0, 4000),
      metadata: { host: parsedUrl.hostname },
      provenanceSource: {
        title,
        url: parsedUrl.toString(),
        sourceType: 'article',
        publisher: parsedUrl.hostname,
        notes: `Ingested web article at ${new Date().toISOString()}.`
      }
    };
  }

  ingestText({ title, text, sourceUrl = null } = {}) {
    const cleanText = String(text || '').trim();
    if (!cleanText || cleanText.length < 40) {
      throw new Error('Provide at least 40 characters of source text or markdown');
    }
    const md = extractMarkdownPoints(cleanText);
    const resolvedTitle = String(title || md.headings[0] || cleanText.split(/[.!?\n]/)[0] || 'Custom Source Brief').trim().slice(0, 180);
    const keyPoints = [...md.bullets, ...md.headings, ...md.paragraphs].slice(0, 10);
    const safeUrl = sourceUrl ? assertSafePublicUrl(sourceUrl).toString() : null;

    return {
      kind: 'text',
      url: safeUrl,
      title: resolvedTitle,
      suggestedTopic: resolvedTitle,
      recommendedStyle: 'explainer',
      recommendedRecipe: 'ai-tech-digest',
      summary: (md.paragraphs.slice(0, 2).join(' ') || cleanText).slice(0, 900),
      keyPoints,
      headings: md.headings,
      excerpt: cleanText.slice(0, 4000),
      metadata: { characterCount: cleanText.length },
      provenanceSource: safeUrl
        ? {
            title: resolvedTitle,
            url: safeUrl,
            sourceType: 'article',
            publisher: new URL(safeUrl).hostname,
            notes: 'User-provided source brief.'
          }
        : null
    };
  }
}

module.exports = {
  SourceIngestService,
  assertSafePublicUrl,
  isPublicIpAddress,
  stripHtmlToStructuredText,
  extractMarkdownPoints
};

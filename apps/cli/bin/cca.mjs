#!/usr/bin/env node
// cca — Content Creation Agent CLI (plan §15.3). Zero-dependency (Node 20+ fetch).
//   cca auth login <url> <token>
//   cca channel list | create | use | mode
//   cca provider test
//   cca approve <productionId>          (approval — publishing is the scheduler's job)
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';

const CONFIG_PATH = path.join(os.homedir(), '.cca', 'config.json');

function loadConfig() {
  try { return JSON.parse(fs.readFileSync(CONFIG_PATH, 'utf8')); } catch { return null; }
}
function saveConfig(cfg) {
  fs.mkdirSync(path.dirname(CONFIG_PATH), { recursive: true });
  fs.writeFileSync(CONFIG_PATH, JSON.stringify(cfg, null, 2));
}
function die(msg) { console.error(`✕ ${msg}`); process.exit(1); }

async function api(pathname, method = 'GET', body) {
  const cfg = loadConfig();
  if (!cfg?.apiUrl || !cfg?.token) die('not logged in — run: cca auth login <url> <token>');
  const res = await fetch(`${cfg.apiUrl}${pathname}`, {
    method,
    headers: { 'content-type': 'application/json', authorization: `Bearer ${cfg.token}` },
    body: body ? JSON.stringify(body) : undefined
  });
  const text = await res.text();
  let data; try { data = JSON.parse(text); } catch { data = { raw: text }; }
  if (!res.ok) die(data?.error || `API ${res.status}`);
  return data;
}

const [,, cmd, sub, ...rest] = process.argv;
// --key value | --flag | positional (first bare token)
const args = { positional: undefined };
for (let i = 0; i < rest.length; i++) {
  const a = rest[i];
  if (a.startsWith('--')) {
    const next = rest[i + 1];
    if (next !== undefined && !next.startsWith('--')) { args[a.slice(2)] = next; i++; }
    else args[a.slice(2)] = true;
  } else if (args.positional === undefined) {
    args.positional = a;
  }
}

switch (`${cmd || 'help'} ${sub || ''}`.trim()) {
  case 'auth login': {
    const url = rest[0] || die('usage: cca auth login <api-url> <api-token>');
    const token = rest[1] || die('usage: cca auth login <api-url> <api-token>');
    saveConfig({ apiUrl: url.replace(/\/$/, ''), token });
    const me = await api('/api/auth/me');
    console.log(`✓ logged in as ${me.user?.email} (${me.user?.role})`);
    break;
  }
  case 'auth logout': {
    fs.rmSync(CONFIG_PATH, { force: true });
    console.log('✓ logged out');
    break;
  }
  case 'channel list': {
    const { channels } = await api('/api/channels');
    for (const c of channels) {
      console.log(`  ${c.id}  ${c.name.padEnd(24)} ${c.mode_id.padEnd(20)} ${c.status}`);
    }
    console.log(`  ${channels.length} channel(s)`);
    break;
  }
  case 'channel create': {
    // One engine per mode since the harness restructure, so there is no
    // harness to pick — the mode IS the engine (audit BE-12/BE-13: the old
    // `--harness stickman_svg` flag and the `stickman_code` default were
    // legacy aliases that no longer name anything a user should type).
    const name = args.name || args.positional || die('usage: cca channel create --name "..." --mode stickman');
    const mode = args.mode || 'stickman';
    const res = await api('/api/channels', 'POST', {
      name, mode_id: mode,
      formats: [{ format: 'short', max_duration_seconds: 60, aspect_ratio: '9:16', targets: ['youtube'] }]
    });
    console.log(`✓ channel created: ${res.channel.id} (${res.channel.slug})`);
    break;
  }
  case 'channel use': {
    const cfg = loadConfig() || {};
    cfg.activeChannel = rest[0] || die('usage: cca channel use <channelId>');
    saveConfig(cfg);
    console.log(`✓ active channel: ${cfg.activeChannel}`);
    break;
  }
  case 'channel mode': {
    const channelId = rest[0] || die('usage: cca channel mode <id> --mode b_roll --confirm');
    if (!args.mode) die('--mode required');
    if (!args.confirm) die('mode switch is explicit — add --confirm');
    const res = await api(`/api/channels/${channelId}/mode`, 'POST', {
      mode_id: args.mode, confirm: true, reason: 'via CLI'
    });
    console.log(`✓ switched to ${res.channel.mode_id}/${res.channel.harness_id}`);
    break;
  }
  case 'channel export': {
    const channelId = rest[0] || die('usage: cca channel export <id> [--out file.json]');
    const bundle = await api(`/api/channels/${channelId}/export`);
    const out = args.out || `cca-channel-${Date.now()}.json`;
    fs.writeFileSync(out, JSON.stringify(bundle, null, 2));
    console.log(`✓ exported "${bundle.channel.name}" (mode ${bundle.channel.mode_id}, ${bundle.formats.length} format(s), ${bundle.provider_bindings.length} provider binding(s)) → ${out}`);
    console.log('  secrets are never included — reconnect provider keys after import if the target instance differs');
    break;
  }
  case 'channel import': {
    const file = rest[0] || die('usage: cca channel import <file.json> [--name-suffix " copy"]');
    let bundle;
    try { bundle = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { die(`cannot read bundle: ${file}`); }
    const res = await api('/api/channels/import', 'POST', { ...bundle, name_suffix: args['name-suffix'] || undefined });
    console.log(`✓ imported as ${res.id} (${res.name})`);
    if (res.bound_providers?.length) console.log(`  providers bound: ${res.bound_providers.join(', ')}`);
    if (res.missing_providers?.length) console.log(`  ⚠ provider configs not found on this instance: ${res.missing_providers.join(', ')}`);
    break;
  }
  case 'provider test': {
    const { providers } = await api('/api/providers');
    const target = providers.find(p => p.id === (rest[0] || ''));
    if (!target) die(`provider not found; ids: ${providers.map(p => p.id).join(', ')}`);
    const res = await api(`/api/providers/${target.id}/test`, 'POST');
    console.log(res.ok ? `✓ ${target.label} ok (${res.latencyMs}ms)` : `✕ ${target.label}: ${res.error}`);
    break;
  }
  case 'approve': {
    // approval and publishing are separate gates; the command names say
    // which one runs (audit BE-12: `publish` used to call approve and
    // print a ✓ that read as "it published")
    const cfg = loadConfig();
    const channelId = cfg?.activeChannel || die('set an active channel first: cca channel use <id>');
    const productionId = rest[0] || die('usage: cca approve <productionId>');
    const res = await api(`/api/channels/${channelId}/productions/${productionId}/approve`, 'POST', { notes: 'approved via CLI' });
    console.log(`✓ approved; ${res.targets?.length || 0} publish target(s) queued for their scheduled slot`);
    if (res.skipped?.length) console.log(`  skipped: ${res.skipped.map(s => `${s.platform} (${s.reason})`).join('; ')}`);
    break;
  }
  case 'clips': {
    // Clip Studio from the terminal (audit IN-05). The subcommand is
    // argv[3] (outer `sub`); rest holds only the arguments. The old
    // `const [sub, arg] = rest` shadowed the real subcommand with the
    // first argument, so `cca clips add <url>` and `cca clips show <id>`
    // never matched and always fell through to the usage error.
    const arg = rest[0];
    if (!sub || sub === 'list') {
      const { channels } = await api('/api/channels');
      const ch = channels[0];
      if (!ch) { console.log('no channels yet'); break; }
      const { imports } = await api(`/api/clips?channelId=${ch.id}`);
      if (!imports.length) { console.log('no imports yet — try: cca clips add <youtube-url>'); break; }
      for (const i of imports) console.log(`${i.id}  ${String(i.status).padEnd(9)} ${i.clip_count ?? 0} clips  ${i.title || i.source_url}`);
      break;
    }
    if (sub === 'add') {
      if (!arg) { die('usage: cca clips add <youtube-url>'); break; }
      const { channels } = await api('/api/channels');
      if (!channels.length) { console.log('no channels yet'); break; }
      const res = await api('/api/clips', 'POST', { url: arg, channelId: channels[0].id });
      console.log(`✓ import ${res.id} queued — poll with: cca clips show ${res.id}`);
      break;
    }
    if (sub === 'show') {
      if (!arg) { die('usage: cca clips show <importId>'); break; }
      const { channels } = await api('/api/channels');
      const ch = channels[0];
      if (!ch) { console.log('no channels yet'); break; }
      const imp = await api(`/api/clips/${arg}?channelId=${ch.id}`);
      console.log(`${imp.status}: ${imp.clips?.length ?? 0} clips`);
      for (const c of imp.clips || []) console.log(`  ${c.start_seconds}s–${c.end_seconds}s  score ${Number(c.score).toFixed(1)}  ${c.title || ''}`);
      break;
    }
    die('usage: cca clips [list|add <url>|show <importId>]');
    break;
  }
  case 'status': {
    const { channels } = await api('/api/channels');
    const analytics = await api('/api/analytics/global');
    console.log(`  channels: ${channels.length}  ·  30d views: ${analytics?.totals?.views ?? '—'}`);
    break;
  }
  case 'backup': {
    const res = await api('/api/admin/backup', 'POST');
    const rows = Object.values(res.rows || {});
    const total = rows.reduce((a, b) => a + b, 0);
    if (args.download) {
      // a bare --download passes no --out: args.out is undefined and the
      // old ternary handed writeFileSync(undefined) → TypeError
      const out = (args.out === true || args.out === undefined) ? path.basename(res.file) : args.out;
      fs.writeFileSync(out, JSON.stringify(res, null, 2));
      console.log(`✓ metadata → ${out}`);
    }
    console.log(`✓ backup written on the server: ${res.file}`);
    console.log(`  ${total} rows across ${Object.keys(res.rows || {}).length} tables (db only — copy the data/ directory for media)`);
    break;
  }
  case 'backups': {
    const { backups } = await api('/api/admin/backups');
    if (!backups.length) { console.log('  no backups yet — run: cca backup'); break; }
    for (const b of backups) console.log(`  ${b.name.padEnd(52)} ${(b.bytes / 1024).toFixed(1).padStart(9)} KB  ${b.created_at}`);
    break;
  }
  case 'restore': {
    const file = rest[0] || die('usage: cca restore <file.json> (path relative to the server data/backups dir)');
    if (!args.confirm) die('restore REPLACES the whole database — add --confirm');
    const res = await api('/api/admin/restore', 'POST', { file });
    const rows = Object.values(res.restored || {});
    console.log(`✓ restored ${rows.reduce((a, b) => a + b, 0)} rows across ${Object.keys(res.restored || {}).length} tables`);
    break;
  }
  case 'retention': {
    const { settings } = await api('/api/settings');
    const keys = Object.entries(settings).filter(([k]) => k.startsWith('retention.') && k !== 'retention.last_run');
    for (const [k, v] of keys) console.log(`  ${k.padEnd(44)} ${v.value} days`);
    const last = settings['retention.last_run'];
    if (last) console.log(`  last run: ${last.value}`);
    break;
  }
  case 'webhook':
  case 'webhook list':
  case 'webhook test': {
    if (sub !== 'list' && sub !== 'test') {
      console.log(`usage: cca webhook list | cca webhook test <id>`);
      break;
    }
    if (sub === 'list') {
      const { webhooks, events } = await api('/api/webhooks');
      if (!webhooks.length) { console.log('  no webhooks — add one in Settings → Webhooks'); break; }
      for (const w of webhooks) {
        console.log(`  ${w.id}  ${String(w.url).slice(0, 52).padEnd(54)} ${w.events.join(',')} ${w.active ? '' : '(paused)'}`);
      }
      console.log(`  available events: ${events.join(', ')}`);
    } else {
      const id = rest[0] || die('usage: cca webhook test <webhookId>');
      const res = await api(`/api/webhooks/${id}/test`, 'POST');
      console.log(res.queued ? `✓ test ping queued (${res.queued} delivery)` : '⚠ no delivery queued — webhook inactive or event filtered');
    }
    break;
  }
  default:
    console.log(`cca — Content Creation Agent CLI

  auth login <url> <token>     store the API URL + scoped token (~/.cca/config.json)
  auth logout                  clear the stored login
  channel list                 every channel with its mode lock
  channel create --name "…" --mode stickman         create a channel (mode = engine)
  channel use <id>             set the active channel
  channel mode <id> --mode kinetic --confirm   validated mode switch
  channel export <id> [--out f]   channel config bundle (no secrets)
  channel import <f.json>         clone a channel from a bundle
  provider test <configId>     run a provider connection test
  approve <productionId>          approve → queued publish targets (needs write token)
  clips [list|add|show]       Clip Studio imports and clips
  status                       studio summary
  backup                       write a full DB backup on the server (admin)
  backups                      list server backups
  restore <file> --confirm     replace the DB from a backup (admin, destructive)
  retention                    show data retention policy
  webhook list | test <id>     manage webhooks`);
}

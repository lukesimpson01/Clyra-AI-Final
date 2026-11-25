/* View Tracker: a snapshot of a public creator's recent posts and their views, read with yt-dlp (no login, public data
   only). The client keeps the snapshots and works out what changed between them. */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

const REPO = fileURLToPath(new URL('../../../../', import.meta.url));
const MAX_POSTS = 30;

/** The same downloader the clipper uses: the bundled yt-dlp with a Python 3.10+ interpreter, else one on PATH. */
function ytdlp() {
  const binary = [process.env.CLYRA_YTDLP_BIN, join(REPO, '.clyra', 'bin', 'yt-dlp')].find((path) => path && existsSync(path));
  const python = [process.env.CLYRA_YTDLP_PYTHON, join(homedir(), '.local', 'bin', 'python3.11'), '/opt/homebrew/bin/python3.11', '/usr/local/bin/python3.11']
    .find((path) => path && existsSync(path));
  if (binary && python) return [python, binary];
  if (binary) return [binary];
  return ['yt-dlp'];
}

function run(args, timeoutMs = 75_000) {
  const [command, ...prefix] = ytdlp();
  return new Promise((resolve, reject) => {
    const child = spawn(command, [...prefix, ...args], { stdio: ['ignore', 'pipe', 'pipe'] });
    let out = '', err = '';
    child.stdout.on('data', (chunk) => { out += chunk; });
    child.stderr.on('data', (chunk) => { err += chunk; });
    const timer = setTimeout(() => { child.kill('SIGKILL'); reject(new Error('The platform took too long to answer. Try again in a moment.')); }, timeoutMs);
    child.on('error', (error) => { clearTimeout(timer); reject(new Error(`The downloader could not start: ${error.message}`)); });
    child.on('close', (code) => { clearTimeout(timer); code === 0 ? resolve(out) : reject(new Error(plainError(err))); });
  });
}

function plainError(stderr) {
  const text = String(stderr || '').toLowerCase();
  if (text.includes('private')) return 'That account or post is private.';
  if (text.includes('not exist') || text.includes('unavailable') || text.includes('404')) return 'That account or post could not be found.';
  if (text.includes('login') || text.includes('sign in') || text.includes('rate')) return 'The platform asked for a sign-in or slowed us down. Try again later.';
  return (String(stderr || '').trim().split('\n').filter(Boolean).at(-1) || 'The platform did not answer.').replace(/^ERROR:\s*/, '').slice(0, 200);
}

/** Where to read from, given what the person typed and which platform they picked. */
export function trackerTarget(platform, raw) {
  const input = String(raw || '').trim();
  if (!input) throw new Error('Paste a username or a link.');
  const handle = input.replace(/^@/, '').replace(/\s+/g, '');
  if (platform === 'Instagram' || /instagram\.com/i.test(input)) {
    throw new Error("Instagram only shows posts to signed-in visitors, and Clyra doesn't sign in for you. Track the creator's YouTube or TikTok instead.");
  }
  if (platform === 'TikTok' || /tiktok\.com/i.test(input)) {
    if (/^https?:\/\//i.test(input)) return { platform: 'TikTok', url: input };
    return { platform: 'TikTok', url: `https://www.tiktok.com/@${encodeURIComponent(handle)}` };
  }
  if (/^https?:\/\//i.test(input)) {
    const url = new URL(input);
    /* A channel page lists its uploads under /videos; a watch or shorts link is a single post. */
    if (/\/(@[^/]+|channel\/[^/]+|c\/[^/]+|user\/[^/]+)\/?$/.test(url.pathname)) url.pathname = url.pathname.replace(/\/?$/, '/videos');
    return { platform: 'YouTube', url: url.toString() };
  }
  return { platform: 'YouTube', url: `https://www.youtube.com/@${encodeURIComponent(handle)}/videos` };
}

const post = (entry) => ({
  id: String(entry.id || entry.url || ''),
  title: String(entry.title || entry.description || 'Untitled').replace(/\s+/g, ' ').slice(0, 140),
  views: Number.isFinite(Number(entry.view_count)) ? Number(entry.view_count) : null,
  likes: Number.isFinite(Number(entry.like_count)) ? Number(entry.like_count) : null,
  duration: Number(entry.duration) || null,
  url: String(entry.webpage_url || entry.url || ''),
  thumbnail: String(entry.thumbnail || entry.thumbnails?.at?.(-1)?.url || ''),
  uploaded: String(entry.upload_date || ''),
});

/** One snapshot: the account (or post) and its most recent posts with their current views. */
export async function trackerSnapshot(platform, raw) {
  const target = trackerTarget(platform, raw);
  const data = JSON.parse(await run(['--flat-playlist', '--dump-single-json', '--playlist-end', String(MAX_POSTS), '--no-warnings', target.url]));
  const entries = Array.isArray(data.entries) ? data.entries.filter(Boolean) : [data];
  const posts = entries.map(post).filter((item) => item.id);
  if (!posts.length) throw new Error('No public posts were found there.');
  return {
    platform: target.platform,
    url: target.url,
    name: String(data.channel || data.uploader || data.title || raw).replace(/ - Videos$/i, '').slice(0, 80),
    followers: Number(data.channel_follower_count) || null,
    takenAt: new Date().toISOString(),
    posts,
  };
}

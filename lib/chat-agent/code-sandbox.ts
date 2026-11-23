import fs from "node:fs";
import path from "node:path";
import os from "node:os";
import { spawn } from "node:child_process";
import type { CodeDeps } from "./agent";

/**
 * The folder a Chat coding conversation builds in, and the four things the agent may do to it. Everything is confined to `root`:
 * paths are resolved and checked (including through symlinks), commands come from a short allowlist with no inline code and no
 * reaching outside the folder, and on macOS each command also runs under a sandbox profile that only lets it write inside the
 * folder and temporary directories. The folder is a normal project folder, so it can be opened in Vibe Coder afterwards.
 */

const MAX_FILE_BYTES = 600_000;
const MAX_FILES = 400;
const MAX_OUTPUT = 200_000;
const RUN_TIMEOUT_MS = 90_000;
const SKIP_DIRS = new Set(["node_modules", ".git", ".cache", ".home", "dist", "build", ".next"]);
const ALLOWED = new Set([
  "node", "npm", "npx", "python3", "python", "pip3", "pip", "git", "ls", "cat", "echo", "mkdir", "cp", "mv", "rm", "touch",
  "head", "tail", "grep", "wc", "sort", "pwd", "chmod", "tsc", "sed", "diff", "true", "false", "test", "which", "env",
]);
/** Words that can run other code or reach the network from inside an allowed command. */
const REFUSED_WORDS = /\b(?:sudo|su|ssh|scp|curl|wget|nc|ncat|osascript|open|launchctl|kill|killall|pkill|shutdown|reboot|dd|mkfs|diskutil|chown|crontab|defaults|security)\b/;

export function safeConversationId(id: string) {
  return String(id).replace(/[^a-zA-Z0-9_-]/g, "").slice(0, 64) || "chat";
}

/** `relativePath` resolved inside `root`, or null when it would land anywhere else (including by a symlink). */
export function resolveInside(root: string, relativePath: string): string | null {
  const text = String(relativePath ?? "").trim();
  if (!text || text.includes("\0") || path.isAbsolute(text) || text.startsWith("~")) return null;
  const resolved = path.resolve(root, text);
  const rootReal = fs.realpathSync(root);
  if (resolved !== root && !resolved.startsWith(root + path.sep)) return null;
  // The deepest part that already exists must really live inside the folder (a symlink could point out).
  let probe = resolved;
  while (!fs.existsSync(probe) && probe !== root) probe = path.dirname(probe);
  const probeReal = fs.realpathSync(probe);
  if (probeReal !== rootReal && !probeReal.startsWith(rootReal + path.sep)) return null;
  return resolved;
}

function splitSegments(command: string): string[] {
  return command.split(/\n|&&|\|\||;|\|/).map((part) => part.trim()).filter(Boolean);
}

function tokens(segment: string): string[] {
  const out: string[] = [];
  const pattern = /"([^"]*)"|'([^']*)'|(\S+)/g;
  let match: RegExpExecArray | null;
  while ((match = pattern.exec(segment))) out.push(match[1] ?? match[2] ?? match[3] ?? "");
  return out;
}

/** Why a command may not run, or null when it may. */
export function refuseCommand(command: string): string | null {
  const text = command.trim();
  if (!text) return "The command is empty.";
  if (text.length > 1500) return "The command is too long.";
  if (/`|\$\(|<\(|>\(/.test(text)) return "Command substitution is not allowed.";
  if (/(^|[^\w])(?:\/(?:etc|usr|var|Users|System|Library|Volumes|private|bin|sbin|opt|root|home)\b|~)/.test(text.replace(/https?:\/\/\S+/g, ""))) return "Commands stay inside the project folder.";
  if (REFUSED_WORDS.test(text)) return "That command is not allowed here.";
  if (/(^|\s)\.\.(\/|\s|$)|\/\.\.\//.test(text)) return "Commands stay inside the project folder.";
  if (/>\s*\/(?!dev\/null)/.test(text)) return "Commands stay inside the project folder.";
  for (const segment of splitSegments(text)) {
    const words = tokens(segment).filter((word) => !/^[A-Za-z_][A-Za-z0-9_]*=/.test(word));
    const head = words[0];
    if (!head) continue;
    const name = path.basename(head);
    if (!ALLOWED.has(name)) return `"${name}" is not on the list of commands Chat may run (${[...ALLOWED].slice(0, 12).join(", ")}…).`;
    if ((name === "node" || name === "python3" || name === "python") && words.some((word) => /^-(?:e|c|p|-eval|-print)$/.test(word))) return "Run a file instead of inline code.";
    if (name === "rm" && words.some((word) => /^-[a-zA-Z]*[rRf]/.test(word)) && words.some((word) => word === "." || word === "./" || word === "*")) return "That would clear the whole project folder.";
    if (name === "git" && words.some((word) => /^(?:push|remote|config|credential|clone|fetch|pull)$/.test(word))) return "Git is limited to local commits here.";
    if (name === "npm" && words.some((word) => /^(?:publish|login|adduser|token|config|link|exec)$/.test(word))) return "That npm command is not allowed here.";
    if ((name === "pip" || name === "pip3") && words.some((word) => /^(?:--user|--break-system-packages)$/.test(word))) return "Install into a virtual environment inside the project instead.";
  }
  return null;
}

/** Every folder above `dir`: a process must be able to list them to find where it is (getcwd), though not read the files in them. */
function ancestors(dir: string) {
  const out: string[] = [];
  for (let current = path.dirname(dir); current !== path.dirname(current); current = path.dirname(current)) out.push(current);
  return out;
}

/** Everything under `base` except the path to `keep`, as deny rules: other projects, chats, keys and settings stay unreadable. */
function denyAround(base: string, keep: string): string[] {
  const rules: string[] = [];
  let entries: fs.Dirent[] = [];
  try { entries = fs.readdirSync(base, { withFileTypes: true }); } catch { return rules; }
  for (const entry of entries) {
    const full = path.join(base, entry.name);
    if (full === keep) continue;
    if (entry.isDirectory() && (keep === full || keep.startsWith(full + path.sep))) rules.push(...denyAround(full, keep));
    else rules.push(`(deny file-read-data file-write* (subpath ${JSON.stringify(full)}))`);
  }
  return rules;
}

function sandboxProfile(root: string) {
  const real = fs.realpathSync(root);
  const home = os.homedir();
  const clyraData = path.join(home, "Library", "Application Support", "Clyra");
  const deny = [
    ...[".ssh", ".aws", ".gnupg", "Library/Keychains", ".config", ".netrc", ".zsh_history", ".bash_history"].map((rel) => `(deny file-read-data file-write* (subpath ${JSON.stringify(path.join(home, rel))}))`),
    ...(real.startsWith(clyraData + path.sep) ? denyAround(clyraData, real) : [`(deny file-read-data file-write* (subpath ${JSON.stringify(clyraData)}))`]),
  ].join("\n");
  return `(version 1)
(allow default)
(deny file-write*)
${deny}
(allow file-read* file-write* (subpath ${JSON.stringify(real)}) (subpath ${JSON.stringify(root)}))
(allow file-write* (subpath "/private/tmp") (subpath "/private/var/folders") (subpath "/dev"))`;
}

function runCommand(root: string, command: string, signal?: AbortSignal): Promise<{ ok: boolean; code: number | null; output: string; timedOut: boolean }> {
  return new Promise((resolve) => {
    const home = path.join(root, ".home");
    fs.mkdirSync(home, { recursive: true });
    const env: NodeJS.ProcessEnv = {
      PATH: process.env.PATH ?? "/usr/local/bin:/usr/bin:/bin:/opt/homebrew/bin",
      HOME: home,
      TMPDIR: process.env.TMPDIR,
      LANG: "en_US.UTF-8",
      CI: "1",
      npm_config_cache: path.join(root, ".cache", "npm"),
      npm_config_update_notifier: "false",
      npm_config_fund: "false",
      npm_config_audit: "false",
      PIP_CACHE_DIR: path.join(root, ".cache", "pip"),
      NO_COLOR: "1",
    };
    const useSandbox = process.platform === "darwin" && fs.existsSync("/usr/bin/sandbox-exec");
    const child = useSandbox
      ? spawn("/usr/bin/sandbox-exec", ["-p", sandboxProfile(root), "/bin/zsh", "-c", command], { cwd: root, env, detached: true })
      : spawn(process.platform === "win32" ? "cmd.exe" : "/bin/sh", process.platform === "win32" ? ["/d", "/s", "/c", command] : ["-c", command], { cwd: root, env, detached: process.platform !== "win32" });
    let output = "";
    let timedOut = false;
    let done = false;
    const append = (chunk: Buffer) => { if (output.length < MAX_OUTPUT) output += chunk.toString("utf8"); };
    child.stdout?.on("data", append);
    child.stderr?.on("data", append);
    const stop = () => { try { if (child.pid && process.platform !== "win32") process.kill(-child.pid, "SIGKILL"); else child.kill("SIGKILL"); } catch { /* already gone */ } };
    const timer = setTimeout(() => { timedOut = true; stop(); }, RUN_TIMEOUT_MS);
    const abort = () => stop();
    signal?.addEventListener("abort", abort, { once: true });
    const finish = (code: number | null) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", abort);
      resolve({ ok: code === 0 && !timedOut, code, output, timedOut });
    };
    child.on("error", (error) => { output += `\n${error.message}`; finish(null); });
    child.on("close", (code) => finish(code));
  });
}

function listTree(root: string): string[] {
  const files: string[] = [];
  const walk = (dir: string) => {
    if (files.length >= MAX_FILES) return;
    for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
      if (entry.name.startsWith(".") && entry.name !== ".env.example") continue;
      if (entry.isDirectory()) { if (!SKIP_DIRS.has(entry.name)) walk(path.join(dir, entry.name)); }
      else if (entry.isFile()) files.push(path.relative(root, path.join(dir, entry.name)));
      if (files.length >= MAX_FILES) return;
    }
  };
  walk(root);
  return files.sort();
}

export function createCodeDeps(rawRoot: string): CodeDeps {
  fs.mkdirSync(rawRoot, { recursive: true });
  const root = path.resolve(rawRoot);
  return {
    root,
    writeFile: (relativePath, content) => {
      const target = resolveInside(root, relativePath);
      if (!target || target === root) return { ok: false, error: "That path is outside the project folder." };
      if (/(^|\/)\.(?:git|home|cache)(\/|$)/.test(path.relative(root, target))) return { ok: false, error: "That folder is managed for you." };
      if (Buffer.byteLength(content, "utf8") > MAX_FILE_BYTES) return { ok: false, error: "That file is too large." };
      try {
        const existed = fs.existsSync(target);
        const before = existed ? fs.readFileSync(target, "utf8") : "";
        fs.mkdirSync(path.dirname(target), { recursive: true });
        fs.writeFileSync(target, content, "utf8");
        const oldLines = before ? before.split("\n").length : 0;
        const newLines = content ? content.split("\n").length : 0;
        return { ok: true, created: !existed, lines: newLines, added: Math.max(0, newLines - oldLines) || (existed ? 0 : newLines), removed: Math.max(0, oldLines - newLines) };
      } catch (error) {
        return { ok: false, error: error instanceof Error ? error.message : "The file could not be written." };
      }
    },
    readFile: (relativePath) => {
      const target = resolveInside(root, relativePath);
      if (!target) return null;
      try { const stat = fs.statSync(target); return stat.isFile() && stat.size <= MAX_FILE_BYTES ? fs.readFileSync(target, "utf8") : null; } catch { return null; }
    },
    listFiles: () => { try { return listTree(root); } catch { return []; } },
    run: async (command, signal) => {
      const refused = refuseCommand(command);
      if (refused) return { ok: false, code: null, output: "", timedOut: false, refused };
      return runCommand(root, command, signal);
    },
  };
}

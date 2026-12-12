import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_MODEL = 'happywan';
export const DEFAULT_POLL_INTERVAL_SEC = 10;
export const DEFAULT_TIMEOUT_SEC = 1800;

export const ALLOWED_CONFIG_KEYS = new Set([
  'ak',
  'endpoint',
  'model',
  'resolution',
  'ratio',
  'duration',
  'audio',
  'outputFormat',
  'watermark',
  'returnLastFrame',
  'pollInterval',
  'timeout',
]);

const KEY_ALIASES = {
  ak: 'ak',
  'api-key': 'ak',
  apiKey: 'ak',
  apikey: 'ak',
  endpoint: 'endpoint',
  'base-url': 'endpoint',
  baseUrl: 'endpoint',
  base_url: 'endpoint',
  model: 'model',
  resolution: 'resolution',
  ratio: 'ratio',
  duration: 'duration',
  audio: 'audio',
  'output-format': 'outputFormat',
  outputFormat: 'outputFormat',
  output_format: 'outputFormat',
  format: 'outputFormat',
  watermark: 'watermark',
  'return-last-frame': 'returnLastFrame',
  returnLastFrame: 'returnLastFrame',
  return_last_frame: 'returnLastFrame',
  'poll-interval': 'pollInterval',
  pollInterval: 'pollInterval',
  poll_interval: 'pollInterval',
  timeout: 'timeout',
};

export function normalizeConfigKey(rawKey) {
  return KEY_ALIASES[rawKey] ?? null;
}

export function getConfigPath() {
  if (process.env.HAPPYWAN_CONFIG) {
    return path.resolve(process.env.HAPPYWAN_CONFIG);
  }
  const xdgConfigHome = process.env.XDG_CONFIG_HOME;
  const baseDir = xdgConfigHome ? xdgConfigHome : path.join(os.homedir(), '.config');
  return path.join(baseDir, 'happywan', 'config.json');
}

export async function loadConfig(configPath = getConfigPath()) {
  try {
    const raw = await fs.readFile(configPath, 'utf8');
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
      return {};
    }
    return parsed;
  } catch (err) {
    if (err && err.code === 'ENOENT') {
      return {};
    }
    throw new Error(`读取配置文件失败 (${configPath}): ${err.message}`);
  }
}

export async function saveConfig(config, configPath = getConfigPath()) {
  const dir = path.dirname(configPath);
  await fs.mkdir(dir, { recursive: true, mode: 0o700 });
  const content = `${JSON.stringify(config, null, 2)}\n`;
  await fs.writeFile(configPath, content, { encoding: 'utf8', mode: 0o600 });
  try {
    await fs.chmod(configPath, 0o600);
  } catch {
    // Ignore chmod failures on non-POSIX filesystems
  }
  return configPath;
}

export function maskSecret(secret) {
  if (!secret || typeof secret !== 'string') return '';
  if (secret.length <= 8) return '*'.repeat(secret.length);
  return `${secret.slice(0, 4)}${'*'.repeat(Math.min(12, secret.length - 8))}${secret.slice(-4)}`;
}

export function resolveApiKey(cliAk, config = {}) {
  if (cliAk && cliAk.trim()) {
    return { value: cliAk.trim(), source: 'cli (--ak)' };
  }
  const envCandidates = [
    ['HAPPYWAN_AK', process.env.HAPPYWAN_AK],
    ['HAPPYWAN_API_KEY', process.env.HAPPYWAN_API_KEY],
    ['DASHSCOPE_API_KEY', process.env.DASHSCOPE_API_KEY],
  ];
  for (const [name, val] of envCandidates) {
    if (val && val.trim()) {
      return { value: val.trim(), source: `env (${name})` };
    }
  }
  if (config.ak && String(config.ak).trim()) {
    return { value: String(config.ak).trim(), source: `config (${getConfigPath()})` };
  }
  return { value: '', source: 'none' };
}

export function resolveEndpoint(cliEndpoint, config = {}) {
  if (cliEndpoint && cliEndpoint.trim()) {
    return { value: cliEndpoint.trim().replace(/\/+$/, ''), source: 'cli (--endpoint)' };
  }
  const envCandidates = [
    ['HAPPYWAN_ENDPOINT', process.env.HAPPYWAN_ENDPOINT],
    ['HAPPYWAN_BASE_URL', process.env.HAPPYWAN_BASE_URL],
  ];
  for (const [name, val] of envCandidates) {
    if (val && val.trim()) {
      return { value: val.trim().replace(/\/+$/, ''), source: `env (${name})` };
    }
  }
  const saved = config.endpoint || config.baseUrl;
  if (saved && String(saved).trim()) {
    return {
      value: String(saved).trim().replace(/\/+$/, ''),
      source: `config (${getConfigPath()})`,
    };
  }
  return { value: '', source: 'none' };
}

export function coerceConfigValue(key, rawValue) {
  if (rawValue === undefined || rawValue === null) {
    throw new Error(`配置项 ${key} 缺少值`);
  }
  const str = String(rawValue).trim();
  switch (key) {
    case 'ak':
      if (!str) throw new Error(`配置项 ${key} 不能为空`);
      return str;
    case 'model':
      if (str !== DEFAULT_MODEL) {
        throw new Error(`model 当前仅支持 ${DEFAULT_MODEL}，当前值: ${str}`);
      }
      return str;
    case 'endpoint':
      if (!/^https?:\/\//i.test(str)) {
        throw new Error(`endpoint 必须以 http:// 或 https:// 开头，当前值: ${str}`);
      }
      return str.replace(/\/+$/, '');
    case 'resolution': {
      const upper = str.toUpperCase();
      if (!['480P', '720P', '1080P'].includes(upper)) {
        throw new Error(`resolution 可选值为 480P / 720P / 1080P，当前值: ${str}`);
      }
      return upper;
    }
    case 'ratio': {
      const lower = str.toLowerCase();
      const allowed = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'];
      if (!allowed.includes(lower)) {
        throw new Error(`ratio 可选值为 ${allowed.join(' / ')}，当前值: ${str}`);
      }
      return lower;
    }
    case 'outputFormat': {
      const lower = str.toLowerCase();
      if (!['mp4', 'mov'].includes(lower)) {
        throw new Error(`output-format 可选值为 mp4 / mov，当前值: ${str}`);
      }
      return lower;
    }
    case 'duration': {
      const num = Number(str);
      if (!Number.isInteger(num) || (num !== -1 && (num < 2 || num > 45))) {
        throw new Error(`duration 必须为 -1 或 [2, 45] 范围内的整数，当前值: ${str}`);
      }
      return num;
    }
    case 'pollInterval':
    case 'timeout': {
      const num = Number(str);
      if (!Number.isFinite(num) || num <= 0) {
        throw new Error(`${key} 必须为正数（秒），当前值: ${str}`);
      }
      return num;
    }
    case 'audio':
    case 'watermark':
    case 'returnLastFrame': {
      const lower = str.toLowerCase();
      if (['true', '1', 'yes', 'on'].includes(lower)) return true;
      if (['false', '0', 'no', 'off'].includes(lower)) return false;
      throw new Error(`${key} 必须为布尔值 (true/false)，当前值: ${str}`);
    }
    default:
      return str;
  }
}

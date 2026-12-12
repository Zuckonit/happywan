import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';

export const TERMINAL_STATUSES = new Set(['SUCCEEDED', 'FAILED', 'CANCELED', 'UNKNOWN']);

export class ApiError extends Error {
  constructor(message, { status, code, requestId, body } = {}) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.code = code;
    this.requestId = requestId;
    this.body = body;
  }
}

export function buildSubmitUrl(baseUrl) {
  return `${baseUrl.replace(/\/+$/, '')}/services/aigc/video-generation/video-synthesis`;
}

export function buildTaskUrl(baseUrl, taskId) {
  return `${baseUrl.replace(/\/+$/, '')}/tasks/${encodeURIComponent(taskId)}`;
}

async function parseJsonResponse(res) {
  const text = await res.text();
  let data = null;
  if (text) {
    try {
      data = JSON.parse(text);
    } catch {
      data = null;
    }
  }

  if (!res.ok) {
    const code =
      data?.code || data?.output?.code || data?.error?.type || data?.error?.code || `HTTP_${res.status}`;
    const msg =
      data?.message ||
      data?.output?.message ||
      data?.error?.message ||
      (text ? text.slice(0, 500) : res.statusText || 'Unknown error');
    const requestId = data?.request_id || data?.innerRequestId;
    throw new ApiError(`API 请求失败 (${res.status} ${code}): ${msg}`, {
      status: res.status,
      code,
      requestId,
      body: data ?? text,
    });
  }

  if (data === null) {
    throw new ApiError(`接口返回非 JSON 内容: ${text.slice(0, 300)}`, {
      status: res.status,
      body: text,
    });
  }

  // Some relays return HTTP 200 with error code/message
  if (data.code && !data.output) {
    throw new ApiError(`API 错误 (${data.code}): ${data.message || 'Unknown error'}`, {
      status: res.status,
      code: data.code,
      requestId: data.request_id,
      body: data,
    });
  }

  return data;
}

export async function submitTask({ baseUrl, ak, payload, signal, fetchImpl = fetch }) {
  const url = buildSubmitUrl(baseUrl);
  const res = await fetchImpl(url, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ak}`,
      'X-DashScope-Async': 'enable',
    },
    body: JSON.stringify(payload),
    signal,
  });
  return parseJsonResponse(res);
}

export async function queryTask({ baseUrl, ak, taskId, signal, fetchImpl = fetch }) {
  const url = buildTaskUrl(baseUrl, taskId);
  const res = await fetchImpl(url, {
    method: 'GET',
    headers: {
      'Content-Type': 'application/json',
      Authorization: `Bearer ${ak}`,
    },
    signal,
  });
  return parseJsonResponse(res);
}

function sleep(ms, signal) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(signal.reason || new Error('Aborted'));
      return;
    }
    const timer = setTimeout(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    }, ms);
    const onAbort = () => {
      clearTimeout(timer);
      reject(signal.reason || new Error('Aborted'));
    };
    signal?.addEventListener('abort', onAbort, { once: true });
  });
}

export async function pollTask({
  baseUrl,
  ak,
  taskId,
  intervalSec = 10,
  timeoutSec = 1800,
  maxTransientErrors = 5,
  onTick,
  signal,
  fetchImpl = fetch,
}) {
  const startTime = Date.now();
  const deadline = startTime + timeoutSec * 1000;
  let attempt = 0;
  let transientErrors = 0;

  while (true) {
    attempt += 1;
    let data;
    try {
      data = await queryTask({ baseUrl, ak, taskId, signal, fetchImpl });
      transientErrors = 0;
    } catch (err) {
      const isTransient =
        !(err instanceof ApiError) ||
        (err.status && (err.status >= 500 || err.status === 429 || err.status === 408));
      transientErrors += 1;
      if (!isTransient || transientErrors > maxTransientErrors) {
        throw err;
      }
      if (onTick) {
        onTick({
          attempt,
          elapsedSec: Math.round((Date.now() - startTime) / 1000),
          status: 'RETRYING',
          error: err.message,
        });
      }
      if (Date.now() >= deadline) {
        throw new Error(`轮询任务超时 (${timeoutSec}s)，最后一次错误: ${err.message}`);
      }
      await sleep(intervalSec * 1000, signal);
      continue;
    }

    const status = data?.output?.task_status || 'UNKNOWN';
    const elapsedSec = Math.round((Date.now() - startTime) / 1000);
    if (onTick) {
      onTick({ attempt, elapsedSec, status, data });
    }

    if (TERMINAL_STATUSES.has(status)) {
      return data;
    }

    if (Date.now() >= deadline) {
      throw new Error(
        `轮询任务超时 (${timeoutSec}s)，当前状态: ${status}。可稍后用 \`happywan status ${taskId}\` 继续查询。`
      );
    }

    const remainingMs = deadline - Date.now();
    await sleep(Math.min(intervalSec * 1000, Math.max(200, remainingMs)), signal);
  }
}

export async function downloadFile({ url, destPath, signal, fetchImpl = fetch }) {
  const res = await fetchImpl(url, { method: 'GET', signal });
  if (!res.ok) {
    throw new Error(`下载失败 (HTTP ${res.status}): ${url}`);
  }
  const absPath = path.resolve(destPath);
  await fsp.mkdir(path.dirname(absPath), { recursive: true });

  if (res.body) {
    const nodeStream = Readable.fromWeb(res.body);
    await pipeline(nodeStream, fs.createWriteStream(absPath));
  } else {
    const buf = Buffer.from(await res.arrayBuffer());
    await fsp.writeFile(absPath, buf);
  }

  const stat = await fsp.stat(absPath);
  return {
    path: absPath,
    bytes: stat.size,
    contentType: res.headers.get('content-type') || '',
  };
}

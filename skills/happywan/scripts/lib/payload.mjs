import fs from 'node:fs/promises';
import path from 'node:path';
import { DEFAULT_MODEL } from './config.mjs';

export const VALID_MODELS = ['happywan', 'happywan-prime', 'happywan-prime-us'];
export const VALID_TASK_TYPES = ['auto', 'reference', 'edit', 'extend'];
export const VALID_RESOLUTIONS = ['480P', '720P', '1080P'];
export const VALID_RATIOS = ['adaptive', '21:9', '16:9', '4:3', '1:1', '3:4', '9:16'];
export const VALID_OUTPUT_FORMATS = ['mp4', 'mov'];
export const VALID_MEDIA_TYPES = [
  'first_frame',
  'last_frame',
  'reference_image',
  'reference_video',
  'reference_audio',
];

const IMAGE_MIME_BY_EXT = {
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.png': 'image/png',
  '.bmp': 'image/bmp',
  '.webp': 'image/webp',
  '.heic': 'image/heic',
  '.heif': 'image/heif',
  '.tif': 'image/tiff',
  '.tiff': 'image/tiff',
  '.gif': 'image/gif',
};

const AUDIO_MIME_BY_EXT = {
  '.wav': 'audio/wav',
  '.mp3': 'audio/mp3',
};

const MAX_IMAGE_BYTES = 30 * 1024 * 1024;
const MAX_AUDIO_BYTES = 15 * 1024 * 1024;

export function isRemoteOrDataUrl(value) {
  return /^(https?:\/\/|oss:\/\/|data:)/i.test(value);
}

export async function resolveMediaUrl(type, rawValue) {
  const value = String(rawValue ?? '').trim();
  if (!value) {
    throw new Error(`媒体素材 (${type}) 的 URL 或路径不能为空`);
  }
  if (isRemoteOrDataUrl(value)) {
    return { url: value, encodedFromFile: null };
  }

  // Treat as local file path
  const resolvedPath = path.resolve(value);
  let stat;
  try {
    stat = await fs.stat(resolvedPath);
  } catch {
    throw new Error(
      `媒体素材 (${type}) 既不是有效的 URL (http/https/oss/data)，也找不到本地文件: ${value}`
    );
  }

  if (!stat.isFile()) {
    throw new Error(`媒体素材路径不是文件: ${resolvedPath}`);
  }

  if (type === 'reference_video') {
    throw new Error(
      `reference_video 不支持本地文件 Base64 上传，请提供公网 HTTP(S) URL 或 OSS URL (当前传入: ${value})`
    );
  }

  const ext = path.extname(resolvedPath).toLowerCase();
  const isAudio = type === 'reference_audio';
  const mimeMap = isAudio ? AUDIO_MIME_BY_EXT : IMAGE_MIME_BY_EXT;
  const maxBytes = isAudio ? MAX_AUDIO_BYTES : MAX_IMAGE_BYTES;
  const mime = mimeMap[ext];

  if (!mime) {
    const supported = Object.keys(mimeMap).join(', ');
    throw new Error(`不支持的本地${isAudio ? '音频' : '图像'}格式 "${ext}" (${value})，支持: ${supported}`);
  }

  if (stat.size > maxBytes) {
    const limitMb = Math.round(maxBytes / (1024 * 1024));
    const sizeMb = (stat.size / (1024 * 1024)).toFixed(2);
    throw new Error(
      `本地文件过大 (${sizeMb} MB > ${limitMb} MB): ${resolvedPath}。大文件请先上传为公网 URL 或 OSS URL。`
    );
  }

  const buf = await fs.readFile(resolvedPath);
  const dataUri = `data:${mime};base64,${buf.toString('base64')}`;
  return { url: dataUri, encodedFromFile: resolvedPath, sizeBytes: stat.size };
}

export async function parseJsonOrFile(raw, flagName) {
  if (raw === undefined || raw === null) return undefined;
  let text = String(raw).trim();
  if (text.startsWith('@')) {
    const filePath = path.resolve(text.slice(1));
    try {
      text = await fs.readFile(filePath, 'utf8');
    } catch (err) {
      throw new Error(`读取 ${flagName} 文件失败 (${filePath}): ${err.message}`);
    }
  }
  try {
    return JSON.parse(text);
  } catch (err) {
    throw new Error(`解析 ${flagName} JSON 失败: ${err.message}`);
  }
}

export function parseTypedMediaSpec(spec) {
  const str = String(spec ?? '').trim();
  const idx = str.indexOf(':');
  if (idx <= 0) {
    throw new Error(
      `--media 参数格式应为 <type>:<url_or_path>，例如 reference_image:https://...，当前值: ${spec}`
    );
  }
  const type = str.slice(0, idx).trim();
  const url = str.slice(idx + 1).trim();
  if (!VALID_MEDIA_TYPES.includes(type)) {
    throw new Error(
      `无效的 media type "${type}"，可选值: ${VALID_MEDIA_TYPES.join(', ')}`
    );
  }
  if (!url) {
    throw new Error(`--media "${spec}" 缺少 URL 或文件路径`);
  }
  return { type, url };
}

export async function buildSynthesisPayload(opts, config = {}) {
  const warnings = [];
  const validate = opts.validate !== false;

  // 1. Model
  const model = (opts.model || config.model || DEFAULT_MODEL).trim();
  if (validate && !VALID_MODELS.includes(model)) {
    warnings.push(
      `模型 "${model}" 不在官方已知列表 (${VALID_MODELS.join(', ')}) 中，将原样透传给接口。`
    );
  }

  // 2. Prompt
  let prompt = opts.prompt;
  if (opts.promptFile) {
    const filePath = path.resolve(opts.promptFile);
    try {
      prompt = await fs.readFile(filePath, 'utf8');
    } catch (err) {
      throw new Error(`读取 prompt 文件失败 (${filePath}): ${err.message}`);
    }
  }
  if (typeof prompt === 'string') {
    prompt = prompt.trim();
    if (prompt.length > 25000) {
      warnings.push(`prompt 长度为 ${prompt.length} 字符，超过官方 25000 字符上限，超出部分将被服务端截断。`);
    }
  }

  // 3. Media items
  const rawMedia = [];
  if (opts.mediaJson) {
    const parsed = await parseJsonOrFile(opts.mediaJson, '--media-json');
    if (!Array.isArray(parsed)) {
      throw new Error('--media-json 必须是 JSON 数组，例如 [{"type":"first_frame","url":"..."}]');
    }
    for (const item of parsed) {
      if (!item || typeof item !== 'object' || !item.type || !item.url) {
        throw new Error('--media-json 数组中的每个元素必须包含 type 和 url 字段');
      }
      rawMedia.push({ type: String(item.type), url: String(item.url) });
    }
  }

  if (Array.isArray(opts.media)) {
    for (const spec of opts.media) {
      rawMedia.push(parseTypedMediaSpec(spec));
    }
  }
  if (opts.firstFrame) {
    rawMedia.push({ type: 'first_frame', url: opts.firstFrame });
  }
  if (opts.lastFrame) {
    rawMedia.push({ type: 'last_frame', url: opts.lastFrame });
  }
  if (Array.isArray(opts.refImage)) {
    for (const u of opts.refImage) {
      rawMedia.push({ type: 'reference_image', url: u });
    }
  }
  if (Array.isArray(opts.refVideo)) {
    for (const u of opts.refVideo) {
      rawMedia.push({ type: 'reference_video', url: u });
    }
  }
  if (Array.isArray(opts.refAudio)) {
    for (const u of opts.refAudio) {
      rawMedia.push({ type: 'reference_audio', url: u });
    }
  }

  const media = [];
  for (const item of rawMedia) {
    if (validate && !VALID_MEDIA_TYPES.includes(item.type)) {
      throw new Error(
        `无效的 media.type "${item.type}"，可选值: ${VALID_MEDIA_TYPES.join(', ')}`
      );
    }
    const resolved = await resolveMediaUrl(item.type, item.url);
    media.push({ type: item.type, url: resolved.url });
  }

  // 4. Input object
  const input = {};
  if (prompt) {
    input.prompt = prompt;
  }
  if (media.length > 0) {
    input.media = media;
  }

  if (opts.extraInput) {
    const extra = await parseJsonOrFile(opts.extraInput, '--extra-input');
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) {
      throw new Error('--extra-input 必须是 JSON 对象');
    }
    Object.assign(input, extra);
  }

  // 5. Parameters
  const taskType = (opts.taskType ?? 'auto').trim().toLowerCase();
  const resolutionRaw = opts.resolution ?? config.resolution ?? '1080P';
  const resolution = String(resolutionRaw).trim().toUpperCase();

  const ratioExplicit = opts.ratio !== undefined;
  let ratio = String(opts.ratio ?? config.ratio ?? 'adaptive').trim().toLowerCase();

  const durationExplicit = opts.duration !== undefined;
  let duration = opts.duration ?? config.duration ?? -1;
  if (typeof duration === 'string') {
    const parsedDur = Number(duration);
    if (!Number.isFinite(parsedDur)) {
      throw new Error(`--duration 必须是整数，当前值: ${opts.duration}`);
    }
    duration = parsedDur;
  }

  // Smart defaults for edit / extend when user didn't explicitly override
  if (taskType === 'edit') {
    if (!ratioExplicit) ratio = 'adaptive';
    if (!durationExplicit) duration = -1;
  } else if (taskType === 'extend') {
    if (!ratioExplicit) ratio = 'adaptive';
  }

  const audio = opts.audio !== undefined ? opts.audio : config.audio !== undefined ? config.audio : true;
  const outputFormatRaw = opts.outputFormat ?? config.outputFormat;
  const outputFormat = outputFormatRaw ? String(outputFormatRaw).trim().toLowerCase() : undefined;
  const returnLastFrame =
    opts.returnLastFrame !== undefined ? opts.returnLastFrame : config.returnLastFrame;
  const watermark = opts.watermark !== undefined ? opts.watermark : config.watermark;

  const parameters = {
    reference_task_type: taskType,
    resolution,
    ratio,
    duration,
    audio,
  };
  if (returnLastFrame !== undefined) {
    parameters.return_last_frame = Boolean(returnLastFrame);
  }
  if (outputFormat !== undefined) {
    parameters.output_format = outputFormat;
  }
  if (watermark !== undefined) {
    parameters.watermark = Boolean(watermark);
  }

  if (opts.extraParams) {
    const extra = await parseJsonOrFile(opts.extraParams, '--extra-params');
    if (!extra || typeof extra !== 'object' || Array.isArray(extra)) {
      throw new Error('--extra-params 必须是 JSON 对象');
    }
    Object.assign(parameters, extra);
  }

  // 6. Validation against official HappyWan API spec
  if (validate) {
    validatePayload({ input, parameters }, warnings);
  }

  return {
    payload: {
      model,
      input,
      parameters,
    },
    warnings,
  };
}

export function validatePayload({ input, parameters }, warnings = []) {
  const hasPrompt = typeof input.prompt === 'string' && input.prompt.trim().length > 0;
  const media = Array.isArray(input.media) ? input.media : [];

  if (!hasPrompt && media.length === 0) {
    throw new Error('input.prompt 和 input.media 必填其一（请传入 --prompt 或至少一个媒体参数）');
  }

  // Count media by type
  const counts = {
    first_frame: 0,
    last_frame: 0,
    reference_image: 0,
    reference_video: 0,
    reference_audio: 0,
  };
  for (const item of media) {
    if (item.type in counts) {
      counts[item.type] += 1;
    }
  }

  const hasFrameMedia = counts.first_frame > 0 || counts.last_frame > 0;
  const hasRefMedia =
    counts.reference_image > 0 || counts.reference_video > 0 || counts.reference_audio > 0;

  if (hasFrameMedia && hasRefMedia) {
    throw new Error(
      'first_frame / last_frame 与 reference_image / reference_video / reference_audio 互斥，不能在同一请求中混用'
    );
  }
  if (counts.first_frame > 1) throw new Error('first_frame 最多传入 1 张');
  if (counts.last_frame > 1) throw new Error('last_frame 最多传入 1 张');
  if (counts.reference_image > 50) {
    throw new Error(`reference_image 最多 50 张，当前传入 ${counts.reference_image} 张`);
  }
  if (counts.reference_video > 10) {
    throw new Error(`reference_video 最多 10 段，当前传入 ${counts.reference_video} 段`);
  }
  if (counts.reference_audio > 10) {
    throw new Error(`reference_audio 最多 10 段，当前传入 ${counts.reference_audio} 段`);
  }

  // Parameters validation
  const { reference_task_type: taskType, resolution, ratio, duration, output_format: outputFormat } =
    parameters;

  if (!VALID_TASK_TYPES.includes(taskType)) {
    throw new Error(
      `reference_task_type 无效: "${taskType}"，可选值: ${VALID_TASK_TYPES.join(', ')}`
    );
  }
  if (!VALID_RESOLUTIONS.includes(resolution)) {
    throw new Error(
      `resolution 无效: "${resolution}"，可选值: ${VALID_RESOLUTIONS.join(', ')}`
    );
  }
  if (!VALID_RATIOS.includes(ratio)) {
    throw new Error(`ratio 无效: "${ratio}"，可选值: ${VALID_RATIOS.join(', ')}`);
  }
  if (!Number.isInteger(duration) || (duration !== -1 && (duration < 2 || duration > 45))) {
    throw new Error(
      `duration 无效: ${duration}，必须为 -1（智能时长）或 [2, 45] 范围内的整数`
    );
  }
  if (outputFormat !== undefined && !VALID_OUTPUT_FORMATS.includes(outputFormat)) {
    throw new Error(
      `output_format 无效: "${outputFormat}"，可选值: ${VALID_OUTPUT_FORMATS.join(', ')}`
    );
  }

  // Task-type specific constraints
  if (hasFrameMedia && taskType !== 'auto') {
    throw new Error(
      `使用 first_frame / last_frame（图生视频）时，reference_task_type 必须为 auto（当前为 ${taskType}）`
    );
  }
  if (taskType === 'edit') {
    if (ratio !== 'adaptive') {
      throw new Error(`视频编辑任务 (edit) 的 ratio 必须为 adaptive（当前为 ${ratio}）`);
    }
    if (duration !== -1) {
      throw new Error(`视频编辑任务 (edit) 的 duration 必须为 -1（当前为 ${duration}）`);
    }
    if (counts.reference_video === 0) {
      throw new Error('视频编辑任务 (edit) 必须至少传入 1 个 reference_video');
    }
  }
  if (taskType === 'extend') {
    if (ratio !== 'adaptive') {
      throw new Error(`视频延长任务 (extend) 的 ratio 必须为 adaptive（当前为 ${ratio}）`);
    }
    if (counts.reference_video === 0) {
      throw new Error('视频延长任务 (extend) 必须至少传入 1 个 reference_video');
    }
  }
  if (taskType === 'reference' && !hasRefMedia) {
    warnings.push('reference_task_type 为 reference，但未传入任何 reference_* 媒体素材。');
  }
}

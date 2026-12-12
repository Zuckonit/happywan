import fs from 'node:fs/promises';
import path from 'node:path';
import {
  ALLOWED_CONFIG_KEYS,
  DEFAULT_MODEL,
  DEFAULT_POLL_INTERVAL_SEC,
  DEFAULT_TIMEOUT_SEC,
  coerceConfigValue,
  getConfigPath,
  loadConfig,
  maskSecret,
  normalizeConfigKey,
  resolveApiKey,
  resolveEndpoint,
  saveConfig,
} from './config.mjs';
import {
  ApiError,
  buildSubmitUrl,
  downloadFile,
  pollTask,
  queryTask,
  submitTask,
} from './api.mjs';
import { buildSynthesisPayload } from './payload.mjs';

const CLI_VERSION = '1.0.0';

const VALUE_OPTIONS = new Map([
  ['--ak', 'ak'],
  ['--api-key', 'ak'],
  ['--endpoint', 'endpoint'],
  ['--base-url', 'endpoint'],
  ['-m', 'model'],
  ['--model', 'model'],
  ['-p', 'prompt'],
  ['--prompt', 'prompt'],
  ['--prompt-file', 'promptFile'],
  ['--first-frame', 'firstFrame'],
  ['--last-frame', 'lastFrame'],
  ['--media-json', 'mediaJson'],
  ['-t', 'taskType'],
  ['--task-type', 'taskType'],
  ['--reference-task-type', 'taskType'],
  ['-r', 'resolution'],
  ['--resolution', 'resolution'],
  ['--ratio', 'ratio'],
  ['-d', 'duration'],
  ['--duration', 'duration'],
  ['--output-format', 'outputFormat'],
  ['--format', 'outputFormat'],
  ['--extra-input', 'extraInput'],
  ['--extra-params', 'extraParams'],
  ['--interval', 'interval'],
  ['--poll-interval', 'interval'],
  ['--timeout', 'timeout'],
  ['-o', 'out'],
  ['--out', 'out'],
  ['--download-dir', 'downloadDir'],
]);

const ARRAY_OPTIONS = new Map([
  ['--ref-image', 'refImage'],
  ['--ref-video', 'refVideo'],
  ['--ref-audio', 'refAudio'],
  ['--media', 'media'],
]);

const BOOLEAN_OPTIONS = new Map([
  ['--audio', ['audio', true]],
  ['--no-audio', ['audio', false]],
  ['--return-last-frame', ['returnLastFrame', true]],
  ['--no-return-last-frame', ['returnLastFrame', false]],
  ['--watermark', ['watermark', true]],
  ['--no-watermark', ['watermark', false]],
  ['-w', ['wait', true]],
  ['--wait', ['wait', true]],
  ['--no-wait', ['wait', false]],
  ['--download', ['download', true]],
  ['--no-last-frame', ['skipLastFrameDownload', true]],
  ['--dry-run', ['dryRun', true]],
  ['--no-validate', ['validate', false]],
  ['-j', ['json', true]],
  ['--json', ['json', true]],
  ['--reveal', ['reveal', true]],
  ['-h', ['help', true]],
  ['--help', ['help', true]],
  ['-v', ['version', true]],
  ['--version', ['version', true]],
]);

export function parseCliArgs(argv) {
  const opts = {
    refImage: [],
    refVideo: [],
    refAudio: [],
    media: [],
  };
  const positionals = [];

  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i];
    if (token === '--') {
      positionals.push(...argv.slice(i + 1));
      break;
    }

    if (!token.startsWith('-') || token === '-') {
      positionals.push(token);
      continue;
    }

    let flag = token;
    let inlineValue;
    const eqIdx = token.indexOf('=');
    if (eqIdx > 0) {
      flag = token.slice(0, eqIdx);
      inlineValue = token.slice(eqIdx + 1);
    }

    if (BOOLEAN_OPTIONS.has(flag)) {
      const [key, defaultVal] = BOOLEAN_OPTIONS.get(flag);
      if (inlineValue !== undefined) {
        const lower = inlineValue.toLowerCase();
        if (['true', '1', 'yes'].includes(lower)) opts[key] = true;
        else if (['false', '0', 'no'].includes(lower)) opts[key] = false;
        else throw new Error(`布尔选项 ${flag} 的值无效: ${inlineValue}`);
      } else {
        opts[key] = defaultVal;
      }
      continue;
    }

    if (VALUE_OPTIONS.has(flag)) {
      const key = VALUE_OPTIONS.get(flag);
      let val = inlineValue;
      if (val === undefined) {
        if (i + 1 >= argv.length) {
          throw new Error(`选项 ${flag} 缺少参数值`);
        }
        i += 1;
        val = argv[i];
      }
      opts[key] = val;
      continue;
    }

    if (ARRAY_OPTIONS.has(flag)) {
      const key = ARRAY_OPTIONS.get(flag);
      let val = inlineValue;
      if (val === undefined) {
        if (i + 1 >= argv.length) {
          throw new Error(`选项 ${flag} 缺少参数值`);
        }
        i += 1;
        val = argv[i];
      }
      opts[key].push(val);
      continue;
    }

    throw new Error(`未知选项: ${flag}（运行 happywan --help 查看用法）`);
  }

  return { positionals, opts };
}

function getHelpText() {
  return `HappyWan 视频生成 CLI (v${CLI_VERSION})
参数规范对齐: 阿里云百炼 HappyWan 视频生成 API 参考

用法:
  happywan <command> [options]

子命令:
  config <action>        管理 Endpoint、AK 和默认参数
    set-endpoint <url>   保存接口 Endpoint 到本地配置（不含 /services/... 或 /tasks/... 路径）
    clear-endpoint       清除已保存的 Endpoint
    set-ak [ak]          保存 AK 到本地配置（不传值则安全交互输入）
    clear-ak             清除已保存的 AK
    set <key> <value>    设置配置项 (endpoint, ak, model, resolution, ratio, duration, audio, output-format, watermark, return-last-frame, poll-interval, timeout)
    get <key>            查看单个配置项
    unset <key>          删除配置项
    show                 查看当前所有配置与 Endpoint/AK 来源
    path                 打印配置文件路径

  submit | create        提交视频生成任务（默认立即返回 task_id）
  generate | gen | run   提交任务并轮询等待完成（等价于 submit --wait）
  status | get <task_id> 查询任务状态（加 --wait 可持续轮询直到完成）
  download | dl <task_id> 下载已完成任务的视频（及尾帧图）

提交/生成参数:
  -m, --model <name>             模型名称: happywan (默认) | happywan-prime | happywan-prime-us
  -p, --prompt <text>            文本提示词（最多 25000 字符，与媒体参数至少填一项）
      --prompt-file <path>       从文本文件读取提示词
      --first-frame <url|path>   首帧图像（支持 HTTP/HTTPS/OSS URL、data URI 或本地图片）
      --last-frame <url|path>    尾帧图像（支持 HTTP/HTTPS/OSS URL、data URI 或本地图片）
      --ref-image <url|path>     参考图像（可重复传入，最多 50 张，支持本地图片转 Base64）
      --ref-video <url>          参考视频（可重复传入，最多 10 段，仅支持 HTTP/HTTPS/OSS URL）
      --ref-audio <url|path>     参考音频（可重复传入，最多 10 段，支持本地 wav/mp3 转 Base64）
      --media <type:url|path>    通用媒体项（可重复，保持顺序），type 为 first_frame/last_frame/reference_image/reference_video/reference_audio
      --media-json <json|@file>  直接传入完整 media JSON 数组（支持 @file.json）

  -t, --task-type <type>         任务类型 (reference_task_type): auto (默认) | reference | edit | extend
  -r, --resolution <res>         分辨率: 1080P (默认) | 720P | 480P
      --ratio <ratio>            宽高比: adaptive (默认) | 21:9 | 16:9 | 4:3 | 1:1 | 3:4 | 9:16
  -d, --duration <sec>           时长(秒): -1 (默认，智能时长) 或 2~45 的整数
      --audio / --no-audio       是否生成音频（默认 true）
      --return-last-frame        返回生成视频尾帧图 (JPEG)
      --output-format <fmt>      输出格式: mp4 (默认) | mov
      --watermark                添加水印（默认 false）
      --extra-input <json|@file> 额外合并到 input 的 JSON 对象
      --extra-params <json|@file> 额外合并到 parameters 的 JSON 对象

轮询、下载与通用选项:
  -w, --wait                     轮询等待任务完成
      --interval <sec>           轮询间隔秒数（默认 ${DEFAULT_POLL_INTERVAL_SEC}）
      --timeout <sec>            轮询超时秒数（默认 ${DEFAULT_TIMEOUT_SEC}）
  -o, --out <path>               下载视频保存到指定文件或目录
      --download                 下载视频到当前目录（可配合 --download-dir <dir>）
      --no-last-frame            下载时跳过尾帧图 (last_frame_url)
      --endpoint <url>           临时覆盖接口 Endpoint（也可使用 --base-url）
      --ak <key>                 临时覆盖 AK（优先级: --ak > 环境变量 > 本地配置）
      --dry-run                  仅打印即将发送的请求，不实际调用接口
      --no-validate              跳过本地参数校验（用于测试中转站扩展参数）
  -j, --json                     以纯 JSON 格式输出到 stdout（进度日志输出到 stderr）
  -h, --help                     显示帮助信息
  -v, --version                  显示版本号

Endpoint / AK 读取优先级:
  Endpoint: --endpoint/--base-url > 环境变量 (HAPPYWAN_ENDPOINT / HAPPYWAN_BASE_URL) > 配置文件
  AK:       --ak/--api-key        > 环境变量 (HAPPYWAN_AK / HAPPYWAN_API_KEY / DASHSCOPE_API_KEY) > 配置文件
  配置文件: ${getConfigPath()}

常用示例:
  # 1. 配置 Endpoint 与 AK（首次使用必填）
  happywan config set-endpoint https://<你的接口域名>/api/v1
  happywan config set-ak sk-your-ak-here

  # 2. 文生视频（提交并立即返回 task_id）
  happywan submit -p "一只小猫在月光下的屋顶上奔跑，城市霓虹灯闪烁" -r 1080P -d 5

  # 3. 查询结果 / 等待并下载
  happywan status <task_id>
  happywan status <task_id> --wait -o ./cat.mp4

  # 4. 一步生成并下载
  happywan gen -p "日落海边奔跑的金毛犬" -r 720P --ratio 16:9 -d 5 --return-last-frame -o ./dog.mp4

  # 5. 首尾帧生视频（支持本地图片自动转 Base64）
  happywan gen -p "平滑过渡" --first-frame ./start.png --last-frame ./end.png -d 5

  # 6. 全能参考生视频
  happywan gen -t reference -p "图1拿着图2在视频1的场景中跳舞" \\
    --ref-image ./girl.jpg --ref-image ./guitar.png --ref-video https://example.com/scene.mp4 -d 8

  # 7. 视频编辑 / 视频延长
  happywan gen -t edit -p "将整个画面转换为黏土风格" --ref-video https://example.com/src.mp4
  happywan gen -t extend -p "将视频1向后延长，镜头缓缓拉远" --ref-video https://example.com/src.mp4 -d 5
`;
}

function readSecretFromStdin(promptText) {
  return new Promise((resolve, reject) => {
    if (!process.stdin.isTTY) {
      let data = '';
      process.stdin.setEncoding('utf8');
      process.stdin.on('data', (chunk) => {
        data += chunk;
      });
      process.stdin.on('end', () => resolve(data.trim()));
      process.stdin.on('error', reject);
      return;
    }

    process.stderr.write(promptText);
    const stdin = process.stdin;
    const wasRaw = stdin.isRaw;
    stdin.setRawMode(true);
    stdin.resume();
    stdin.setEncoding('utf8');

    let value = '';
    const cleanup = () => {
      stdin.setRawMode(Boolean(wasRaw));
      stdin.pause();
      stdin.removeListener('data', onData);
    };

    const onData = (ch) => {
      if (ch === '\r' || ch === '\n' || ch === '\u0004') {
        cleanup();
        process.stderr.write('\n');
        resolve(value.trim());
      } else if (ch === '\u0003') {
        cleanup();
        process.stderr.write('\n');
        reject(new Error('已取消输入'));
      } else if (ch === '\u007f' || ch === '\b') {
        if (value.length > 0) {
          value = value.slice(0, -1);
          process.stderr.write('\b \b');
        }
      } else {
        value += ch;
        process.stderr.write('*');
      }
    };

    stdin.on('data', onData);
  });
}

function sanitizePayloadForPreview(payload) {
  const cloned = structuredClone(payload);
  if (Array.isArray(cloned?.input?.media)) {
    cloned.input.media = cloned.input.media.map((item) => {
      if (typeof item.url === 'string' && item.url.startsWith('data:') && item.url.length > 120) {
        const commaIdx = item.url.indexOf(',');
        const header = commaIdx > 0 ? item.url.slice(0, commaIdx + 1) : item.url.slice(0, 40);
        return {
          ...item,
          url: `${header}<base64 ${item.url.length - header.length} chars>`,
        };
      }
      return item;
    });
  }
  return cloned;
}

function formatBytes(bytes) {
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(1)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(2)} MB`;
}

async function resolveDownloadPaths(taskData, opts) {
  const output = taskData?.output || {};
  const taskId = output.task_id || 'happywan_video';
  const ext = (output.output_format || 'mp4').toLowerCase();

  let videoPath;
  if (opts.out) {
    const absOut = path.resolve(opts.out);
    let isDir = false;
    try {
      const stat = await fs.stat(absOut);
      isDir = stat.isDirectory();
    } catch {
      isDir = opts.out.endsWith(path.sep) || opts.out.endsWith('/');
    }
    videoPath = isDir ? path.join(absOut, `${taskId}.${ext}`) : absOut;
  } else {
    const dir = path.resolve(opts.downloadDir || '.');
    videoPath = path.join(dir, `${taskId}.${ext}`);
  }

  let lastFramePath = null;
  if (output.last_frame_url && !opts.skipLastFrameDownload) {
    const parsed = path.parse(videoPath);
    lastFramePath = path.join(parsed.dir, `${parsed.name}_last_frame.jpg`);
  }

  return { videoPath, lastFramePath };
}

async function maybeDownloadResult(taskData, opts, io) {
  const shouldDownload = Boolean(opts.out || opts.download || opts.downloadDir);
  if (!shouldDownload) return null;

  const output = taskData?.output || {};
  if (output.task_status !== 'SUCCEEDED' || !output.video_url) {
    return null;
  }

  const { videoPath, lastFramePath } = await resolveDownloadPaths(taskData, opts);
  const downloads = {};

  io.logInfo(`正在下载视频 -> ${videoPath}`);
  downloads.video = await downloadFile({
    url: output.video_url,
    destPath: videoPath,
    fetchImpl: io.fetchImpl,
  });
  io.logInfo(`视频已保存: ${downloads.video.path} (${formatBytes(downloads.video.bytes)})`);

  if (lastFramePath && output.last_frame_url) {
    io.logInfo(`正在下载尾帧图 -> ${lastFramePath}`);
    downloads.lastFrame = await downloadFile({
      url: output.last_frame_url,
      destPath: lastFramePath,
      fetchImpl: io.fetchImpl,
    });
    io.logInfo(`尾帧图已保存: ${downloads.lastFrame.path} (${formatBytes(downloads.lastFrame.bytes)})`);
  }

  return downloads;
}

function printTaskSummary(data, io, downloads = null) {
  const out = data?.output || {};
  const usage = data?.usage;
  const lines = [
    `任务 ID:     ${out.task_id ?? '-'}`,
    `状态:        ${out.task_status ?? '-'}`,
  ];
  if (data?.model) lines.push(`模型:        ${data.model}`);
  if (data?.request_id) lines.push(`Request ID:  ${data.request_id}`);
  if (out.submit_time) lines.push(`提交时间:    ${out.submit_time}`);
  if (out.scheduled_time) lines.push(`开始执行:    ${out.scheduled_time}`);
  if (out.end_time) lines.push(`完成时间:    ${out.end_time}`);
  if (out.output_format) lines.push(`输出格式:    ${out.output_format}`);
  if (usage) {
    const parts = [];
    if (usage.SR) parts.push(`${usage.SR}P`);
    if (usage.ratio) parts.push(usage.ratio);
    if (usage.fps) parts.push(`${usage.fps}fps`);
    if (usage.output_video_duration !== undefined) {
      parts.push(`输出 ${usage.output_video_duration}s`);
    }
    if (usage.input_video_duration) {
      parts.push(`输入 ${usage.input_video_duration}s`);
    }
    if (usage.duration !== undefined) {
      parts.push(`计费总时长 ${usage.duration}s`);
    }
    lines.push(`生成信息:    ${parts.join(' | ')}`);
  }
  if (out.video_url) lines.push(`视频链接:    ${out.video_url}`);
  if (out.last_frame_url) lines.push(`尾帧链接:    ${out.last_frame_url}`);
  if (out.code || out.message) {
    lines.push(`错误码:      ${out.code ?? '-'}`);
    lines.push(`错误信息:    ${out.message ?? '-'}`);
  }
  if (downloads?.video) {
    lines.push(`本地视频:    ${downloads.video.path} (${formatBytes(downloads.video.bytes)})`);
  }
  if (downloads?.lastFrame) {
    lines.push(`本地尾帧:    ${downloads.lastFrame.path} (${formatBytes(downloads.lastFrame.bytes)})`);
  }
  io.stdout(`${lines.join('\n')}\n`);
}

function requireEndpoint(opts, config) {
  const resolved = resolveEndpoint(opts.endpoint, config);
  if (!resolved.value) {
    throw new Error(
      `未配置 Endpoint。请先运行以下任意一种方式设置:\n` +
        `  1) happywan config set-endpoint <你的Endpoint>\n` +
        `  2) export HAPPYWAN_ENDPOINT="<你的Endpoint>"\n` +
        `  3) 命令中传入 --endpoint <你的Endpoint>`
    );
  }
  return resolved;
}

function requireApiKey(opts, config) {
  const resolved = resolveApiKey(opts.ak, config);
  if (!resolved.value) {
    throw new Error(
      `未配置 AK。请先运行以下任意一种方式设置:\n` +
        `  1) happywan config set-ak <你的AK>\n` +
        `  2) export HAPPYWAN_AK="<你的AK>" (或 DASHSCOPE_API_KEY)\n` +
        `  3) 命令中传入 --ak <你的AK>`
    );
  }
  return resolved;
}

async function handleConfigCommand(args, opts, io) {
  const action = args[0] || 'show';
  const configPath = getConfigPath();
  const config = await loadConfig(configPath);

  if (action === 'path') {
    if (opts.json) {
      io.stdout(`${JSON.stringify({ path: configPath }, null, 2)}\n`);
    } else {
      io.stdout(`${configPath}\n`);
    }
    return 0;
  }

  if (action === 'show' || action === 'list') {
    const akInfo = resolveApiKey(opts.ak, config);
    const endpointInfo = resolveEndpoint(opts.endpoint, config);
    const saved = { ...config };
    if (saved.ak && !opts.reveal) {
      saved.ak = maskSecret(saved.ak);
    }

    const summary = {
      configPath,
      effective: {
        endpoint: endpointInfo.value || null,
        endpointSource: endpointInfo.source,
        ak: akInfo.value ? (opts.reveal ? akInfo.value : maskSecret(akInfo.value)) : null,
        akSource: akInfo.source,
        model: config.model || DEFAULT_MODEL,
      },
      saved,
    };

    if (opts.json) {
      io.stdout(`${JSON.stringify(summary, null, 2)}\n`);
    } else {
      const lines = [
        `配置文件:     ${configPath}`,
        `生效 Endpoint: ${summary.effective.endpoint ?? '(未设置)'}  [来源: ${endpointInfo.source}]`,
        `生效 AK:      ${summary.effective.ak ?? '(未设置)'}  [来源: ${akInfo.source}]`,
        `默认模型:     ${summary.effective.model}`,
      ];
      const otherKeys = Object.keys(saved).filter(
        (k) => !['ak', 'endpoint', 'baseUrl', 'model'].includes(k)
      );
      if (otherKeys.length > 0) {
        lines.push('其他默认参数:');
        for (const k of otherKeys) {
          lines.push(`  ${k}: ${JSON.stringify(saved[k])}`);
        }
      }
      io.stdout(`${lines.join('\n')}\n`);
    }
    return 0;
  }

  if (action === 'set-endpoint') {
    const rawUrl = args[1];
    if (!rawUrl) {
      throw new Error('用法: happywan config set-endpoint <url>');
    }
    const coerced = coerceConfigValue('endpoint', rawUrl);
    config.endpoint = coerced;
    delete config.baseUrl;
    await saveConfig(config, configPath);
    if (opts.json) {
      io.stdout(`${JSON.stringify({ ok: true, configPath, endpoint: coerced }, null, 2)}\n`);
    } else {
      io.stdout(`Endpoint 已保存到 ${configPath} (${coerced})\n`);
    }
    return 0;
  }

  if (action === 'clear-endpoint') {
    delete config.endpoint;
    delete config.baseUrl;
    await saveConfig(config, configPath);
    if (opts.json) {
      io.stdout(`${JSON.stringify({ ok: true, configPath, endpoint: null }, null, 2)}\n`);
    } else {
      io.stdout(`已清除配置文件中的 Endpoint (${configPath})\n`);
    }
    return 0;
  }

  if (action === 'set-ak') {
    let ak = args[1];
    if (!ak) {
      ak = await readSecretFromStdin('请输入 AK: ');
    }
    const coerced = coerceConfigValue('ak', ak);
    config.ak = coerced;
    await saveConfig(config, configPath);
    if (opts.json) {
      io.stdout(
        `${JSON.stringify({ ok: true, configPath, ak: maskSecret(coerced) }, null, 2)}\n`
      );
    } else {
      io.stdout(`AK 已保存到 ${configPath} (${maskSecret(coerced)})\n`);
    }
    return 0;
  }

  if (action === 'clear-ak') {
    delete config.ak;
    await saveConfig(config, configPath);
    if (opts.json) {
      io.stdout(`${JSON.stringify({ ok: true, configPath, ak: null }, null, 2)}\n`);
    } else {
      io.stdout(`已清除配置文件中的 AK (${configPath})\n`);
    }
    return 0;
  }

  if (action === 'set') {
    const rawKey = args[1];
    const rawValue = args[2];
    if (!rawKey) {
      throw new Error(
        `用法: happywan config set <key> <value>\n支持的配置项: ${[...ALLOWED_CONFIG_KEYS].join(', ')}`
      );
    }
    const key = normalizeConfigKey(rawKey);
    if (!key) {
      throw new Error(
        `不支持的配置项 "${rawKey}"。支持: ${[...ALLOWED_CONFIG_KEYS].join(', ')}`
      );
    }
    const valueToSet =
      key === 'ak' && rawValue === undefined
        ? await readSecretFromStdin('请输入 AK: ')
        : rawValue;
    const coerced = coerceConfigValue(key, valueToSet);
    config[key] = coerced;
    if (key === 'endpoint') delete config.baseUrl;
    await saveConfig(config, configPath);
    const displayVal = key === 'ak' && !opts.reveal ? maskSecret(coerced) : coerced;
    if (opts.json) {
      io.stdout(`${JSON.stringify({ ok: true, key, value: displayVal, configPath }, null, 2)}\n`);
    } else {
      io.stdout(`已设置 ${key} = ${displayVal} (${configPath})\n`);
    }
    return 0;
  }

  if (action === 'get') {
    const rawKey = args[1];
    if (!rawKey) {
      throw new Error('用法: happywan config get <key>');
    }
    const key = normalizeConfigKey(rawKey);
    if (!key) {
      throw new Error(`不支持的配置项 "${rawKey}"`);
    }
    let val = key === 'endpoint' ? (config.endpoint ?? config.baseUrl) : config[key];
    if (key === 'ak' && val && !opts.reveal) {
      val = maskSecret(val);
    }
    if (opts.json) {
      io.stdout(`${JSON.stringify({ key, value: val ?? null }, null, 2)}\n`);
    } else {
      io.stdout(`${val ?? ''}\n`);
    }
    return 0;
  }

  if (action === 'unset' || action === 'delete' || action === 'rm') {
    const rawKey = args[1];
    if (!rawKey) {
      throw new Error('用法: happywan config unset <key>');
    }
    const key = normalizeConfigKey(rawKey);
    if (!key) {
      throw new Error(`不支持的配置项 "${rawKey}"`);
    }
    delete config[key];
    if (key === 'endpoint') delete config.baseUrl;
    await saveConfig(config, configPath);
    if (opts.json) {
      io.stdout(`${JSON.stringify({ ok: true, unset: key, configPath }, null, 2)}\n`);
    } else {
      io.stdout(`已移除配置项 ${key} (${configPath})\n`);
    }
    return 0;
  }

  throw new Error(
    `未知 config 操作: ${action}。支持: set-endpoint, clear-endpoint, set-ak, clear-ak, set, get, unset, show, path`
  );
}

async function handleSubmitOrGenerate(opts, { defaultWait }, io) {
  const config = await loadConfig();
  const { payload, warnings } = await buildSynthesisPayload(opts, config);

  for (const w of warnings) {
    io.stderr(`[警告] ${w}\n`);
  }

  if (opts.dryRun) {
    const endpointInfo = resolveEndpoint(opts.endpoint, config);
    const akInfo = resolveApiKey(opts.ak, config);
    const preview = {
      method: 'POST',
      url: buildSubmitUrl(endpointInfo.value || '<MISSING_ENDPOINT>'),
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${akInfo.value ? maskSecret(akInfo.value) : '<MISSING_AK>'}`,
        'X-DashScope-Async': 'enable',
      },
      body: opts.json ? payload : sanitizePayloadForPreview(payload),
    };
    io.stdout(`${JSON.stringify(preview, null, 2)}\n`);
    return 0;
  }

  const endpointInfo = requireEndpoint(opts, config);
  const akInfo = requireApiKey(opts, config);
  const baseUrl = endpointInfo.value;
  const submitRes = await submitTask({
    baseUrl,
    ak: akInfo.value,
    payload,
    fetchImpl: io.fetchImpl,
  });

  const taskId = submitRes?.output?.task_id;
  const shouldDownload = Boolean(opts.out || opts.download || opts.downloadDir);
  const shouldWait =
    opts.wait !== undefined ? opts.wait : defaultWait || shouldDownload;

  if (!shouldWait) {
    if (opts.json) {
      io.stdout(`${JSON.stringify(submitRes, null, 2)}\n`);
    } else {
      printTaskSummary(submitRes, io);
      if (taskId) {
        io.stdout(`\n查询状态: happywan status ${taskId}\n`);
        io.stdout(`等待下载: happywan status ${taskId} --wait -o ./${taskId}.mp4\n`);
      }
    }
    return 0;
  }

  if (!taskId) {
    throw new Error(`提交接口未返回 task_id: ${JSON.stringify(submitRes)}`);
  }

  io.logInfo(`任务已提交: ${taskId} (初始状态: ${submitRes?.output?.task_status || 'PENDING'})`);

  const intervalSec = Number(opts.interval ?? config.pollInterval ?? DEFAULT_POLL_INTERVAL_SEC);
  const timeoutSec = Number(opts.timeout ?? config.timeout ?? DEFAULT_TIMEOUT_SEC);

  const finalData = await pollTask({
    baseUrl,
    ak: akInfo.value,
    taskId,
    intervalSec,
    timeoutSec,
    fetchImpl: io.fetchImpl,
    onTick: ({ attempt, elapsedSec, status, error }) => {
      if (status === 'RETRYING') {
        io.logInfo(`[#${attempt} | ${elapsedSec}s] 查询临时失败，将重试: ${error}`);
      } else {
        io.logInfo(`[#${attempt} | ${elapsedSec}s] 任务状态: ${status}`);
      }
    },
  });

  const downloads = await maybeDownloadResult(finalData, opts, io);

  if (opts.json) {
    const outObj = downloads ? { ...finalData, downloads } : finalData;
    io.stdout(`${JSON.stringify(outObj, null, 2)}\n`);
  } else {
    printTaskSummary(finalData, io, downloads);
  }

  return finalData?.output?.task_status === 'SUCCEEDED' ? 0 : 1;
}

async function handleStatusCommand(args, opts, io) {
  const taskId = args[0];
  if (!taskId) {
    throw new Error('缺少 task_id。用法: happywan status <task_id> [--wait] [-o <path>]');
  }
  const config = await loadConfig();
  const baseUrl = requireEndpoint(opts, config).value;
  const akInfo = requireApiKey(opts, config);

  let data;
  if (opts.wait) {
    const intervalSec = Number(opts.interval ?? config.pollInterval ?? DEFAULT_POLL_INTERVAL_SEC);
    const timeoutSec = Number(opts.timeout ?? config.timeout ?? DEFAULT_TIMEOUT_SEC);
    data = await pollTask({
      baseUrl,
      ak: akInfo.value,
      taskId,
      intervalSec,
      timeoutSec,
      fetchImpl: io.fetchImpl,
      onTick: ({ attempt, elapsedSec, status, error }) => {
        if (status === 'RETRYING') {
          io.logInfo(`[#${attempt} | ${elapsedSec}s] 查询临时失败，将重试: ${error}`);
        } else {
          io.logInfo(`[#${attempt} | ${elapsedSec}s] 任务状态: ${status}`);
        }
      },
    });
  } else {
    data = await queryTask({
      baseUrl,
      ak: akInfo.value,
      taskId,
      fetchImpl: io.fetchImpl,
    });
  }

  const downloads = await maybeDownloadResult(data, opts, io);

  if (opts.json) {
    const outObj = downloads ? { ...data, downloads } : data;
    io.stdout(`${JSON.stringify(outObj, null, 2)}\n`);
  } else {
    printTaskSummary(data, io, downloads);
  }

  const status = data?.output?.task_status;
  if (status === 'FAILED' || status === 'CANCELED' || status === 'UNKNOWN') {
    return 1;
  }
  return 0;
}

async function handleDownloadCommand(args, opts, io) {
  const taskId = args[0];
  if (!taskId) {
    throw new Error('缺少 task_id。用法: happywan download <task_id> [-o <path>] [--wait]');
  }
  const downloadOpts = { ...opts, download: true };
  const config = await loadConfig();
  const baseUrl = requireEndpoint(opts, config).value;
  const akInfo = requireApiKey(opts, config);

  let data;
  if (opts.wait) {
    const intervalSec = Number(opts.interval ?? config.pollInterval ?? DEFAULT_POLL_INTERVAL_SEC);
    const timeoutSec = Number(opts.timeout ?? config.timeout ?? DEFAULT_TIMEOUT_SEC);
    data = await pollTask({
      baseUrl,
      ak: akInfo.value,
      taskId,
      intervalSec,
      timeoutSec,
      fetchImpl: io.fetchImpl,
      onTick: ({ attempt, elapsedSec, status }) => {
        io.logInfo(`[#${attempt} | ${elapsedSec}s] 任务状态: ${status}`);
      },
    });
  } else {
    data = await queryTask({
      baseUrl,
      ak: akInfo.value,
      taskId,
      fetchImpl: io.fetchImpl,
    });
  }

  const status = data?.output?.task_status;
  if (status !== 'SUCCEEDED') {
    if (opts.json) {
      io.stdout(`${JSON.stringify(data, null, 2)}\n`);
    } else {
      printTaskSummary(data, io);
      if (status === 'PENDING' || status === 'RUNNING') {
        io.stderr(`任务尚未完成（当前状态: ${status}），可加 --wait 等待完成后自动下载。\n`);
      }
    }
    return 1;
  }

  const downloads = await maybeDownloadResult(data, downloadOpts, io);
  if (opts.json) {
    io.stdout(`${JSON.stringify({ ...data, downloads }, null, 2)}\n`);
  } else {
    printTaskSummary(data, io, downloads);
  }
  return 0;
}

export async function runCli(argv, customIo = {}) {
  const io = {
    stdout: customIo.stdout || ((s) => process.stdout.write(s)),
    stderr: customIo.stderr || ((s) => process.stderr.write(s)),
    fetchImpl: customIo.fetchImpl || fetch,
    logInfo(msg) {
      this.stderr(`${msg}\n`);
    },
  };

  try {
    const { positionals, opts } = parseCliArgs(argv);

    if (opts.version) {
      io.stdout(`${CLI_VERSION}\n`);
      return 0;
    }

    const command = positionals[0];
    if (!command || opts.help || command === 'help') {
      io.stdout(getHelpText());
      return 0;
    }

    const rest = positionals.slice(1);

    switch (command) {
      case 'config':
        return await handleConfigCommand(rest, opts, io);
      case 'submit':
      case 'create':
        return await handleSubmitOrGenerate(opts, { defaultWait: false }, io);
      case 'generate':
      case 'gen':
      case 'run':
        return await handleSubmitOrGenerate(opts, { defaultWait: true }, io);
      case 'status':
      case 'get':
      case 'query':
        return await handleStatusCommand(rest, opts, io);
      case 'download':
      case 'dl':
        return await handleDownloadCommand(rest, opts, io);
      default:
        throw new Error(`未知子命令: ${command}（运行 happywan --help 查看用法）`);
    }
  } catch (err) {
    if (err instanceof ApiError) {
      io.stderr(`[API 错误] ${err.message}\n`);
      if (err.requestId) {
        io.stderr(`Request ID: ${err.requestId}\n`);
      }
    } else {
      io.stderr(`[错误] ${err.message || err}\n`);
    }
    return 1;
  }
}

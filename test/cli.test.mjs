import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { runCli } from '../skills/happywan/scripts/lib/cli.mjs';
import { buildSynthesisPayload } from '../skills/happywan/scripts/lib/payload.mjs';

async function withTempDir(fn) {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'happywan-cli-test-'));
  try {
    return await fn(dir);
  } finally {
    await fs.rm(dir, { recursive: true, force: true });
  }
}

async function withIsolatedEnv(cfgPath, fn) {
  const keys = [
    'HAPPYWAN_CONFIG',
    'HAPPYWAN_AK',
    'HAPPYWAN_API_KEY',
    'DASHSCOPE_API_KEY',
    'HAPPYWAN_ENDPOINT',
    'HAPPYWAN_BASE_URL',
  ];
  const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
  for (const k of keys) delete process.env[k];
  process.env.HAPPYWAN_CONFIG = cfgPath;
  try {
    return await fn();
  } finally {
    for (const k of keys) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  }
}

function createCaptureIo(fetchImpl) {
  let out = '';
  let err = '';
  return {
    stdout: (s) => {
      out += s;
    },
    stderr: (s) => {
      err += s;
    },
    fetchImpl,
    getOut: () => out,
    getErr: () => err,
  };
}

test('config set-endpoint / set-ak / show / clear persists securely with 0600 permissions', async () => {
  await withTempDir(async (dir) => {
    const cfgPath = path.join(dir, 'config.json');
    await withIsolatedEnv(cfgPath, async () => {
      // Unconfigured by default (no hardcoded endpoint or ak)
      let io = createCaptureIo();
      let code = await runCli(['config', 'show', '--json'], io);
      assert.equal(code, 0);
      let shown = JSON.parse(io.getOut());
      assert.equal(shown.effective.endpoint, null);
      assert.equal(shown.effective.ak, null);

      // Set endpoint and AK
      io = createCaptureIo();
      code = await runCli(['config', 'set-endpoint', 'https://relay.example.com/api/v1/'], io);
      assert.equal(code, 0);

      io = createCaptureIo();
      code = await runCli(['config', 'set-ak', 'sk-test-secret-1234567890'], io);
      assert.equal(code, 0);
      assert.match(io.getOut(), /sk-t\*+7890/);

      const stat = await fs.stat(cfgPath);
      assert.equal(stat.mode & 0o777, 0o600);

      io = createCaptureIo();
      code = await runCli(['config', 'set', 'resolution', '720p'], io);
      assert.equal(code, 0);

      io = createCaptureIo();
      code = await runCli(['config', 'show', '--json'], io);
      assert.equal(code, 0);
      shown = JSON.parse(io.getOut());
      assert.equal(shown.effective.endpoint, 'https://relay.example.com/api/v1');
      assert.equal(shown.effective.ak, 'sk-t************7890');
      assert.equal(shown.saved.resolution, '720P');

      io = createCaptureIo();
      code = await runCli(['config', 'get', 'ak', '--reveal'], io);
      assert.equal(code, 0);
      assert.equal(io.getOut().trim(), 'sk-test-secret-1234567890');

      io = createCaptureIo();
      code = await runCli(['config', 'clear-ak'], io);
      assert.equal(code, 0);

      io = createCaptureIo();
      code = await runCli(['config', 'clear-endpoint'], io);
      assert.equal(code, 0);

      io = createCaptureIo();
      code = await runCli(['config', 'show', '--json'], io);
      shown = JSON.parse(io.getOut());
      assert.equal(shown.effective.ak, null);
      assert.equal(shown.effective.endpoint, null);
    });
  });
});

test('submit fails cleanly when endpoint is not configured', async () => {
  await withTempDir(async (dir) => {
    const cfgPath = path.join(dir, 'config.json');
    await withIsolatedEnv(cfgPath, async () => {
      const io = createCaptureIo(async () => {
        throw new Error('fetch should not be called');
      });
      const code = await runCli(['submit', '--ak', 'sk-test', '-p', '一只小猫'], io);
      assert.equal(code, 1);
      assert.match(io.getErr(), /未配置 Endpoint/);
    });
  });
});

test('buildSynthesisPayload supports full official parameters and local file base64 encoding', async () => {
  await withTempDir(async (dir) => {
    const imgPath = path.join(dir, 'start.png');
    await fs.writeFile(imgPath, Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a]));

    const { payload } = await buildSynthesisPayload({
      model: 'happywan',
      prompt: '一只小猫在屋顶奔跑',
      firstFrame: imgPath,
      lastFrame: 'https://example.com/end.webp',
      taskType: 'auto',
      resolution: '720p',
      ratio: '16:9',
      duration: '8',
      audio: false,
      returnLastFrame: true,
      outputFormat: 'mov',
      watermark: true,
    });

    assert.equal(payload.model, 'happywan');
    assert.equal(payload.input.prompt, '一只小猫在屋顶奔跑');
    assert.equal(payload.input.media.length, 2);
    assert.equal(payload.input.media[0].type, 'first_frame');
    assert.match(payload.input.media[0].url, /^data:image\/png;base64,/);
    assert.deepEqual(payload.input.media[1], {
      type: 'last_frame',
      url: 'https://example.com/end.webp',
    });
    assert.deepEqual(payload.parameters, {
      reference_task_type: 'auto',
      resolution: '720P',
      ratio: '16:9',
      duration: 8,
      audio: false,
      return_last_frame: true,
      output_format: 'mov',
      watermark: true,
    });
  });
});

test('validation rejects mutually exclusive frame + reference media and invalid edit constraints', async () => {
  await assert.rejects(
    () =>
      buildSynthesisPayload({
        model: 'happywan-prime',
        prompt: 'test',
      }),
    /不支持的模型/
  );

  await assert.rejects(
    () =>
      buildSynthesisPayload({
        prompt: 'test',
        firstFrame: 'https://example.com/a.jpg',
        refImage: ['https://example.com/b.jpg'],
      }),
    /互斥/
  );

  await assert.rejects(
    () =>
      buildSynthesisPayload({
        prompt: 'edit style',
        taskType: 'edit',
        refVideo: ['https://example.com/v.mp4'],
        duration: '5',
      }),
    /duration 必须为 -1/
  );

  await assert.rejects(
    () =>
      buildSynthesisPayload({
        prompt: 'extend video',
        taskType: 'extend',
        refVideo: ['https://example.com/v.mp4'],
        ratio: '16:9',
      }),
    /ratio 必须为 adaptive/
  );

  const { payload } = await buildSynthesisPayload(
    {
      prompt: '将整个画面转换为黏土风格',
      taskType: 'edit',
      refVideo: ['https://example.com/v.mp4'],
    },
    { ratio: '16:9', duration: 10 }
  );
  assert.equal(payload.parameters.ratio, 'adaptive');
  assert.equal(payload.parameters.duration, -1);
});

test('relay nested error format is extracted cleanly', async () => {
  const mockFetch = async () =>
    new Response(
      JSON.stringify({
        innerRequestId: 'req-relay-403',
        error: { type: 'Forbidden', message: '没有当前模型的访问权限' },
      }),
      { status: 403, headers: { 'content-type': 'application/json' } }
    );

  const io = createCaptureIo(mockFetch);
  const code = await runCli(
    [
      'submit',
      '--endpoint',
      'https://relay.example.com/api/v1',
      '--ak',
      'sk-test',
      '-m',
      'custom-model',
      '--no-validate',
      '-p',
      'test',
    ],
    io
  );
  assert.equal(code, 1);
  assert.match(io.getErr(), /403 Forbidden.*没有当前模型的访问权限/);
  assert.match(io.getErr(), /Request ID: req-relay-403/);
});

test('dry-run outputs exact request using user-supplied endpoint without calling fetch', async () => {
  let called = false;
  const io = createCaptureIo(async () => {
    called = true;
    throw new Error('should not be called');
  });

  const code = await runCli(
    [
      'submit',
      '--endpoint',
      'https://relay.example.com/api/dashscope/v1',
      '--ak',
      'sk-dryrun-key-9999',
      '-p',
      '月光下的小猫',
      '-r',
      '1080P',
      '-d',
      '5',
      '--dry-run',
    ],
    io
  );

  assert.equal(code, 0);
  assert.equal(called, false);
  const parsed = JSON.parse(io.getOut());
  assert.equal(
    parsed.url,
    'https://relay.example.com/api/dashscope/v1/services/aigc/video-generation/video-synthesis'
  );
  assert.equal(parsed.headers['X-DashScope-Async'], 'enable');
  assert.equal(parsed.body.model, 'happywan');
  assert.equal(parsed.body.parameters.duration, 5);
});

test('generate submits, polls until SUCCEEDED, and downloads video + last_frame', async () => {
  await withTempDir(async (dir) => {
    const calls = [];
    const mockFetch = async (url, init = {}) => {
      calls.push({ url, method: init.method || 'GET', headers: init.headers, body: init.body });

      if (url === 'https://relay.example.com/api/v1/services/aigc/video-generation/video-synthesis') {
        assert.equal(init.headers['X-DashScope-Async'], 'enable');
        assert.equal(init.headers.Authorization, 'Bearer sk-mock-ak');
        return new Response(
          JSON.stringify({
            output: { task_id: 'task-123', task_status: 'PENDING' },
            request_id: 'req-submit-1',
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url === 'https://relay.example.com/api/v1/tasks/task-123') {
        const pollCount = calls.filter(
          (c) => c.url === 'https://relay.example.com/api/v1/tasks/task-123'
        ).length;
        if (pollCount === 1) {
          return new Response(
            JSON.stringify({
              request_id: 'req-poll-1',
              model: 'happywan',
              output: { task_id: 'task-123', task_status: 'RUNNING' },
            }),
            { status: 200, headers: { 'content-type': 'application/json' } }
          );
        }
        return new Response(
          JSON.stringify({
            request_id: 'req-poll-2',
            model: 'happywan',
            output: {
              task_id: 'task-123',
              task_status: 'SUCCEEDED',
              video_url: 'https://cdn.example.com/out.mp4',
              last_frame_url: 'https://cdn.example.com/last.jpg',
              output_format: 'mp4',
            },
            usage: { duration: 5, SR: 1080, fps: 24, ratio: '16:9', video_count: 1 },
          }),
          { status: 200, headers: { 'content-type': 'application/json' } }
        );
      }

      if (url === 'https://cdn.example.com/out.mp4') {
        return new Response(Buffer.from('FAKE_MP4_DATA'), {
          status: 200,
          headers: { 'content-type': 'video/mp4' },
        });
      }

      if (url === 'https://cdn.example.com/last.jpg') {
        return new Response(Buffer.from('FAKE_JPG_DATA'), {
          status: 200,
          headers: { 'content-type': 'image/jpeg' },
        });
      }

      throw new Error(`Unexpected URL: ${url}`);
    };

    const outFile = path.join(dir, 'cat.mp4');
    const io = createCaptureIo(mockFetch);
    const code = await runCli(
      [
        'generate',
        '--endpoint',
        'https://relay.example.com/api/v1',
        '--ak',
        'sk-mock-ak',
        '-p',
        '一只小猫',
        '-d',
        '5',
        '--return-last-frame',
        '--interval',
        '0.01',
        '-o',
        outFile,
        '--json',
      ],
      io
    );

    assert.equal(code, 0);
    const result = JSON.parse(io.getOut());
    assert.equal(result.output.task_status, 'SUCCEEDED');
    assert.equal(await fs.readFile(outFile, 'utf8'), 'FAKE_MP4_DATA');
    assert.equal(
      await fs.readFile(path.join(dir, 'cat_last_frame.jpg'), 'utf8'),
      'FAKE_JPG_DATA'
    );
  });
});

---
name: happywan
display_name: "HappyWan — All-in-One Video Generation"
description: Generate, edit, and extend videos up to 45 seconds with native audio using the HappyWan video generation API (compatible with custom DashScope relays and Alibaba Cloud Bailian Model Studio). Supports text-to-video, image-to-video (first frame, last frame, or both), omni-modal reference-to-video (up to 50 images, 10 videos, 10 audio clips), video editing, and video extension via a bundled zero-dependency Node.js ESM CLI. Use whenever the user asks to generate a video, animate an image, edit or extend a video, or manage HappyWan video generation tasks.
metadata:
  version: 1.0.0
  agent:
    type: tool
    runtime: node
    context_isolation: execution
    parent_context_access: read-only
  openclaw:
    emoji: "\U0001F3AC"
    priority: 85
    requires:
      bins:
        - node
    intents:
      - video_generation
      - text_to_video
      - image_to_video
      - reference_to_video
      - video_editing
      - video_extension
    patterns:
      - "(generate|create|make|render).*(video|clip|animation|footage)"
      - "(animate|turn).*(image|photo|picture).*(into video|to video)"
      - "(edit|restyle|extend|continue).*(video|clip|footage)"
      - "(happywan|文生视频|图生视频|参考生视频|视频编辑|视频延长|生成视频|做一个.*视频|做个.*视频)"
---

# HappyWan — All-in-One Video Generation

Use the bundled zero-dependency ESM CLI (`scripts/happywan.mjs`) to submit, poll, and download HappyWan video generation tasks.

- **CLI entry point**: `node <skill_dir>/scripts/happywan.mjs` (or `happywan` if installed globally via `npm link`).
- **Output mode**: Add `--json` for machine-readable JSON on `stdout` (progress logs and warnings go to `stderr`).
- **Node requirement**: Node.js `>= 18` (zero external npm packages required).

## Quick Start

1. **Check configuration first**:
   ```bash
   node <skill_dir>/scripts/happywan.mjs config show
   ```
   Both **Endpoint** and **AK** must be configured by the user (neither is hardcoded). If either shows `(未设置)`, ask the user for their Endpoint/AK or guide them to run:
   ```bash
   node <skill_dir>/scripts/happywan.mjs config set-endpoint <endpoint-url>
   node <skill_dir>/scripts/happywan.mjs config set-ak <api-key>
   ```
   See `references/config.md` for environment variable overrides and config options.

2. **Preview before submitting (optional, zero quota)**:
   ```bash
   node <skill_dir>/scripts/happywan.mjs submit -p "一只小猫在月光下的屋顶上奔跑" -r 1080P -d 5 --dry-run
   ```

3. **Generate and download in one step**:
   ```bash
   node <skill_dir>/scripts/happywan.mjs gen \
     -p "一只小猫在月光下的屋顶上奔跑，城市的霓虹灯在远处闪烁，电影级画质，流畅运镜。" \
     -r 1080P --ratio 16:9 -d 5 --audio -o ./output/cat.mp4
   ```

4. **Or use the two-step async workflow** (recommended for long tasks or rate-limited environments):
   ```bash
   node <skill_dir>/scripts/happywan.mjs submit -p "..." -r 1080P -d 5 --json
   node <skill_dir>/scripts/happywan.mjs download <task_id> --wait --interval 15 -o ./output/video.mp4
   ```

## Core Capabilities & Mode Selection

Choose the right flags based on the user's intent (read `references/generate.md` before calling complex multi-modal requests):

| Scenario | Task Type (`-t`) | Required Inputs | Key Constraints |
| :--- | :--- | :--- | :--- |
| **Text-to-Video** (文生视频) | `auto` (default) | `-p` | `duration`: `-1` (smart) or `2..45` |
| **Image-to-Video** (首帧/尾帧/首尾帧) | `auto` (must be `auto`) | `--first-frame` and/or `--last-frame` (URL or local image) | Cannot mix with `--ref-*` |
| **Omni-Modal Reference** (参考生视频) | `reference` | `--ref-image` (≤50), `--ref-video` (≤10), `--ref-audio` (≤10) | Refer in prompt as `图1`, `视频1`, `音频1` |
| **Video Editing** (视频编辑) | `edit` | `--ref-video` (≥1, URL only) + `-p` | `ratio` must be `adaptive`, `duration` must be `-1` |
| **Video Extension** (视频延长) | `extend` | `--ref-video` (≥1, URL only) + `-p` | `ratio` must be `adaptive` |

- **Local files**: Images (`--first-frame`, `--last-frame`, `--ref-image`, ≤30 MB) and audio (`--ref-audio`, ≤15 MB) can be local file paths; the CLI automatically encodes them as `data:<mime>;base64,...`. Videos (`--ref-video`) must be HTTP/HTTPS/OSS URLs.
- **Polling & rate limits**: Video generation typically takes 2–5 minutes. Use `--interval 15` (15 seconds) when polling, and avoid submitting bursts of tasks in parallel to respect relay QPM limits.
- **Result URL expiry**: Returned `video_url` and `last_frame_url` expire after 24 hours; always download to a local path with `-o <path>` when the user wants to keep the video.

## References

Detailed documentation lives in `references/`:

| Topic | Reference File |
| :--- | :--- |
| Endpoint, AK & default settings | `references/config.md` |
| `submit` & `generate` parameters, media rules & examples | `references/generate.md` |
| `status` & `download` polling, status transitions & JSON schema | `references/tasks.md` |

## Output Guidelines

When reporting a completed video generation to the user, include:
1. Local saved file path(s) (video file, plus last frame image if `--return-last-frame` was enabled).
2. Key generation metadata: `task_id`, `model`, resolution (`SR`), aspect ratio, duration, and fps.
3. Temporary download URL (`video_url`) with a reminder that remote links expire after 24 hours.
4. Never print or expose the user's raw AK (`--reveal` must not be used in logs or replies).

<p align="center">
  <h1 align="center">🎬 HappyWan Skill — All-in-One Video Generation</h1>
  <p align="center">
    <strong>Generate, edit, and extend videos up to 45s with native audio — right inside Claude Code, OpenClaw, Cursor, and other skill-compatible agents.</strong>
  </p>
  <p align="center">
    Text-to-video, image-to-video (first/last frame), omni-modal reference-to-video, video editing, and video extension.<br/>
    Bundled with a zero-dependency Node.js ESM CLI — no extra packages to install.
  </p>
  <p align="center">
    <a href="README.md">English</a> | <a href="README.zh-CN.md">中文</a>
  </p>
  <p align="center">
    <a href="#quick-start">Quick Start</a> ·
    <a href="#configuration">Configuration</a> ·
    <a href="#commands">Commands</a> ·
    <a href="#parameters">Parameters</a> ·
    <a href="#repository-structure">Structure</a>
  </p>
</p>

---

## Why HappyWan Skill?

HappyWan Skill packages the [HappyWan Video Generation API](https://docs.bailian.console.aliyun.com/zh/model-studio/happywan-video-generation-api-reference) into a portable Agent Skill with a **self-contained, zero-dependency `.mjs` CLI** (`Node.js >= 18`):

- **Works with any DashScope-compatible relay or Bailian workspace** — Endpoint and AK are user-configured, never hardcoded
- **All 5 HappyWan modes supported** — Text-to-video, Image-to-video (`first_frame` / `last_frame`), Omni-modal reference (up to 50 images, 10 videos, 10 audio clips), Video editing (`edit`), and Video extension (`extend`)
- **Local media auto-encoding** — Pass local image/audio files directly; the CLI validates size/format and encodes them to Base64 Data URIs automatically
- **Installable via `npx skills`** — Drop-in compatible with `npx skills add`, Claude Code plugins (`.claude-plugin/`), OpenClaw, and global CLI (`npm link`)

## Quick Start

### Step 1 — Install the Skill (and Optional CLI)

**1) Install Skill via `npx skills` (Recommended — supports Claude Code, OpenClaw, Cursor, Codex, Antigravity, etc.):**

```bash
# Install into current project
npx skills add Zuckonit/happywan

# Or install globally for all projects
npx skills add Zuckonit/happywan -g
```

**2) Install as a Claude Code Plugin (Optional):**

```text
/plugin marketplace add Zuckonit/happywan
/plugin install happywan@happywan-marketplace
```

**3) Install `happywan` CLI globally (Optional):**

```bash
# Install directly from GitHub
npm install -g git+https://github.com/Zuckonit/happywan.git

# Or clone and link locally
git clone https://github.com/Zuckonit/happywan.git
cd happywan
npm link

happywan --help
```

> **Note:** Even without installing the global `happywan` command, your agent (or you) can run the bundled script directly with `node <skill-dir>/scripts/happywan.mjs`.

### Step 2 — Configure Endpoint & AK

Neither Endpoint nor AK is hardcoded. Configure both once (saved to `~/.config/happywan/config.json` with `0600` permissions):

```bash
# Set API Endpoint prefix (without /services/... or /tasks/...)
happywan config set-endpoint https://<your-relay-or-bailian-host>/api/v1

# Set API Key (omit the value for a hidden interactive prompt)
happywan config set-ak <your-ak>

# Verify configuration
happywan config show
```

### Step 3 — Generate a Video

```bash
# One-step generate, poll, and download
happywan gen \
  -p "A cute kitten dancing happily in a sunlit wooden living room, cinematic quality, smooth camera movement." \
  -r 1080P --ratio 16:9 -d 5 --audio --return-last-frame \
  -o ./output/cat_dancing.mp4
```

## Configuration

Resolution priority (highest first):

- **Endpoint**: `--endpoint` / `--base-url` → `HAPPYWAN_ENDPOINT` / `HAPPYWAN_BASE_URL` → `~/.config/happywan/config.json`
- **AK**: `--ak` / `--api-key` → `HAPPYWAN_AK` / `HAPPYWAN_API_KEY` / `DASHSCOPE_API_KEY` → `~/.config/happywan/config.json`

## Commands

| Command | Aliases | Purpose |
| :--- | :--- | :--- |
| `config` | - | Manage `endpoint`, `ak`, and default generation parameters (`set-endpoint`, `set-ak`, `set`, `get`, `unset`, `show`, `path`) |
| `submit` | `create` | Submit an async video generation task and return `task_id` |
| `generate` | `gen`, `run` | Submit, poll until completion, and optionally download video & last frame |
| `status <task_id>` | `get`, `query` | Query task status (add `--wait` to poll until completion) |
| `download <task_id>` | `dl` | Download completed video (and `last_frame_url` JPEG if returned) |

### Examples

```bash
# Two-step async workflow
happywan submit -p "A cat running on a moonlit rooftop" -r 1080P -d 5 --json
happywan status <task_id> --wait --interval 15 -o ./output/cat.mp4

# First + last frame image-to-video (local images auto-encoded to Base64)
happywan gen -p "Smooth transition" --first-frame ./start.png --last-frame ./end.png -d 5 -o ./out.mp4

# Omni-modal reference-to-video
happywan gen -t reference \
  -p "视频1抱着图2在图3的椅子上弹唱，图1走过来" \
  --ref-image ./girl.jpg --ref-image ./guitar.png --ref-image ./chair.png \
  --ref-video https://example.com/role.mp4 --ref-audio ./bgm.mp3 \
  -r 720P -d 8 -o ./ref.mp4

# Video editing & video extension
happywan gen -t edit -p "Convert the entire scene into claymation style" --ref-video https://example.com/src.mp4 -o ./clay.mp4
happywan gen -t extend -p "Extend video 1 forward as the camera slowly pulls back" --ref-video https://example.com/src.mp4 -d 5 -o ./ext.mp4

# Dry-run preview (zero API calls)
happywan submit -p "Test prompt" -d 5 --dry-run
```

## Parameters

| Flag | API Field | Default | Allowed Values |
| :--- | :--- | :--- | :--- |
| `-m, --model` | `model` | `happywan` | `happywan`, `happywan-prime`, `happywan-prime-us` |
| `-p, --prompt` / `--prompt-file` | `input.prompt` | - | Up to 25,000 characters |
| `--first-frame` / `--last-frame` | `input.media[]` | - | URL, `data:` URI, or local image (≤30 MB) |
| `--ref-image` / `--ref-video` / `--ref-audio` | `input.media[]` | - | Repeatable (≤50 images, ≤10 videos, ≤10 audios) |
| `--media <type:url>` / `--media-json` | `input.media[]` | - | Explicit media entries or raw JSON array |
| `-t, --task-type` | `parameters.reference_task_type` | `auto` | `auto`, `reference`, `edit`, `extend` |
| `-r, --resolution` | `parameters.resolution` | `1080P` | `1080P`, `720P`, `480P` |
| `--ratio` | `parameters.ratio` | `adaptive` | `adaptive`, `21:9`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16` |
| `-d, --duration` | `parameters.duration` | `-1` | `-1` (smart) or integer `2..45` |
| `--audio` / `--no-audio` | `parameters.audio` | `true` | Boolean |
| `--return-last-frame` | `parameters.return_last_frame` | `false` | Boolean |
| `--output-format` | `parameters.output_format` | `mp4` | `mp4`, `mov` |
| `--watermark` | `parameters.watermark` | `false` | Boolean |
| `--extra-input` / `--extra-params` | `input.*` / `parameters.*` | - | Merge extra JSON object (`@file.json` supported) |

## Repository Structure

```text
happywan/
├── .claude-plugin/
│   ├── marketplace.json
│   └── plugin.json
├── skills/
│   └── happywan/
│       ├── SKILL.md
│       ├── references/
│       │   ├── config.md
│       │   ├── generate.md
│       │   └── tasks.md
│       └── scripts/
│           ├── happywan.mjs
│           └── lib/
│               ├── api.mjs
│               ├── cli.mjs
│               ├── config.mjs
│               └── payload.mjs
├── test/
│   └── cli.test.mjs
├── happywan.mjs
├── package.json
├── LICENSE
├── README.md
└── README.zh-CN.md
```

## License

[MIT](LICENSE)

# Video Synthesis Reference (`submit` / `generate`)

- `submit` (alias `create`): Submits an asynchronous task to `POST {endpoint}/services/aigc/video-generation/video-synthesis` with header `X-DashScope-Async: enable` and returns immediately unless `--wait` or `-o` / `--download` is passed.
- `generate` (aliases `gen`, `run`): Submits the task and waits until completion by default.

## Parameters

### Model & Input

- `-m, --model <name>`: `happywan` (default), `happywan-prime`, `happywan-prime-us`.
- `-p, --prompt <text>`: Text prompt (max 25,000 chars). At least one of `prompt` or `media` is required.
- `--prompt-file <path>`: Read prompt text from a UTF-8 file.
- `--first-frame <url|path>`: Starting frame image (max 1). Supports HTTP/HTTPS/OSS URL, `data:` URI, or local image file (auto-encoded to Base64, ≤30 MB).
- `--last-frame <url|path>`: Ending frame image (max 1). Same formats as `--first-frame`.
- `--ref-image <url|path>`: Repeatable reference image (max 50). Indexed as `图1`, `图2`, ...
- `--ref-video <url>`: Repeatable reference video (max 10, total ≤45s). **Must be HTTP/HTTPS/OSS URL** (mp4/mov, ≤200 MB).
- `--ref-audio <url|path>`: Repeatable reference audio (max 10, total ≤45s). Supports URL or local `.wav`/`.mp3` (auto-encoded to Base64, ≤15 MB).
- `--media <type:url|path>`: Repeatable explicit media entry preserving exact array order.
- `--media-json <json|@file>`: Raw JSON array for `input.media` (prefix `@` to read from a JSON file).
- `--extra-input <json|@file>`: Extra JSON object merged into `input`.

### Generation Parameters

- `-t, --task-type <type>` / `--reference-task-type <type>`:
  - `auto` (default): Text-to-video, image-to-video, or automatic task detection.
  - `reference`: Omni-modal reference-to-video.
  - `edit`: Video editing (requires `reference_video`, `ratio=adaptive`, `duration=-1`).
  - `extend`: Video extension (requires `reference_video`, `ratio=adaptive`).
- `-r, --resolution <res>`: `1080P` (default), `720P`, `480P`.
- `--ratio <ratio>`: `adaptive` (default), `21:9`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16`.
- `-d, --duration <sec>`: `-1` (default, smart duration in 2–45s) or integer `2..45`.
- `--audio` / `--no-audio`: Enable/disable native audio track (default `true`).
- `--return-last-frame` / `--no-return-last-frame`: Return JPEG last-frame URL on completion (default `false`).
- `--output-format <fmt>` / `--format <fmt>`: `mp4` (default, H.264) or `mov`.
- `--watermark` / `--no-watermark`: Add watermark (default `false`).
- `--extra-params <json|@file>`: Extra JSON object merged into `parameters`.

### Execution & Output Controls

- `-w, --wait` / `--no-wait`: Poll until terminal status.
- `--interval <sec>`: Poll interval in seconds (default `10`; recommended `15` for long tasks).
- `--timeout <sec>`: Poll timeout in seconds (default `1800`).
- `-o, --out <path>`: Download resulting video to file or directory (also saves `<name>_last_frame.jpg` when `last_frame_url` is returned, unless `--no-last-frame`).
- `--download` / `--download-dir <dir>`: Download to current directory or specified folder.
- `--dry-run`: Print request URL, masked headers, and JSON body without calling the API.
- `--no-validate`: Bypass client-side validation for experimental/relay-specific parameters.
- `-j, --json`: Print pure JSON to `stdout`.

## Validation Rules (Official Spec)

1. `first_frame` / `last_frame` are **mutually exclusive** with `reference_image` / `reference_video` / `reference_audio`.
2. Using `first_frame` or `last_frame` requires `reference_task_type = auto`.
3. `edit` mode requires at least one `reference_video`, `ratio = adaptive`, and `duration = -1`.
4. `extend` mode requires at least one `reference_video` and `ratio = adaptive`.

## Pixel Dimensions by Resolution & Ratio

| Resolution | 16:9 | 4:3 | 1:1 | 3:4 | 9:16 | 21:9 |
| :--- | :--- | :--- | :--- | :--- | :--- | :--- |
| `480P` | 854×480 | 752×560 | 640×640 | 560×752 | 480×854 | 992×432 |
| `720P` | 1280×720 | 1112×834 | 960×960 | 834×1112 | 720×1280 | 1470×630 |
| `1080P` | 1920×1080 | 1664×1248 | 1440×1440 | 1248×1664 | 1080×1920 | 2206×946 |

## Examples

```bash
# Text-to-video
happywan gen -p "一只小猫在月光下的屋顶上奔跑" -r 1080P --ratio 16:9 -d 5 -o ./cat.mp4

# First + last frame image-to-video
happywan gen -p "平滑过渡" --first-frame ./start.png --last-frame ./end.png -d 5 -o ./transition.mp4

# Omni-modal reference-to-video
happywan gen -t reference \
  -p "视频1抱着图2在图3的场景中弹唱，图1从旁边走过" \
  --ref-image ./girl.jpg --ref-image ./guitar.png --ref-image ./room.png \
  --ref-video https://example.com/role.mp4 --ref-audio ./bgm.mp3 \
  -r 720P -d 8 -o ./ref.mp4

# Video editing
happywan gen -t edit -p "将整个画面转换为黏土风格" --ref-video https://example.com/src.mp4 -o ./clay.mp4

# Video extension
happywan gen -t extend -p "将视频1向后延长，镜头缓缓拉远" --ref-video https://example.com/src.mp4 -d 5 -o ./ext.mp4
```

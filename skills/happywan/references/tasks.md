# Task Query & Download Reference (`status` / `download`)

Queries `GET {endpoint}/tasks/{task_id}`.

- `task_id` validity: **24 hours** (expired tasks return `UNKNOWN`).
- `video_url` / `last_frame_url` validity: **24 hours** — download promptly to local disk or permanent storage.

## Commands

```bash
# Single status check
happywan status <task_id>
happywan status <task_id> --json

# Poll until completion and download
happywan status <task_id> --wait --interval 15 -o ./output.mp4

# Download an already completed task (or add --wait if still running)
happywan download <task_id> -o ./output.mp4
happywan download <task_id> --wait --interval 15 -o ./videos/
```

## Task Status Values

| Status | Meaning | Terminal? |
| :--- | :--- | :--- |
| `PENDING` | Queued | No |
| `RUNNING` | Generating video | No |
| `SUCCEEDED` | Completed successfully (`video_url` available) | Yes (exit `0`) |
| `FAILED` | Failed (`output.code` / `output.message` populated) | Yes (exit `1`) |
| `CANCELED` | Canceled | Yes (exit `1`) |
| `UNKNOWN` | Task not found or expired (>24h) | Yes (exit `1`) |

## JSON Output Example (`--json`)

```json
{
  "request_id": "3e82c969-302d-97c9-9472-dfac2954dc2a",
  "model": "happywan",
  "output": {
    "task_id": "60f4ec72-6d74-4322-8665-a0cd47007b2b",
    "task_status": "SUCCEEDED",
    "submit_time": "2026-12-12 15:25:59.190",
    "scheduled_time": "2026-12-12 15:25:59.256",
    "end_time": "2026-12-12 15:29:27.440",
    "orig_prompt": "一只小猫在月光下的屋顶上奔跑...",
    "video_url": "https://...",
    "last_frame_url": "https://...",
    "output_format": "mp4"
  },
  "usage": {
    "duration": 5,
    "SR": 1080,
    "video_count": 1,
    "output_video_duration": 5,
    "input_video_duration": 0,
    "fps": 24,
    "ratio": "16:9"
  },
  "downloads": {
    "video": {
      "path": "/abs/path/to/cat.mp4",
      "bytes": 4823910,
      "contentType": "video/mp4"
    },
    "lastFrame": {
      "path": "/abs/path/to/cat_last_frame.jpg",
      "bytes": 192840,
      "contentType": "image/jpeg"
    }
  }
}
```

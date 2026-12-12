# Configuration Reference (`config`)

The HappyWan CLI stores local settings in `~/.config/happywan/config.json` (mode `0600`) or the path specified by `HAPPYWAN_CONFIG`.

Neither **Endpoint** nor **AK** is hardcoded in the CLI. Both must be provided via CLI flags, environment variables, or saved config.

## Resolution Priority

1. **Endpoint**:
   1. `--endpoint <url>` / `--base-url <url>`
   2. `HAPPYWAN_ENDPOINT` / `HAPPYWAN_BASE_URL`
   3. `endpoint` in `~/.config/happywan/config.json`
2. **AK (API Key)**:
   1. `--ak <key>` / `--api-key <key>`
   2. `HAPPYWAN_AK` / `HAPPYWAN_API_KEY` / `DASHSCOPE_API_KEY`
   3. `ak` in `~/.config/happywan/config.json`

## Subcommands

```bash
# Configure endpoint (prefix before /services/... and /tasks/...)
happywan config set-endpoint https://<your-relay-or-bailian-host>/api/v1

# Configure AK (omit value for hidden interactive prompt)
happywan config set-ak <your-ak>
happywan config set-ak

# Show effective configuration (AK is masked by default)
happywan config show
happywan config show --json

# Set / get / unset default parameters
happywan config set <key> <value>
happywan config get <key>
happywan config unset <key>

# Clear saved credentials/endpoint
happywan config clear-ak
happywan config clear-endpoint

# Print config file path
happywan config path
```

## Supported Config Keys

| Key | Aliases | Type / Allowed Values | Default |
| :--- | :--- | :--- | :--- |
| `endpoint` | `base-url`, `baseUrl` | `http://...` or `https://...` | *(required)* |
| `ak` | `api-key`, `apiKey` | non-empty string | *(required)* |
| `model` | - | `happywan`, `happywan-prime`, `happywan-prime-us` | `happywan` |
| `resolution` | - | `480P`, `720P`, `1080P` | `1080P` |
| `ratio` | - | `adaptive`, `21:9`, `16:9`, `4:3`, `1:1`, `3:4`, `9:16` | `adaptive` |
| `duration` | - | `-1` (smart) or integer `[2, 45]` | `-1` |
| `audio` | - | `true` / `false` | `true` |
| `outputFormat` | `output-format`, `format` | `mp4`, `mov` | `mp4` |
| `watermark` | - | `true` / `false` | `false` |
| `returnLastFrame` | `return-last-frame` | `true` / `false` | `false` |
| `pollInterval` | `poll-interval` | positive number (seconds) | `10` |
| `timeout` | - | positive number (seconds) | `1800` |

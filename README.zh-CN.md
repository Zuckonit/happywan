<p align="center">
  <h1 align="center">🎬 HappyWan Skill — 全能视频生成工具与智能体技能</h1>
  <p align="center">
    <strong>在 Claude Code、OpenClaw、Cursor 等支持 Skill 的智能体中直接生成、编辑与延长最长 45 秒的带原生音频视频。</strong>
  </p>
  <p align="center">
    支持文生视频、图生视频（首帧/尾帧/首尾帧）、全能参考生视频、视频编辑与视频延长。<br/>
    内置零依赖 Node.js ESM (`.mjs`) CLI，通过 `npx skills` 安装即用，无需额外安装依赖包。
  </p>
  <p align="center">
    <a href="README.md">English</a> | <a href="README.zh-CN.md">中文</a>
  </p>
  <p align="center">
    <a href="#快速开始">快速开始</a> ·
    <a href="#配置说明">配置说明</a> ·
    <a href="#命令一览">命令一览</a> ·
    <a href="#参数对照表">参数对照表</a> ·
    <a href="#目录结构">目录结构</a>
  </p>
</p>

---

## 核心特性

基于[阿里云百炼 HappyWan 视频生成 API 参考](https://docs.bailian.console.aliyun.com/zh/model-studio/happywan-video-generation-api-reference)封装为标准 Agent Skill，内置零依赖 `.mjs` CLI（要求 Node.js `>= 18`）：

- **适配中转站与百炼官方直连**：Endpoint 和 AK 均不在代码中硬编码，按需自行配置
- **覆盖全部 5 大任务模式**：文生视频、首/尾/首尾帧图生视频、全能参考生视频（最多 50 图 + 10 视频 + 10 音频）、视频编辑（`edit`）、视频延长（`extend`）
- **本地素材自动 Base64 编码**：图片与音频可直接传入本地路径，自动校验格式与体积上限并转为 Data URI
- **标准 Skill 规范**：支持 `npx skills add` 一键安装、Claude Code 插件（`.claude-plugin/`）以及本地 `npm link` 全局命令

## 快速开始

### 第一步：安装 Skill（及可选全局 CLI）

**1) 通过 `npx skills` 一键安装（推荐，兼容 Claude Code / OpenClaw / Cursor / Codex / Antigravity 等）：**

```bash
# 安装到当前项目
npx skills add Zuckonit/happywan

# 或全局安装（所有项目可用）
npx skills add Zuckonit/happywan -g
```

**2) 作为 Claude Code 插件安装（可选）：**

```text
/plugin marketplace add Zuckonit/happywan
/plugin install happywan@happywan-marketplace
```

**3) 全局安装 `happywan` CLI 命令（可选）：**

```bash
# 直接从 GitHub 安装
npm install -g git+https://github.com/Zuckonit/happywan.git

# 或克隆到本地后 link
git clone https://github.com/Zuckonit/happywan.git
cd happywan
npm link

happywan --help
```

> **提示：** 不全局安装 CLI 也可以直接使用，Skill 内置脚本可通过 `node <skill-dir>/scripts/happywan.mjs` 直接运行。

### 第二步：配置 Endpoint 与 AK

Endpoint 与 AK 均需自行设置（配置文件保存于 `~/.config/happywan/config.json`，权限自动设为 `0600`）：

```bash
# 1) 设置接口 Endpoint（填写到 /services/... 和 /tasks/... 之前的公共前缀）
happywan config set-endpoint https://<你的中转站或百炼域名>/api/v1

# 2) 设置 AK（不传值时交互式隐藏输入，不留在 shell 历史中）
happywan config set-ak <你的AK>

# 3) 查看当前配置与生效来源（AK 默认脱敏展示）
happywan config show
```

### 第三步：生成视频

```bash
# 一键提交、轮询并下载视频（及尾帧图）
happywan gen \
  -p "一只可爱的橘白色小猫在阳光洒满的客厅里欢快地跳舞，电影级画质，流畅运镜。" \
  -r 1080P --ratio 16:9 -d 5 --audio --return-last-frame \
  -o ./output/cat_dancing.mp4
```

## 配置说明

读取优先级（从高到低）：

- **Endpoint**：`--endpoint` / `--base-url` → 环境变量 `HAPPYWAN_ENDPOINT` / `HAPPYWAN_BASE_URL` → `~/.config/happywan/config.json`
- **AK**：`--ak` / `--api-key` → 环境变量 `HAPPYWAN_AK` / `HAPPYWAN_API_KEY` / `DASHSCOPE_API_KEY` → `~/.config/happywan/config.json`

## 命令一览

| 命令 | 别名 | 用途 |
| :--- | :--- | :--- |
| `config` | - | 管理 `endpoint`、`ak` 与默认参数（`set-endpoint`、`set-ak`、`set`、`get`、`unset`、`show`、`path`） |
| `submit` | `create` | 提交异步视频生成任务并立即返回 `task_id` |
| `generate` | `gen`、`run` | 提交任务、自动轮询直到完成，并可自动下载视频与尾帧图 |
| `status <task_id>` | `get`、`query` | 查询任务状态（加 `--wait` 可持续轮询直到完成） |
| `download <task_id>` | `dl` | 下载已完成任务的视频（含 `last_frame_url` 尾帧图） |

### 使用示例

```bash
# 两步异步模式（推荐用于长任务或 QPM 受限场景）
happywan submit -p "一只小猫在月光下的屋顶上奔跑" -r 1080P -d 5 --json
happywan status <task_id> --wait --interval 15 -o ./output/cat.mp4

# 首尾帧图生视频（支持本地图片自动转 Base64）
happywan gen -p "平滑过渡" --first-frame ./start.png --last-frame ./end.png -d 5 -o ./out.mp4

# 全能参考生视频
happywan gen -t reference \
  -p "视频1抱着图2在图3的椅子上弹唱，图1走过来" \
  --ref-image ./girl.jpg --ref-image ./guitar.png --ref-image ./chair.png \
  --ref-video https://example.com/role.mp4 --ref-audio ./bgm.mp3 \
  -r 720P -d 8 -o ./ref.mp4

# 视频编辑与视频延长
happywan gen -t edit -p "将整个画面转换为黏土风格" --ref-video https://example.com/src.mp4 -o ./clay.mp4
happywan gen -t extend -p "将视频1向后延长，镜头缓缓拉远" --ref-video https://example.com/src.mp4 -d 5 -o ./ext.mp4

# 仅预览请求体（不消耗配额）
happywan submit -p "测试提示词" -d 5 --dry-run
```

## 参数对照表

| CLI 参数 | 请求体字段 | 默认值 | 说明 |
| :--- | :--- | :--- | :--- |
| `-m, --model` | `model` | `happywan` | `happywan` / `happywan-prime` / `happywan-prime-us` |
| `-p, --prompt` / `--prompt-file` | `input.prompt` | - | 文本提示词（最多 25000 字符），与 `media` 至少填一项 |
| `--first-frame` / `--last-frame` | `input.media[]` | - | 首帧/尾帧图像（URL 或本地图片 ≤30 MB），与 `reference_*` 互斥 |
| `--ref-image` / `--ref-video` / `--ref-audio` | `input.media[]` | - | 可重复传入（≤50 图、≤10 视频、≤10 音频），图片/音频支持本地转 Base64 |
| `--media <type:url>` / `--media-json` | `input.media[]` | - | 通用或原始 JSON 数组形式传入媒体素材 |
| `-t, --task-type` | `parameters.reference_task_type` | `auto` | `auto` / `reference` / `edit` / `extend` |
| `-r, --resolution` | `parameters.resolution` | `1080P` | `1080P` / `720P` / `480P` |
| `--ratio` | `parameters.ratio` | `adaptive` | `adaptive` / `21:9` / `16:9` / `4:3` / `1:1` / `3:4` / `9:16` |
| `-d, --duration` | `parameters.duration` | `-1` | `-1`（智能时长）或 `2~45` 整数秒 |
| `--audio` / `--no-audio` | `parameters.audio` | `true` | 是否生成音轨 |
| `--return-last-frame` | `parameters.return_last_frame` | `false` | 是否返回尾帧 JPEG URL |
| `--output-format` | `parameters.output_format` | `mp4` | `mp4` / `mov` |
| `--watermark` | `parameters.watermark` | `false` | 是否添加水印 |
| `--extra-input` / `--extra-params` | `input.*` / `parameters.*` | - | 合并任意额外 JSON 字段（支持 `@file.json`） |

## 目录结构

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

## 开源协议

[MIT](LICENSE)

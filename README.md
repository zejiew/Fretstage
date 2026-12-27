# Fretstage 弦影工坊
<img width="474" height="155" alt="ScreenShot_2026-12-28_054342_411" src="https://github.com/user-attachments/assets/f2ed8ab7-ee69-4a10-889b-c5aafa90b91d" />



演示网站:https://guitar.kudryavka.top/

可部署在 **Cloudflare Workers** 上的可视化吉他演奏与 Live2D 联动舞台。支持在后台上传 Guitar Pro（`.gp` / `.gp3` / `.gp4` / `.gp5` / `.gpx` / `.gtp` / `.atex`）曲谱，在吉他指板上以**半透明玻璃拟态手指 + 智能左手指法把位 + 实时弦振物理**直观展示演奏指法，并与左侧 Live2D 持吉他角色联动动作。

## 核心特性

- **可视化吉他指板与半透明模拟手指**
  - 22 品对数品距吉他面板，支持 **电吉他（双线圈拾音器）** 与 **民谣木吉他（音孔共鸣面板）** 风格切换。
  - **60fps 半透明玻璃拟态左手（透明手指）**：5 根关节手指与手掌随把位丝滑移动，支持大横按（Barré）平放、推弦/揉弦微动、拇指护弦以及左手镜像视角。
  - **智能指法与技巧识别**：优先读取 GP 谱内原标注指法，并自动计算 `1 食指 / 2 中指 / 3 无名指 / 4 小指 / T 拇指 / 空弦`，支持 `H` 击弦、`P` 勾弦、`/` 滑音、`↑` 推弦、`~` 揉弦、`PM` 闷音、`◆` 泛音、`X` 闷拍及下一拍预读提示。
  - 点击指板任意品格即可通过内置 Karplus-Strong 物理建模合成器发声试弹。
- **左侧 Live2D 吉他手舞台（双引擎）**
  - **内置 2.5D 吉他手（「弦音 · Xianyin」）**：二连杆 IK 左手按品、右手扫弦/拨弦、发丝弹簧物理、自然眨眼与视线跟随，开箱即用。
  - **自定义 Live2D Cubism 4（`.model3.json`）**：支持填入 `.model3.json` URL 并自定义缩放、偏移与参数 ID 映射。
- **Guitar Pro 曲谱渲染与音源播放**
  - 基于 `@coderline/alphatab` + 内置 `sonivox.sf3` 音色库，支持横向滚动 / 分页全谱、多音轨切换、变速（50%–125%）、循环、节拍器、预备拍及点击跳转。
- **Cloudflare Workers 全栈后台管理**
  - 基于 Hono + **Cloudflare KV** 存储上传的 GP 曲谱文件、元数据、网站自定义标题与自定义 ICO 图标（`/api/favicon`），无需额外数据库迁移即可在免费套餐一键部署。
  - 支持在后台自由修改 **网页标题（Title）**、**品牌名**、**上传自定义 `.ico / .png / .svg / .webp` 网站图标**，实时全站生效。

## 后台入口与访问说明

- **前台演奏页面**：直接访问根路径 `/`（例如 `https://your-domain.com/`），访客界面纯净无后台按钮，可自由切换曲谱、开关透明手指与跟随演奏。
- **后台管理入口**：在网址后添加 **`/Admin`**（不区分大小写，支持 `/Admin` 或 `/admin`，例如 `https://your-domain.com/Admin`）即可进入管理模式，显示并打开 **「后台上传 GP 谱」「云端曲谱库」「Live2D 与站点图标配置」** 面板。

## 本地开发

```bash
npm install
npm run dev
```

- 前台演奏页：`http://localhost:5173/`
- 后台管理页：`http://localhost:5173/Admin`（本地 `localhost` 默认免密开发模式，方便直接测试上传 GP 谱与自定义图标）

## 一键部署到 Cloudflare Workers

```bash
# 1. 构建并部署（自动创建并绑定 SCORES_KV）
cf deploy

# 2. 为生产环境设置后台管理密码（强烈建议）
cf workers secrets update ADMIN_PASSWORD
```

## 技术栈

- **前端**：React 19 + TypeScript + Vite 8 + Tailwind CSS v4 + `@coderline/alphatab`
- **后端 & 边缘部署**：Cloudflare Workers + Hono + Cloudflare KV + `@cloudflare/vite-plugin` + `cf` CLI

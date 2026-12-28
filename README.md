# 哈尔滨美食地图（Harbin Food Map）

一个用来标记哈尔滨美食与好去处的开源小项目，包含两个版本：

- **在线网页版**：Leaflet + OpenStreetMap，Node.js 后端 + SQLite 存储
- **离线桌面版（Windows）**：Electron + 本地地图大图 + JSON 存储，断网可用，可打包成 exe 分享给朋友

## 功能

- 点击地图任意位置添加标记，选择「美食 / 好玩」分类，可填写备注和添加人姓名
- 点击已有标记查看详情（含添加人），支持编辑（名称 / 分类 / 添加人 / 备注）与删除（带二次确认）
- 离线版：打开时略放大显示主城区，滚轮缩放、拖动平移、双击放大、+/- 按钮、窗口大小自适应
- 添加标记时会自动记住上次填写的添加人姓名，下次自动填充
- 离线版数据保存在 exe 同目录的 `data/markers.json`，把整个文件夹（含数据）压缩发给别人即可共享查看和修改
- **管理员界面**：主界面点击「管理员界面」打开独立窗口（也支持 `--admin` 启动参数直接打开），可审核收件箱里别人提交的修改、逐项批准合并到本地数据，并选择改动一键 `git commit + git push` 到 GitHub 仓库的 `shared/markers.json`
- 桌面版单实例运行，无边框/菜单栏干扰，界面简洁

## 项目结构

```
.
├── server.js               # 在线版后端（Express + node:sqlite）
├── public/                 # 在线版前端（Leaflet + OpenStreetMap）
├── shared/
│   └── markers.json        # 管理员批准后发布的共享标记数据
├── desktop/                # 离线桌面版（Electron）
│   ├── main.js             # 主进程：窗口、本地 JSON 存储、管理员逻辑、IPC
│   ├── preload.js          # contextBridge 暴露安全 API
│   ├── renderer/           # 离线页面（Leaflet 本地资源 + 地图大图缩放）
│   │   └── admin.*         # 管理员界面（审核收件箱、上传 GitHub）
│   ├── assets/             # 应用图标；harbin-map.jpg 由脚本生成（不提交）
│   └── scripts/
│       ├── build-map.mjs   # 下载高德瓦片并拼接成哈尔滨主城区大图
│       ├── build-icon.mjs  # 生成应用图标（png / ico）
│       ├── package.mjs     # 打包 Windows 便携版
│       ├── smoke-test.cjs  # 端到端冒烟测试（添加 → 编辑 → 删除）
│       └── admin-smoke.cjs # 管理员流程测试（收件箱审核 → 临时 git 仓库上传推送）
└── ...
```

## 环境要求

- Node.js 22+（推荐 24，在线版依赖内置 `node:sqlite`）
- Windows 10/11（桌面版打包目标为 win32 x64）

## 快速开始

### 在线网页版

```bash
npm install
npm start
```

打开 http://localhost:3000 。

### 离线桌面版（开发运行）

```bash
cd desktop
npm install
npm run build:map   # 首次需要联网，生成 assets/harbin-map.jpg（约 5.5MB）
npm start
```

如果 Electron 下载缓慢，可使用国内镜像：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_CUSTOM_DIR="{{ version }}"
npm install
```

### 打包成 Windows 便携版

```bash
cd desktop
npm run package
```

产物位于 `dist/HarbinMap-win32-x64/哈尔滨美食地图.exe`，整个文件夹可直接双击运行，也可以复制到其他 Windows 电脑使用。

### 冒烟测试

```bash
cd desktop
npm run test:smoke   # 地图 / 添加 / 编辑 / 删除
npm run test:admin   # 管理员：收件箱审核、批准合并、上传推送到临时 git 仓库
```

## 数据存储

- 在线版：`data/harbin-map.db`（SQLite）
- 离线版：打包后为 exe 同目录 `data/markers.json`；开发模式为 `desktop/data/markers.json`
- 已发布共享数据：仓库根目录 `shared/markers.json`（由管理员界面审核后提交推送）
- 收件箱：打包后为 exe 同目录 `inbox/`；开发模式为 `desktop/inbox/`（存放别人提交待审的 `*.json`）

`markers.json` 中每条记录的结构：

```json
{
  "id": 1,
  "name": "老厨家锅包肉",
  "note": "外酥里嫩，人均 60",
  "category": "food",
  "author": "小明",
  "x": 3520,
  "y": 3260,
  "createdAt": "2026-12-28T03:42:59.939Z"
}
```

其中 `category` 为 `food`（美食）或 `fun`（好玩）；`author` 为添加人姓名（选填，旧数据没有该字段时照常兼容）；`x` / `y` 为地图图片像素坐标（原图 6912 × 6912，原点在左上角）。

## 分享离线副本

把打包后的 `HarbinMap-win32-x64` 文件夹（含 `data/markers.json`）压缩发给别人，对方解压后双击 exe 即可看到标记，并可以自行添加、编辑、删除。

注意：这是离线副本，各份数据彼此独立、不会自动同步；如果对方修改后想合并回来，可以走下面的管理员审核流程。

## 管理员界面

主界面左侧点击「管理员界面」即可在新窗口打开（也可以用 `哈尔滨美食地图.exe --admin` 直接启动管理窗口）。

**一、收件箱提交（审核别人的修改）**

1. 让朋友把其软件目录下的 `data\markers.json` 发给你，改名为 `对方姓名.json` 放进 exe 同目录的 `inbox` 文件夹；也可以点管理员界面右上角「导入提交文件…」直接选取文件（会自动复制到收件箱）。
2. 管理员界面按提交文件列出与本地数据的差异：新增标记、修改了哪些字段（名称 / 分类 / 添加人 / 备注 / 位置），缺少的旧标记不会被误判为删除。
3. 勾选可以接受的改动，点「批准选中项」合并到本地数据；新增标记会自动分配新编号；已批准的改动会自动从待审列表消失。

**二、待上传到 GitHub（批准并发布）**

1. 界面会对比本地数据与仓库中已发布的 `shared/markers.json`，列出新增 / 修改 / 删除。
2. 勾选要公开的改动，点「批准并上传到 GitHub」，软件会写入 `shared/markers.json` 并自动执行 `git add / git commit / git push`，上传结果显示在页面底部。
3. 上传需要本机已安装 Git 并完成过 GitHub 登录授权；软件会自动向上查找包含 `.git` 的项目根目录，找不到时可在界面中手动「选择项目目录…」。

## 地图与数据来源

- 离线版地图大图由 `desktop/scripts/build-map.mjs` 从高德地图公开瓦片接口获取并拼接（瓦片数据 © 高德地图）。图片仅用于本地个人学习使用，**不随本仓库分发**，使用时请遵守高德地图的服务条款。
- 在线版底图来自 OpenStreetMap（© OpenStreetMap contributors）。
- 地图交互库：Leaflet（BSD-2-Clause）。

## 技术栈

- 前端：Leaflet 1.9、原生 JavaScript / HTML / CSS
- 在线后端：Express 4、Node.js 内置 `node:sqlite`
- 离线桌面：Electron、sharp（仅在生成地图图片和图标时用于构建）
- 打包：@electron/packager

## 开源协议

[MIT](./LICENSE) © lu-haifeng23333

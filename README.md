# 哈尔滨美食地图（Harbin Food Map）

一个用来标记哈尔滨美食与好去处的开源小项目，使用者端与管理端分离：

- **手机使用者端（Android）**：`mobile/` —— 离线地图 App，可在地图上添加 / 编辑 / 删除标记，点「提交给管理员」导出提交文件，发给管理员审核
- **电脑管理端（Windows）**：`desktop/` —— Electron 管理员软件，审核收件箱里的用户提交、逐项批准合并，并一键上传（`git commit + push`）到 GitHub 仓库的 `shared/markers.json`
- **在线网页版（保留）**：根目录 `server.js` + `public/` —— Leaflet + OpenStreetMap 的早先网页版本

```
手机用户（Android App）──导出「提交-XXX.json」──▶ 微信/QQ 发给管理员
                                                    │
                                                    ▼
管理员（电脑 管理端 exe）──导入收件箱──▶ 勾选批准 ──▶ 合并本地数据 ──▶ 批准并上传 GitHub（shared/markers.json）
```

## 功能

**手机使用者端**
- 离线地图（高德瓦片拼接的大图内置于 APK），支持双指缩放、拖动平移、双击放大，初始视图略放大显示主城区
- 点击地图任意位置添加标记，分类「美食 / 好玩」，可填写备注和添加人姓名
- 点击标记查看详情，支持编辑与删除（带二次确认）
- 自动记住上次填写的添加人姓名
- **「同步最新内容」**：联网从 GitHub 拉取最新的 `shared/markers.json`（优先 `raw.githubusercontent.com`，失败自动回退 `cdn.jsdelivr.net`），把管理员已批准的新增 / 更新 / 删除同步到本机；本地尚未提交的新增、修改会自动保留（同编号冲突时本地保留、远程标记另分配新编号），并显示「新增 / 更新 / 删除 / 保留本地」数量提示
- 「提交给管理员」：把当前全部标记导出为 `提交-<姓名>-<时间>.json` 到手机 `Download/HarbinMap/` 并弹出分享面板，发给管理员即可
- 数据保存在 App 私有目录 `markers.json`，首次启动使用内置的已发布共享数据作为初始标记；上次同步的远程快照保存在本地（用于识别远程删除）

**电脑管理端**
- 独立的管理员界面（管理端 exe 只保留管理功能，不再包含地图使用者界面）
- **收件箱提交**：把手机用户发回的 `提交-XXX.json` 放进 `inbox` 文件夹，或点「导入提交文件…」选择文件；界面逐项列出新增标记、修改了哪些字段（名称 / 分类 / 添加人 / 备注 / 位置），旧副本缺少的标记不会被误判为删除
- 勾选认可的改动点「批准选中项」合并到管理端本地数据（新增标记自动分配新编号，重复提交自动去重）
- **待上传到 GitHub**：对比本地数据与仓库 `shared/markers.json` 的新增 / 修改 / 删除，勾选后点「批准并上传到 GitHub」，自动写入文件并执行 `git add / commit / push`，页面显示上传日志

## 项目结构

```
.
├── server.js                 # 早先在线网页版后端（Express + node:sqlite）
├── public/                   # 早先在线网页版前端
├── shared/
│   └── markers.json          # 管理员批准后发布的共享标记数据（手机端初始数据来源）
├── desktop/                  # 电脑管理端（Electron，打包为 哈尔滨美食地图-管理员.exe）
│   ├── main.js               # 主进程：管理员状态、收件箱审核、合并、git 上传
│   ├── preload.js            # contextBridge 暴露 adminAPI
│   ├── renderer/
│   │   └── admin.*           # 管理员界面
│   ├── assets/               # 应用图标；harbin-map.jpg 由脚本生成（不提交）
│   └── scripts/
│       ├── build-map.mjs     # 下载高德瓦片并拼接哈尔滨主城区大图（手机地图共用）
│       ├── build-icon.mjs    # 生成管理端图标（png / ico）
│       ├── package.mjs       # 打包 Windows 管理端
│       └── admin-smoke.cjs   # 管理流程自动化测试（收件箱审核 → 临时 git 仓库上传推送）
└── mobile/                   # 手机使用者端（Android）
    ├── www/                  # 使用者页面（Leaflet 本地资源 + 离线大图 + 表单 + 导出提交）
    ├── scripts/
    │   ├── prepare.mjs       # 复制地图大图、生成初始标记、同步资源到 Android assets
    │   ├── build-apk.mjs     # 调用 Gradle 构建 APK 并复制到 dist/
    │   ├── mobile-smoke.cjs  # 手机页面自动化测试（添加 / 编辑 / 删除 / 导出）
    │   └── run-smoke.mjs
    └── android/              # Android WebView 原生壳工程（Java，无第三方依赖）
        └── app/src/main/java/com/harbin/foodmap/MainActivity.java
```

## 环境要求

- Node.js 22+（推荐 24，在线版依赖内置 `node:sqlite`）
- Windows 10/11（管理端打包目标 win32 x64）
- 打包 Android APK 还需要：
  - JDK 17（设置 `JAVA_HOME`）
  - Android SDK：platform-tools、`platforms;android-35`、`build-tools;35.0.0`（设置 `ANDROID_HOME`）

## 快速开始

### 1. 生成离线地图大图（两端共用，需联网一次）

```bash
cd desktop
npm install
npm run build:map   # 生成 desktop/assets/harbin-map.jpg（约 5.5MB）和 map-meta.json
```

Electron 下载缓慢时可使用镜像：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_CUSTOM_DIR="{{ version }}"
npm install
```

### 2. 构建手机端 APK

```bash
cd mobile
npm run prepare:www   # 复制地图大图、由 shared/markers.json 生成初始标记、同步到 Android 工程
npm run build:apk     # Gradle 构建 debug APK，输出到 dist/哈尔滨美食地图-安卓版.apk
npm run test:smoke    # 手机页面自动化测试（使用 desktop 里的 Electron 模拟手机尺寸运行）
```

`build-apk.mjs` 会优先读取环境变量 `JAVA_HOME` / `ANDROID_HOME`，也兼容默认路径 `C:\Users\<用户名>\AndroidTools\jdk17` 与 `...\AndroidTools\sdk`。

**从零准备 Android 构建环境（概要）**

1. 下载并解压 JDK 17（如 Microsoft OpenJDK 17）到任意目录，设 `JAVA_HOME` 指向它。
2. 下载 Android `commandlinetools-win-*_latest.zip`，解压到 `<sdk>\cmdline-tools\latest\`。
3. 执行：
   ```powershell
   sdkmanager.bat --sdk_root=<sdk> --licenses
   sdkmanager.bat --sdk_root=<sdk> "platform-tools" "platforms;android-35" "build-tools;35.0.0"
   ```
4. 设置 `ANDROID_HOME=<sdk>`，然后执行 `npm run build:apk`。

`npm run prepare:www` 生成的 `mobile/www/assets/*` 与 `mobile/android/app/src/main/assets/www/` 属于构建产物，不提交到仓库。

### 3. 打包电脑管理端

```bash
cd desktop
npm run package
```

产物位于 `dist/HarbinMap-Admin-win32-x64/哈尔滨美食地图-管理员.exe`，整个文件夹可直接运行或复制到其他 Windows 电脑。

### 4. 管理端自动化测试

```bash
cd desktop
npm run test:admin   # 收件箱审核、批准合并、临时 git 仓库 commit + push
```

### 5. 早先在线网页版（可选）

```bash
npm install
npm start
```

打开 http://localhost:3000 。

## 使用流程

1. 把 `dist/哈尔滨美食地图-安卓版.apk` 发给使用手机的朋友安装（需允许安装未知来源应用）。
2. 朋友在手机上添加 / 修改标记，点「提交给管理员」，把导出的 `提交-XXX.json` 通过微信或 QQ 发给你；也可以随时点「同步最新内容」拉取管理员最新批准的标记（手机需能访问 GitHub 或 jsDelivr）。
3. 你在电脑打开 `哈尔滨美食地图-管理员.exe`：
   - 把收到的文件放进管理端同目录的 `inbox` 文件夹，或点击「导入提交文件…」选择文件；
   - 审核每项新增 / 修改，勾选认可的项点「批准选中项」合并到本地数据；
   - 在「待上传到 GitHub」区域勾选要公开的改动，点「批准并上传到 GitHub」。
4. 上传需要本机已安装 Git 并完成过 GitHub 登录授权；管理端会自动向上查找包含 `.git` 的项目根目录，找不到时可点「选择项目目录…」。

## 数据存储

- 手机端：App 私有目录 `markers.json`；首次启动使用 APK 内置的 `seed-markers.json`（打包时来自 `shared/markers.json`）；同步功能需要 `INTERNET` 权限，从仓库的 `shared/markers.json` 读取已发布数据
- 管理端本地数据：管理端 exe 同目录 `data/markers.json`（首次启动若不存在会自动从仓库 `shared/markers.json` 初始化）
- 已发布共享数据：仓库根目录 `shared/markers.json`
- 管理端收件箱：管理端 exe 同目录 `inbox/`（开发模式为 `desktop/inbox/`）
- 早先在线版：`data/harbin-map.db`（SQLite）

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

## 地图与数据来源

- 离线地图大图由 `desktop/scripts/build-map.mjs` 从高德地图公开瓦片接口获取并拼接（瓦片数据 © 高德地图）。图片仅用于本地个人学习使用，**不随本仓库分发**，使用时请遵守高德地图的服务条款。
- 早先在线版底图来自 OpenStreetMap（© OpenStreetMap contributors）。
- 地图交互库：Leaflet（BSD-2-Clause）。

## 技术栈

- 手机端：Android WebView（Java 原生壳，无第三方依赖）+ Leaflet 1.9 + 原生 JavaScript / HTML / CSS
- 管理端：Electron、Node.js 内置模块、@electron/packager、sharp（仅构建地图 / 图标时使用）
- 早先在线版：Express 4、node:sqlite

## 开源协议

[MIT](./LICENSE) © lu-haifeng23333

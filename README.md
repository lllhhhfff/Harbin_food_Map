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
- **高德在线矢量地图**（高德 JS API 2.0，需要网络）：路名与标注清晰，初始定位到主城区，支持双指缩放、拖动平移；Key 与安全密钥放在本地 `mobile/amap.config.json`（不提交仓库），构建时注入 APK
- **离线兜底地图**：无网络 / 高德加载失败时自动切换为内置离线大图（EPSG:3857 按高德瓦片经纬度边界定位，与在线底图坐标一致），并提示「当前为离线底图」
- **可折叠面板**：左上角默认折叠成小按钮（显示模式徽标），点开才展开图例、区域筛选、模式切换、同步/提交按钮，不遮挡地图；折叠状态自动记忆
- **底部弹层**：标记详情、添加/编辑、删除确认都是大字号手机底部卡片；支持顶部「收起」按钮、点击遮罩、下滑手势和安卓返回键关闭；已适配 Android 15 全面屏状态栏/导航栏安全区与软键盘弹出（adjustResize，按钮不会被键盘遮挡）
- **区域字段与筛选**：标记带 `area` 字段（道里/道外/南岗/香坊/松北/平房/呼兰/阿城/双城/其他），添加时自动推荐（高德逆地理编码，离线时按坐标猜区），面板可按区域筛选
- **双模式**：默认「使用者」模式只读；展开面板可切换「添加者」模式（带确认），可添加标记、编辑/删除自己的本地草稿；管理员已发布的标记只读，可「提交修改建议」，审核通过并同步后自动生效
- **「同步最新内容」**：联网从 GitHub 拉取最新的 `shared/markers.json`（优先 `raw.githubusercontent.com`，失败自动回退 `cdn.jsdelivr.net`），把管理员已批准的新增 / 更新 / 删除同步到本机；本地草稿/修改建议如已通过审批会自动对齐为已发布状态，未通过的本地新增保留（同编号冲突时重新分配编号），并显示数量提示
- 「提交给管理员」：添加者模式下把当前全部标记（含待审修改建议）导出为 `提交-<姓名>-<时间>.json` 到手机 `Download/HarbinMap/` 并弹出分享面板
- 数据保存在 App 私有目录 `markers.json`，首次启动使用内置的已发布共享数据作为初始标记；同步基线与修改建议保存在本地存储

**电脑管理端**
- 独立的管理员界面（管理端 exe 只保留管理功能，不再包含地图使用者界面）
- **收件箱提交**：把手机用户发回的 `提交-XXX.json` 放进 `inbox` 文件夹，或点「导入提交文件…」选择文件；界面逐项列出新增标记、修改了哪些字段（名称 / 分类 / 区域 / 添加人 / 备注 / 位置），旧副本缺少的标记不会被误判为删除；兼容旧版 `x/y` 坐标提交并自动换算为经纬度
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
│       ├── build-map.mjs     # 下载高德瓦片并拼接哈尔滨主城区大图（手机离线底图共用）
│       ├── build-icon.mjs    # 生成管理端图标（png / ico）
│       ├── migrate-markers.mjs # 旧数据迁移：x/y 像素 → lng/lat 经纬度 + 自动补齐区域
│       ├── package.mjs       # 打包 Windows 管理端
│       └── admin-smoke.cjs   # 管理流程自动化测试（收件箱审核 → 临时 git 仓库上传推送）
└── mobile/                   # 手机使用者端（Android）
    ├── amap.config.example.json # 高德 Web端(JS API) Key 配置模板（真实配置 amap.config.json 不提交）
    ├── www/                  # 使用者页面（高德 JS API 在线地图 + Leaflet 离线兜底 + 底部弹层）
    ├── scripts/
    │   ├── prepare.mjs       # 复制离线地图/元数据、生成初始标记与高德配置、同步到 Android assets
    │   ├── build-apk.mjs     # 调用 Gradle 构建 APK 并复制到 dist/
    │   ├── mobile-smoke.cjs  # 手机页面自动化测试（模式权限、添加/编辑/删除草稿、建议、区域筛选、同步）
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

先在 `mobile/amap.config.json` 填入高德 Web端(JS API) 的 Key 与安全密钥（可从 `amap.config.example.json` 复制，该文件已被 `.gitignore` 忽略，不会提交；不填则 App 只使用离线底图）：

```json
{ "key": "你的Key", "securityJsCode": "你的安全密钥" }
```

```bash
cd mobile
npm run prepare:www   # 复制地图大图/元数据、由 shared/markers.json 生成初始标记、注入高德配置、同步到 Android 工程
npm run build:apk     # Gradle 构建 debug APK，输出到 dist/哈尔滨美食地图-安卓版.apk
npm run test:smoke    # 手机页面自动化测试（强制离线后端，使用 desktop 里的 Electron 模拟手机尺寸运行）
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
2. 朋友默认处于「使用者模式」（只读浏览）；需要标记时在左上角面板切换到「添加者模式」，添加 / 编辑 / 删除自己的草稿标记；想修改已发布标记可点标记后「提交修改建议」。
3. 朋友点「提交给管理员」把导出的 `提交-XXX.json` 通过微信或 QQ 发给你；也可以随时点「同步最新内容」拉取管理员最新批准的标记（手机需能访问高德地图 / GitHub 或 jsDelivr）。
4. 你在电脑打开 `哈尔滨美食地图-管理员.exe`：
   - 把收到的文件放进管理端同目录的 `inbox` 文件夹，或点击「导入提交文件…」选择文件；
   - 审核每项新增 / 修改（含区域），勾选认可的项点「批准选中项」合并到本地数据；
   - 在「待上传到 GitHub」区域勾选要公开的改动，点「批准并上传到 GitHub」。
5. 上传需要本机已安装 Git 并完成过 GitHub 登录授权；管理端会自动向上查找包含 `.git` 的项目根目录，找不到时可点「选择项目目录…」。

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
  "area": "道里区",
  "lng": 126.63137,
  "lat": 45.76851,
  "createdAt": "2026-12-28T03:42:59.939Z"
}
```

其中 `category` 为 `food`（美食）或 `fun`（好玩）；`author` 为添加人姓名（选填）；`area` 为所属区域（可选：道里区/道外区/南岗区/香坊区/松北区/平房区/呼兰区/阿城区/双城区/其他）；`lng` / `lat` 为高德 GCJ-02 经纬度。旧版本使用图片像素 `x` / `y` 的数据仍兼容：读取时自动按离线地图边界换算为经纬度，可用 `desktop/scripts/migrate-markers.mjs` 一次性迁移文件。

## 地图与数据来源

- 手机端在线底图与逆地理编码使用高德地图 JS API 2.0（需 `mobile/amap.config.json` 配置你自己的 Key 与安全密钥，使用遵循高德开放平台条款；Key 会随 APK 分发）。
- 离线兜底地图大图由 `desktop/scripts/build-map.mjs` 从高德地图公开瓦片接口获取并拼接（瓦片数据 © 高德地图）。图片仅用于本地个人学习使用，**不随本仓库分发**，使用时请遵守高德地图的服务条款。
- 早先在线版底图来自 OpenStreetMap（© OpenStreetMap contributors）。
- 地图交互库：高德 JS API 2.0、Leaflet 1.9（BSD-2-Clause，离线兜底）。

## 技术栈

- 手机端：Android WebView（Java 原生壳，无第三方依赖）+ 高德 JS API 2.0 + Leaflet 1.9（离线兜底）+ 原生 JavaScript / HTML / CSS
- 管理端：Electron、Node.js 内置模块、@electron/packager、sharp（仅构建地图 / 图标时使用）
- 早先在线版：Express 4、node:sqlite

## 开源协议

[MIT](./LICENSE) © lu-haifeng23333

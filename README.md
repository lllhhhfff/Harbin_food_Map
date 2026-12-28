# 哈尔滨美食地图（Harbin Food Map）

仓库镜像：
- GitHub：https://github.com/lllhhhfff/Harbin_food_Map
- Gitee（国内访问更快）：https://gitee.com/lu-haifeng23333/food_map

一个用来标记哈尔滨美食与好去处的开源小项目，使用者端与管理端分离：

- **手机使用者端（Android）**：`mobile/` —— 高德在线地图（离线兜底），使用者/添加者双模式，添加/修改/删除建议统一进入「待提交」，可直接提交到 Gitee 仓库（优先，国内直连；未配置时提交到 GitHub）等待管理员同意
- **电脑管理端（Windows）**：`desktop/` —— Electron 管理端，刷新 Gitee 上的提交建议，逐项勾选同意/忽略，同意后自动更新 `shared/markers.json` 并 commit + push 到 Gitee 和 GitHub（GitHub 失败不影响 Gitee 发布）
- **早先在线网页版（保留）**：根目录 `server.js` + `public/`

```
手机用户（添加者模式）──待提交改动──▶ 提交到 Gitee（submissions/xxx.json，GitHub 备用）
                                          │  （失败可导出文件微信发管理员 → 管理端导入收件箱）
                                          ▼
管理员（电脑管理端）──刷新 Gitee 提交──▶ 逐项同意/忽略 ──▶ 自动更新 shared/markers.json + commit + push（Gitee + GitHub）
                                          │
手机用户点「同步最新内容」 ◀──────────────┘  已通过的待提交项自动清除
```

## 功能

**手机使用者端**
- **高德在线矢量地图**（JS API 2.0，需要网络；Key 与安全密钥在本地 `mobile/amap.config.json`，不提交仓库）；文字清晰，初始定位主城区
- **离线兜底**：无网络 / 高德加载失败时自动切回内置离线大图（按经纬度定位，与在线底图一致）
- **可折叠面板**：左上角默认折叠成带模式徽标的小按钮；底部弹层支持顶部「收起」、点击遮罩、下滑手势、安卓返回键关闭，已适配 Android 15 全面屏安全区与软键盘
- **双模式**：默认「使用者」模式只读；切换到「添加者」模式（需确认）后可添加标记、对已发布标记提交修改建议或删除建议
- **多城市支持与城市切换**：标记带 `city`（城市名）与 `adcode`（行政区划代码），可在中国大陆任意城市添加标记；面板显示当前城市，点「切换城市」支持**自动定位当前城市**（高德 CitySearch）、**搜索城市**（DistrictSearch）与**常用城市列表**；地图只显示当前城市的标记，切换后自动定位到该城市中心
- **区域字段与筛选**：`area` 为区/县名（任意城市，添加时高德逆地理自动识别，可手动修改），面板区域筛选动态取自当前城市已有区县；哈尔滨离线模式按坐标推断区名
- **离线兜底仅哈尔滨**：其他城市需联网使用高德在线地图（无网络时切到其他城市会提示离线底图仅支持哈尔滨市）
- **待提交列表**：新增草稿、修改建议、删除建议统一管理，可编辑、撤回；面板显示「待提交 (N)」
- **提交建议**：优先通过 Gitee API（`mobile/gitee.config.json`）把改动以增量格式（`items: add/update/delete`）覆盖写入 `submissions/<作者>-<设备ID>.json`（同一设备重复提交更新同一份，支持多次修改再提交）；未配置 Gitee 时回退 GitHub API；显示“已提交，有新修改可重新提交”等状态
- **失败兜底**：无网络或 Token 失效时提示原因，并可「导出文件（备用）」发给管理员
- **同步最新内容**：拉取 `shared/markers.json`（优先 Gitee raw，其次 raw.githubusercontent.com，最后 cdn.jsdelivr.net），已通过的草稿/修改建议/删除建议自动更新并清出待提交列表；未通过的保留；处理远程删除、编号冲突等

**电脑管理端**
- 一屏完成审核：点击「刷新 Gitee 提交」从 Gitee 拉取仓库 `submissions/*.json`（Gitee 国内直连不需代理），也列出收件箱里的文件（兼容旧版全量 `markers.json` 提交和微信导入的提交文件）
- 每份提交显示提交人、时间与改动项（新增 / 修改字段差异 / 删除对象）；支持多城市数据，审核详情与 diff 均展示「城市」与「区域」，旧版无城市字段的提交自动归为哈尔滨市
- **逐项勾选**后：点「同意选中项」→ 应用到数据并写入 `shared/markers.json`、从提交中移除已处理项（全部处理完删除该文件），自动 `git commit` 并分别推送 **Gitee（主，必须成功）** 与 **GitHub（同时尝试，失败只提示不阻断）**；点「忽略选中项」→ 仅从提交中移除，不发布
- 推送失败会自动 `git pull --rebase` 重试一次，并显示完整日志
- 本机手动更新代码时：`git push gitee main`（直连）与 `git push origin main`（GitHub，需代理）分别推送

## 项目结构

```
.
├── server.js                 # 早先在线网页版后端（Express + node:sqlite）
├── public/                   # 早先在线网页版前端
├── shared/markers.json       # 正式发布的标记数据（手机端同步源）
├── submissions/              # 手机端直接提交的待审建议（管理员同意后自动清理）
├── desktop/                  # 电脑管理端（Electron，打包为 哈尔滨美食地图-管理员.exe）
│   ├── main.js               # 主进程：提交解析、逐项审批、删除/归档、git 拉取/推送
│   ├── preload.js            # contextBridge 暴露 adminAPI
│   ├── renderer/admin.*      # 管理端界面
│   ├── assets/               # 应用图标；harbin-map.jpg 由脚本生成（不提交）
│   └── scripts/
│       ├── build-map.mjs     # 下载高德瓦片拼接哈尔滨主城区大图（手机离线底图共用）
│       ├── build-icon.mjs    # 生成管理端图标
│       ├── migrate-markers.mjs # 旧数据迁移：x/y 像素 → lng/lat + 自动补齐区域
│       ├── package.mjs       # 打包 Windows 管理端
│       └── admin-smoke.cjs   # 管理流程自动化测试
└── mobile/                   # 手机使用者端（Android）
    ├── amap.config.example.json   # 高德 JS API Key 模板（真实配置 amap.config.json 不提交）
    ├── github.config.example.json # GitHub 提交 Token 模板（真实配置 github.config.json 不提交）
    ├── www/                  # 使用者页面（高德在线地图 + Leaflet 离线兜底 + 待提交 + GitHub 提交）
    ├── scripts/
    │   ├── prepare.mjs       # 生成种子数据/地图/配置并同步到 Android assets
    │   ├── build-apk.mjs     # Gradle 构建 APK 并复制到 dist/
    │   ├── mobile-smoke.cjs  # 手机页面自动化测试（模式/草稿/建议/提交/同步）
    │   └── run-smoke.mjs
    └── android/              # Android WebView 原生壳工程（Java，无第三方依赖）
```

## 环境要求

- Node.js 22+（推荐 24）
- Windows 10/11（管理端打包 win32 x64）
- 打包 Android APK：JDK 17（`JAVA_HOME`）、Android SDK：platform-tools、`platforms;android-35`、`build-tools;35.0.0`（`ANDROID_HOME`）

## 快速开始

### 1. 生成离线地图大图（需联网一次）

```bash
cd desktop
npm install
npm run build:map   # 生成 desktop/assets/harbin-map.jpg（约 5.5MB）和 map-meta.json
```

Electron 下载慢时可用镜像：

```powershell
$env:ELECTRON_MIRROR="https://npmmirror.com/mirrors/electron/"
$env:ELECTRON_CUSTOM_DIR="{{ version }}"
npm install
```

### 2. 配置手机端凭据（均不提交仓库）

`mobile/amap.config.json`（高德 Web端(JS API) Key + 安全密钥，不填则只使用离线底图）：

```json
{ "key": "你的Key", "securityJsCode": "你的安全密钥" }
```

`mobile/gitee.config.json`（**推荐**，Gitee 私人令牌，勾选 `projects` 仓库读写权限；国内手机可直接提交建议）：

```json
{ "owner": "lu-haifeng23333", "repo": "food_map", "branch": "main", "token": "你的 Gitee 私人令牌" }
```

`mobile/github.config.json`（备用，GitHub Fine-grained Token，仅本仓库 Contents 读写权限）：

```json
{ "owner": "lllhhhfff", "repo": "Harbin_food_Map", "branch": "main", "token": "github_pat_xxx" }
```

两者都配置时优先用 Gitee 提交；都未配置时只能使用「导出文件（备用）」发给管理员。

### 3. 构建手机端 APK

```bash
cd mobile
npm run prepare:www   # 生成种子数据/地图元数据/注入配置、同步到 Android 工程
npm run build:apk     # 构建 debug APK → dist/哈尔滨美食地图-安卓版.apk
npm run test:smoke    # 手机页面自动化测试（强制离线后端 + 模拟 GitHub API）
```

`build-apk.mjs` 优先读取 `JAVA_HOME`/`ANDROID_HOME`，也兼容默认路径 `C:\Users\<用户名>\AndroidTools\jdk17` 与 `...\Tools\sdk`。

**从零准备 Android 构建环境（概要）**

1. 解压 JDK 17 并设置 `JAVA_HOME`。
2. 下载 Android `commandlinetools-win-*_latest.zip` 解压到 `<sdk>\cmdline-tools\latest\`。
3. 执行 `sdkmanager.bat --sdk_root=<sdk> --licenses` 及 `sdkmanager.bat --sdk_root=<sdk> "platform-tools" "platforms;android-35" "build-tools;35.0.0"`。
4. 设置 `ANDROID_HOME=<sdk>` 后执行 `npm run build:apk`。

### 4. 打包电脑管理端

```bash
cd desktop
npm run package
```

产物：`dist/HarbinMap-Admin-win32-x64/哈尔滨美食地图-管理员.exe`。
管理端测试：`npm run test:admin`（使用临时 git 仓库端到端验证刷新/同意/忽略/删除提交/推送）。

## 使用流程

1. 把 `dist/哈尔滨美食地图-安卓版.apk` 发给朋友安装（需允许安装未知来源应用）；默认「使用者模式」，需要标记时在左上角面板切换「添加者模式」。
2. 朋友在左上角面板可「切换城市」（自动定位 / 搜索 / 常用列表），只显示当前城市标记；添加标记、对已发布标记提交修改/删除建议后，打开「待提交」→「提交到 Gitee」；若网络不通可「导出文件（备用）」发微信。非哈尔滨城市需要联网使用高德在线地图，哈尔滨保留离线兜底。
3. 你在电脑打开 `哈尔滨美食地图-管理员.exe`，点 **「刷新 Gitee 提交」**（国内直连即可；也可把微信收到的文件用「导入提交文件…」）。
4. 在待审建议中逐项勾选，点「同意选中项」→ 自动更新 `shared/markers.json`、清理提交文件并 commit + push；不需要的项可忽略。
5. 手机端点击「同步最新内容」即可获得管理员同意后的最新地图标记，已通过的待提交项自动消失。

## 数据存储

- 手机端：App 私有目录 `markers.json`；首次启动使用 APK 内置种子（打包时来自 `shared/markers.json`）
- 管理端本地数据：exe 同目录 `data/markers.json`（首次启动自动从 `shared/markers.json` 初始化；同意建议后与 shared 保持同步）
- 已发布共享数据：仓库根目录 `shared/markers.json`
- 待审建议：仓库 `submissions/<作者>-<设备ID>.json`；收件箱兜底为管理端 exe 同目录 `inbox/`

`markers.json` 每条记录：

```json
{
  "id": 1,
  "name": "老厨家锅包肉",
  "note": "外酥里嫩，人均 60",
  "category": "food",
  "author": "小明",
  "city": "哈尔滨市",
  "adcode": "230100",
  "area": "道里区",
  "lng": 126.63137,
  "lat": 45.76851,
  "createdAt": "2026-12-28T03:42:59.939Z"
}
```

`category` 为 `food`/`fun`；`city`/`adcode` 为城市名与行政区划代码（旧数据或旧提交缺少时默认按哈尔滨市处理）；`area` 为区/县名（任意城市，≤20 字）；`lng`/`lat` 为高德 GCJ-02 经纬度（支持中国大陆范围）；旧版哈尔滨 `x`/`y` 像素坐标数据读取时仍自动换算兼容（`desktop/scripts/migrate-markers.mjs` 可一次性迁移并补全 city/adcode）。

提交文件（新版）格式：

```json
{
  "format": "harbin-food-map-submission",
  "version": 2,
  "submissionId": "sub-20261228-1830-ab12cd34",
  "author": "小明",
  "deviceId": "dev-1a2b3c4d",
  "createdAt": "2026-12-28T10:30:00.000Z",
  "baseVersion": "1a2b3c4d",
  "items": [
    { "action": "add", "marker": { "name": "...", "category": "food", "area": "道里区", "lng": 126.6, "lat": 45.7 } },
    { "action": "update", "id": 3, "marker": { "id": 3, "...": "..." } },
    { "action": "delete", "id": 5 }
  ],
  "markers": [ "完整快照，兼容旧版管理端" ]
}
```

## 地图与数据来源

- 在线底图与逆地理编码：高德地图 JS API 2.0（需配置自己的 Key，遵循高德开放平台条款）。
- 离线兜底大图：`desktop/scripts/build-map.mjs` 从高德公开瓦片接口拼接（瓦片数据 © 高德地图），仅用于本地个人学习使用，不随仓库分发。
- 早先在线版底图来自 OpenStreetMap（© OpenStreetMap contributors）。
- 地图交互库：高德 JS API 2.0、Leaflet 1.9（BSD-2-Clause，离线兜底）。

## 技术栈

- 手机端：Android WebView（Java 原生壳，无第三方依赖）+ 高德 JS API 2.0 + Leaflet 1.9 + 原生 JavaScript / HTML / CSS
- 管理端：Electron、Node.js 内置模块、@electron/packager、sharp（仅构建地图/图标使用）
- 早先在线版：Express 4、node:sqlite

## 开源协议

[MIT](./LICENSE) © lu-haifeng23333

# CloudBase 静态部署

部署是可选项。不开公网地址时，本项目也可以完整本地使用；部署只是在浏览器里分发这份纯前端应用代码。

## 推荐部署平台

推荐使用腾讯云 CloudBase 静态网站托管。当前项目是纯前端 Vite 应用，生产构建结果是 `dist/` 静态目录，不需要后端服务器、数据库或 Node 运行时。

## 前置条件

- 腾讯云账号。
- 已完成腾讯云实名认证。
- 已创建一个 CloudBase 环境。
- 本机已安装 Node.js 和 npm。
- 本项目在本地可以通过 `npm run build`。

不要把腾讯云账号、密钥、环境 ID 或登录凭据提交到 Git 仓库。
不要把真实志愿表或 Quark Excel 放进部署产物；发布前务必运行隐私检查。

## 最简单部署方式：上传 dist

```bash
npm install
npm run build
npm run check:dist-privacy
```

然后：

1. 打开腾讯云 CloudBase 控制台。
2. 进入目标环境的静态网站托管。
3. 新建部署或更新部署。
4. 上传本地 `dist/` 目录。
5. 发布。
6. 复制平台提供的公网访问地址。
7. 用手机流量和普通国内网络测试访问。

第一版可以直接使用 CloudBase 平台提供的访问地址。

## CLI 可选部署方式

```bash
npm install -g @cloudbase/cli
tcb login
npm run build
npm run check:dist-privacy
tcb hosting deploy dist -e <你的CloudBase环境ID>
```

CloudBase CLI 的包名、登录方式和参数可能会随官方工具更新而变化；如果命令与当前环境不匹配，请以腾讯云 CloudBase 官方文档为准。

## 自定义域名与备案

- 第一版可先直接使用平台提供的访问地址。
- 若后续希望绑定自己的域名并启用中国大陆 CDN 加速，需要根据腾讯云控制台要求完成备案等流程。
- 本项目本身不需要后端服务器。

## GitHub Pages 可选方式

如果只是做开源项目演示，也可以使用 GitHub Pages。当前 Vite 构建使用相对资源路径，适合部署在仓库子路径下。

推荐做法：

1. 在 GitHub 创建公开仓库并推送代码。
2. 在仓库 Settings 中启用 Pages。
3. 选择 GitHub Actions 或上传 `dist/` 的方式发布。
4. 每次发布前本地运行完整验证：

```bash
npm run build:check
```

GitHub Pages 只适合公开演示应用本身，不要把真实志愿表放进仓库或部署产物。

## 更新部署

每次更新后先运行：

```bash
npm run lint
npm run test
npm run build
npm run check:dist-privacy
```

确认通过后，重新上传 `dist/` 或执行 CloudBase CLI 部署。

## 隐私说明

部署到公网后，导入的 Markdown / Excel 仍然只在浏览器本地解析。当前版本没有文件上传接口、账号系统、跨设备同步、远程数据库或统计 SDK。公网访问地址只是提供应用代码，不代表用户志愿数据会上传到服务器。

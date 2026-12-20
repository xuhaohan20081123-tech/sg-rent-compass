# SG Rent Compass 上线清单

> 项目位置：`D:\Projects\sg-rent-compass`。无需安装依赖、无需构建、无需环境变量；不要把账号或密钥写进项目。

## 最快 3 分钟上线（推荐，免 Git）

1. 在项目目录运行：
   ```powershell
   .\scripts\pack-upload.ps1
   ```
   默认生成 `D:\Projects\sg-rent-compass-upload.zip`，里面只有生产静态文件。
2. 打开 Cloudflare 控制台，进入 **Workers & Pages → Create → Pages → Direct Upload**。
3. 项目名可填 `sg-rent-compass`，直接拖入刚生成的 zip，点击 **Deploy**。
4. 记下实际访问域名（如 `https://xxx.pages.dev`），然后按下面步骤替换 SEO 域名。

## 备选上线：GitHub + Cloudflare Pages / Vercel 零构建

1. 把 `D:\Projects\sg-rent-compass` 推到 GitHub。
2. **Cloudflare Pages**：连接仓库，Framework preset 选 `None`，**Build Command 留空**，**Output Directory 填 `.`（或留空）**，不要填环境变量。
3. **Vercel**：导入同一仓库，Framework Preset 选 `Other`，**Build Command 留空**，**Output Directory 填 `.`**，不要填环境变量。根目录的 `vercel.json` 会自动应用安全与缓存响应头。

## 上线后：1 行命令替换域名

先预览，不改文件：

```powershell
node scripts/set-domain.mjs https://你的实际域名 --dry-run
```

确认无误后执行：

```powershell
node scripts/set-domain.mjs https://你的实际域名
```

只填 HTTPS 根域名，不要带路径、`?`、`#` 或账号密码。脚本会同步 `robots.txt`、`sitemap.xml`、`index.html` 和 `guides/*.html` 的 canonical、OG、JSON-LD 与站点链接，不会改第三方链接。改完请重新运行 `.\scripts\pack-upload.ps1` 并上传 zip，或 commit + push 让 Git 部署再跑一次。

## 5 项上线验收

- [ ] 手机和电脑浏览器都能正常打开首页与指南页。
- [ ] 中文 / English 切换正常，刷新后内容不丢失。
- [ ] “合租推荐”能显示站点结果，地图可选站点且布局正常。
- [ ] 点击导出能下载 3:4（1080 × 1440）PNG，打开后内容完整。
- [ ] PropertyGuru、99.co、Carousell、HDB、URA 等外跳链接都能在新标签页打开。

## 冷启动

直接用 `PROMO_KIT.md` 里的 **2 篇小红书 + 1 篇 Reddit** 草稿发 1 次即可。发布前把草稿中的网址换成实际域名，并保留数据免责声明。

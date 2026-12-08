# 部署音色投稿

市场继续在 GitHub Pages 展示。浏览器把音频和文案直接交给 Cloudflare Worker，Worker 将待审音色包存入私有 R2 桶。投稿人凭回执链接查询状态。通过试听审核后，GitHub Actions 复用项目已有的转码、查重和清单生成流程。

## 首次上线

1. 在 Cloudflare 启用 R2，创建私有桶 `gsv-market-submissions`。保持公共访问关闭。在 Turnstile 创建允许 `taoruiliu19.github.io` 的控件。
2. 从市场仓库根目录，用已登录 Cloudflare 的 Wrangler 部署 Worker。把 Turnstile 服务端密钥存入 Worker 的 `TURNSTILE_SECRET`，把独立的至少 32 字符随机密钥存入 `REVIEW_TOKEN`。用 Wrangler 的交互提示输入密钥。

   ```sh
   npx wrangler secret put TURNSTILE_SECRET
   npx wrangler secret put REVIEW_TOKEN
   npx wrangler deploy
   ```

3. 在 **gsv-market** 仓库配置 Actions 变量 `SUBMISSIONS_API_URL`（Worker 的 HTTPS origin）和 `TURNSTILE_SITE_KEY`（公开 site key）。把与 Worker `REVIEW_TOKEN` 相同的值存入 Actions Secret `SUBMISSIONS_REVIEW_TOKEN`。
4. 在 GitHub Pages 的 **Settings → Pages → Source** 选择 **GitHub Actions**，然后运行 **Deploy voice market**。工作流仅打包市场 HTML、公共资源和公开音色目录。
5. 从线上上传一条有发布权限的测试音色，打开回执，按下面的审核流程验证。回执显示已上架后，确认该条目在市场页和 DSH 插件中都可用。

## 试听和发布

1. 打开市场地址下的 `review.html`，输入审核密钥。查看音频原文和授权选项，试听后决定退回或放行。
2. 放行时复制该投稿的编号，打开 **Publish reviewed voice** 工作流，在 **Run workflow** 的“投稿编号”里粘贴。
3. 工作流会下载待审包、验证、转码、更新市场清单并部署 GitHub Pages。它会读取部署后的公开清单和音频，并核对 SHA-256，再把回执改成“已上架”。部署或公开校验出错时，在同一个投稿编号上重跑工作流，可以复用已经推送的清单条目。
4. 退回时，给投稿人的回执显示“未通过审核”。审核后根据项目的素材保留安排，从私有 R2 清理原始投稿；单独保留回执状态或按需归档。

## 验证

本地后端回归使用内存桶，覆盖收件、重复提交、审核访问、退回、发布和来源校验。

```sh
node --test tests/submissions.test.mjs
```

用于验证浏览器的测试服务只绑定到环回地址，并使用内存桶。线上 Worker 使用私有 R2 和 Turnstile，部署变量和密钥只在对应服务后台配置。

Windows 上可用已安装的 Edge 运行浏览器回归。

~~~powershell
$env:GSV_TEST_BROWSER = 'C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node tests/browser-smoke.mjs
~~~

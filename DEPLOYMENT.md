# 发布和审核音色

市场和投稿都由 GitHub 承载：投稿走 Issue 表单，校验和上架走 Actions。公开仓库的附件上传后即可访问，表单会在提交前提示这一点。

## 首次启用

1. 仓库 **Settings → Pages → Source** 选择 **GitHub Actions**（不要选分支）。切换后站点只由 `Deploy voice market` 工作流发布。
2. 运行一次 **Actions → Deploy voice market → Run workflow**，确认站点可以打开。
3. 从[投稿表单](https://github.com/TaoruiLiu19/gsv-market/issues/new?template=voice-upload.yml)提交一条有权公开分发的音色，走一遍下面的验收流程。

所有工作流都使用仓库自带的 `GITHUB_TOKEN`。发布提交由该 token 推送，不会再次触发其他工作流，所以发布后会在同一次运行里继续部署 Pages。

## 审核和上架

1. 机器人校验通过后标签为 `validated`。打开 Issue 里的音频附件试听，核对原文和分发授权。
2. 合格投稿添加 `approved` 标签。工作流会重新校验正文、转成单声道 24kHz 64kbps MP3、写入 `voices.json` 并提交，然后部署 Pages。
3. 线上清单和音频 SHA-256 校验通过后，机器人回复市场链接、标记 `published` 并关闭 Issue。
4. 失败时按评论提示处理；部署失败可在 Actions 里重跑失败的作业。已经写进仓库的投稿会复用同一音色 ID。

旧 ZIP（`.gsvvoice`）投稿仍可处理：正文里保留 `### 音色包` 和压缩包附件即可；本地试听用 `node scripts/review.mjs <issue编号>`。

## 本地测试

```sh
node --test tests/issue-form.test.mjs   # 表单解析 + 校验/转换（伪造 ffprobe）
node scripts/build-pages.mjs dist       # 生成 Pages 产物，检查 dist/
```

没有 ffmpeg 时可以伪造探测/转码：

```sh
GSV_FAKE_PROBE='{"format":{"duration":"5.0","format_name":"wav"},"streams":[{"codec_type":"audio","channels":1,"sample_rate":"24000"}]}' \
GSV_FAKE_TRANSCODE=1 \
node scripts/submission.mjs validate --zip path/to/voice-xxxxxxxx.gsvvoice --out /tmp/submission
```

线上校验（可指定其他站点）：

```sh
GSV_PAGES_BASE=https://taoruiliu19.github.io/gsv-market/ \
node scripts/verify-pages.mjs voice-5cadda94 5cadda94f93acb192fdfc06780a7e3b4135bc6654799e4482b6731f7fb88ba71
```

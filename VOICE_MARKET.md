# dsh-gsv 音色市场 · 投稿指南

[English](#english) · [浏览市场](https://taoruiliu19.github.io/gsv-market/)

投稿入口（登录 GitHub 后打开）：

**https://github.com/TaoruiLiu19/gsv-market/issues/new?template=voice-upload.yml**

## 三步提交

1. **把音频拖进「参考音频」输入框**：支持 WAV / MP3，1–30 秒（建议 5–15 秒），不超过 15 MB。
   拖入或点输入框下方的附件提示（Attach files）选择文件后，**等输入框里出现文件链接再继续**。
2. **填写「音频原文」**：逐字粘贴音频里实际说的话（不是描述）。音色名称、公开署名可以留空，署名默认用 GitHub 用户名。
3. **勾选授权确认并提交**。机器人会在 1 分钟左右自动校验，并在同一条 Issue 里评论结果。

维护者试听通过后添加 `approved` 标签，工作流会自动转码、上架到网页和插件，然后在这条 Issue 里回复市场链接并关闭。

## 音频要求

| 项目 | 要求 |
|---|---|
| 格式 | WAV 或 MP3（手机语音备忘录的 m4a 请先导出/转换为 WAV 或 MP3） |
| 时长 | 1–30 秒，建议 5–15 秒 |
| 大小 | ≤ 15 MB |
| 内容 | 单人说话、吐字清晰、无背景音乐和明显噪音；原文与音频一致 |
| 授权 | 本人录音，或已获得作者允许公开分发 |

## 提交后会发生什么

| 阶段 | 谁来处理 | 你会看到 |
|---|---|---|
| 自动校验 | GitHub Actions | 机器人评论摘要；通过后标签变为 `validated`，不通过会说明原因 |
| 人工试听 | 市场维护者 | 标签变为 `approved`（或被告知不通过） |
| 自动上架 | GitHub Actions | 评论试听/安装链接，标签变为 `published`，Issue 自动关闭 |

上线后网页卡片可以直接试听、下载和分享；DSH 用户在「声音设置 → 音色市场」里安装。

## 常见问题

- **机器人说「正文缺少附件」/ 标签是 `needs-attachment`**
  文件没有真正上传成功。点 Issue 右上角 **Edit**，把音频重新拖进「参考音频」输入框，看到文件链接后保存。保存后会自动重新校验，不用重开 Issue。
- **提示音频过长**
  剪到 30 秒以内再上传，推荐 5–15 秒。手机可用录音机自带的裁剪，电脑可用剪映 / QuickTime / Audacity。
- **提示格式不支持**
  只支持 WAV / MP3。iPhone 语音备忘录默认是 m4a，请先导出为 WAV 或 MP3。
- **提示名称已存在**
  在「音色名称」里换一个名字；如果你认为和已有音色重名但内容不同，可以在 Issue 里说明。
- **附件拖不进去**
  建议用桌面版 Chrome / Edge / Firefox / Safari 打开表单。部分手机浏览器对表单附件支持不好。
- **想修改或撤下已上架的音色**
  直接在本 Issue 或新开 Issue 里 @TaoruiLiu19。

## English

Submit at **https://github.com/TaoruiLiu19/gsv-market/issues/new?template=voice-upload.yml** (GitHub login required).

1. Drag a **WAV or MP3** (1–30 s, ideally 5–15 s, ≤15 MB) into the **Reference audio** box and wait until a file link appears. Attachments are publicly accessible once uploaded, so only submit audio you may redistribute.
2. Paste the exact words spoken in the clip into **Transcript**. Voice name and public attribution are optional; attribution defaults to your GitHub username.
3. Tick the authorization checkbox and submit. A bot validates the submission within about a minute and comments on the same issue.

A maintainer listens to the clip and adds the `approved` label. The workflow then transcodes the audio, publishes it to the website and the DSH voice market, replies with the market link, and closes the issue.

Common fixes: if the bot reports a missing attachment, edit the issue and drag the file into the reference-audio box again (saving re-runs validation); if the clip is too long, trim it to 30 seconds or less; if the format is rejected, export it as WAV or MP3.

# dsh-gsv 音色市场

[dsh-gsv 音色市场](https://taoruiliu19.github.io/gsv-market/) 提供试听、分享和安装社区音色，网页与 [dsh-gsv 插件](https://github.com/TaoruiLiu19/dsh-gsv) 共用同一份公开音色清单。

## 投稿音色

登录 GitHub，打开[投稿表单](https://github.com/TaoruiLiu19/gsv-market/issues/new?template=voice-upload.yml)：

1. 把 **WAV 或 MP3**（1–30 秒，建议 5–15 秒，≤15 MB）拖进「参考音频」，等出现文件链接；
2. 填写音频原文，勾选授权确认，提交；
3. 机器人自动校验，维护者试听后自动上架，进度都在这条 Issue 里。

详细步骤、音频要求和常见问题见[投稿指南](VOICE_MARKET.md)。投稿的附件上传后即可公开访问，请只提交你有权公开分发的录音。

## 仓库内容

```
index.html                 市场首页：试听 / 下载 / 分享 / 复制安装指令
upload.html                站内投稿引导页
voices.json                音色清单（与插件共用）
voices/                    已上架音频（单声道 24kHz 64kbps MP3）
scripts/                   校验、发布、部署与审核脚本
tests/                     表单解析与校验测试
.github/workflows/         投稿校验 / Pages 部署 / 缓存键刷新
```

维护者请阅读 [部署和审核](DEPLOYMENT.md)。

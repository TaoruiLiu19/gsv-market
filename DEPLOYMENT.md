# 发布和审核音色

市场和投稿都由 GitHub 承载。公开仓库的附件在上传后即可访问；表单会在提交前提示这一点。审核通过的音色才会进入公开市场清单。

## 首次启用

1. 将本改动合入市场仓库的默认分支，使 GitHub 能识别投稿表单。
2. 在仓库 **Settings → Pages → Source** 选择 **GitHub Actions**。如果已经选择 Actions，直接运行 **Deploy voice market** 即可。
3. 从[投稿表单](https://github.com/TaoruiLiu19/gsv-market/issues/new?template=voice-upload.yml)提交一条有权公开分发的音色，检查下面的验收流程。所有工作流均使用仓库自带的 `GITHUB_TOKEN`。

## 审核和上架

1. `validated` 表示自动校验通过。直接打开 Issue 的附件试听，并核对音频原文和分发授权。旧 ZIP 投稿仍可用 `node scripts/review.mjs <issue编号>` 试听。
2. 给合格投稿添加 `approved` 标签。流程会重新校验获批的正文，统一音频格式，写入清单并部署 Pages。
3. 公开页面能读取新音色、且音频哈希一致后，机器人回复市场链接、标记 `published` 并关闭该 Issue。投稿人可始终用同一个 Issue 查看状态。
4. 如果部署或校验失败，可在 Actions 重跑失败的作业。已经写入仓库的投稿可复用相同音色 ID 继续发布。

## 本地测试

```sh
node --test tests/issue-form.test.mjs
```

<h1 align="center">知乎与小红书分享卡片</h1>

<p align="center">把知乎回答、专栏文章和小红书笔记做成长图。选中几句话，就能只分享那一段。</p>

<p align="center">
  <a href="https://greasyfork.org/zh-CN/scripts/611446"><strong>在 Greasy Fork 安装</strong></a>
  &nbsp; · &nbsp;
  <a href="https://raw.githubusercontent.com/WN373/zhihu-share-card/main/zhihu-share-card.user.js">从 GitHub 直接安装</a>
  &nbsp; · &nbsp;
  <a href="./docs/usage.md">使用指南</a>
  &nbsp; · &nbsp;
  <a href="https://github.com/WN373/zhihu-share-card/issues">反馈问题</a>
</p>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./docs/studio-dark.png">
  <img alt="分享面板示例。左侧是带原文二维码的知乎摘录，右侧可选主题、图片倍率、显示内容和复制方式。" src="./docs/studio-light.png" width="100%">
</picture>

## 第一次使用

1. 在浏览器安装 [Tampermonkey](https://www.tampermonkey.net/) 或 [Violentmonkey](https://violentmonkey.github.io/)，再从上方任选一个入口安装脚本。已安装的用户直接更新即可。
2. 刷新网页。**知乎**先展开回答，再点底部的「生成分享图」。**小红书**打开笔记，点「分享」里的「生成分享图」或操作栏的图片图标。
3. 打开面板就能按 <kbd>Ctrl</kbd> + <kbd>C</kbd>（Mac 用 <kbd>⌘</kbd> + <kbd>C</kbd>）。看到「已复制」后，切到聊天窗口粘贴，无需先点「图片预览」。

> 聊天软件里粘贴不出图片？试试右下角的「复制 PNG」。要保留 JPEG 原文件，请点「下载」后以文件发送。

## 想分享什么？

| 想要的内容 | 操作 |
| --- | --- |
| 整篇图文 | 选「完整内容」。正文配图、作者、互动数据和原文二维码都能单独开关。 |
| 一段摘录 | **打开面板前**选中正文里的文字，再点「生成分享图」。 |
| 小红书的一张配图和正文 | 先翻到想分享的图片，再打开面板，勾选「只用当前图」。 |
| 问题或标题和全文 | 点「复制问题 + 全文」或「复制标题 + 全文」，只复制纯文本。 |
| 自选文字和出处 | 展开「自定义复制」，勾选作者、时间、原文链接等，再点「按勾选复制」。 |

首次导出时，知乎默认 **PNG 1.5×**，小红书默认 **PNG 2×**。也可以选择 JPEG、WebP 或 AVIF。两个平台分别记住上次选择的格式、倍率、主题和勾选项。

[把入口放进知乎分享菜单、选择导出格式、排查配图和复制问题 →](./docs/usage.md)

## 隐私与权限

图片在浏览器本地生成。脚本会向原站及其图片域名请求头像和配图。小红书的原文二维码和复制链接可能包含分享参数，接收方打开笔记时仍可能需要登录。

## 项目与反馈

- **本地体验**　下载仓库后，用浏览器打开 [demo.html](./demo.html)。演示页需要联网加载依赖，导出格式取决于浏览器自带的编码能力。
- **反馈问题**　请在 [Issues](https://github.com/WN373/zhihu-share-card/issues) 中注明网站、浏览器、脚本版本和复现步骤。请先移除链接中的私人参数。
- **更新与许可**　Greasy Fork 定期同步 GitHub 主分支。项目采用 [MIT 许可证](./LICENSE)，代码、演示页和文档由 AI 辅助编写。

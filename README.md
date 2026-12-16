# U校园 Tampermonkey 学习辅助脚本

## 安装

脚本安装地址： https://raw.githubusercontent.com/t23018/unipus-tampermonkey/main/unipus-study-helper.user.js

## SiliconFlow

接口地址和模型已预设为 `https://api.siliconflow.cn/v1/chat/completions` 与 `Qwen/Qwen2.5-7B-Instruct`。在 SiliconFlow 创建 API Key 后，打开 U校园页面右下角面板填写。不要公开分享 API Key。

## 自动提交与下一题

在面板中分别启用“自动填充”“允许提交”和“提交后自动下一题”。自动下一题只会在脚本成功点击提交后查找并点击可用的“下一题/继续”按钮。请先确认课程规则允许自动化操作。

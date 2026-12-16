# U校园 Tampermonkey 题库辅助脚本

## 安装

脚本地址：https://raw.githubusercontent.com/t23018/unipus-tampermonkey/main/unipus-study-helper.user.js

## GitHub 开源题库搜索

教材目录与答案知识库来自 [Han-maker-wp/unipus-agent](https://github.com/Han-maker-wp/unipus-agent)，上游仓库声明采用 MIT 许可证。脚本读取其 knowledge/INDEX.md 和所选教材的 Markdown 文件，在浏览器本地按题干关键词检索；当前题目不会发送到 AI 服务或作为搜索参数上传。保留上游来源标注。

使用时先从教材下拉列表选择教材，再点“读取当前题”或输入单元/题干关键词，点击“搜索 GitHub 题库”。命中结果仅作为参考片段显示，不会自动填答案。

本地题库仍可保存用户自行核实的题目与答案，并对相同题干进行本地匹配。自动填充、提交和下一题均为独立开关。

## 注意

上游答案库来源与教材/题目版权应遵守原作者及权利方要求；仅供个人学习核对。上游内容可能不覆盖当前教材版本或课程。

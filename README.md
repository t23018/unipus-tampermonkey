# U校园 Tampermonkey 题库辅助脚本

## 安装

脚本地址：https://raw.githubusercontent.com/t23018/unipus-tampermonkey/main/unipus-study-helper.user.js

## 外部开源题库

检索来源：

- [Han-maker-wp/unipus-agent](https://github.com/Han-maker-wp/unipus-agent)：教材目录索引，约 200 本教材知识库。
- [Tat-akat/Unipus-Leaner](https://github.com/Tat-akat/Unipus-Leaner)：《新视野大学英语（第四版）视听说教程1》答案资料，覆盖 Unit 1、3、5。

两个上游仓库均声明采用 MIT 许可证，脚本保留来源标注，不把题库文件复制进本仓库。用户选择教材后，脚本从对应 GitHub Raw 文件读取 Markdown，并在浏览器本地按题干关键词检索；当前题目不会作为查询参数发送到 GitHub 或 AI 服务。

使用时从教材下拉列表选择教材，点“读取当前题”或输入单元/题干关键词，再点“搜索 GitHub 题库”。结果以参考片段显示，不会自动填答案。

本地题库仍可保存用户自行核实的答案并按相同题干匹配。自动填充、提交和下一题均为独立开关。

题库覆盖可能与课程版本不一致；请按教材、单元和题号核对答案，并遵守上游仓库许可及学校/平台规定。

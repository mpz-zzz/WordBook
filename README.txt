WordBook 1.7.1  |  Windows x64 背单词与英语阅读

完整解压后双击 WordBook.exe。保留同目录的 data 和 _internal 文件夹。
从「背单词」页右上角「全部词库」选择四级、六级、考研、雅思、托福或 GRE。按空格切换到下一词，Shift + 空格返回上一词。

常用操作
Ctrl + K 打开离线构词表。输入 dis-、-tion、disagree 或「否定」即可查询。
在笔记或关联说明里选中文字，再按 Ctrl + K 可以直接查词缀。按 Esc 返回编辑。
Ctrl + F 离线查词。按 Ctrl + Enter 跳转到背词卡片，按 Esc 关闭查词。
Alt 临时显示或隐藏中文，V 发音，E 查看例句与短语。
F 收藏，M 标熟，P 暂不背。Ctrl + Z 撤销，Ctrl + Y 重做。
N 写笔记，L 添加关联，Ctrl + Enter 保存。关联栏显示简短释义和自己的说明。
在「关联学习」中可以浏览自动分组，或在「我的关联」里并排对照多个词。
在右上角的设置中可以改快捷键、打开桌面悬浮窗和开机自启。开启悬浮窗后，右键彩色 W 可完全退出。

英语阅读和释义校订
Windows 版内置 829 篇离线阅读材料，包括《经济学人》605 篇、考研真题 201 篇、四六级真题 19 篇和原创练习 4 篇。
点击「英语阅读」选择分类，点击单词查看释义。通过「＋ 导入文章」粘贴正文或选择文件。
支持 TXT、Markdown、DOCX 和文字版 PDF。详见同目录的「英语阅读.md」。
选中原文点「询问 ChatGPT」会复制提问内容，粘贴后自行发送。
在「设置 → 中文释义管理 → 导出模板」选词，每份 JSON 最多 50 词，附带 AI 校订提示词。
请保留原文件名和所有单词。返回中文释义管理，选择校订后的 JSON，检查预览后确认导入。

数据和升级
升级前先关闭旧版自启，退出后备份整个 data 文件夹。新版请解压到新文件夹。
使用完整旧词库时，可将备份的 vocab.db、associations.db、reading.db 和 personal-meanings.json 复制到新版 data。
没有的文件可以跳过。沿用旧库会保留旧词书的词数和分组。旧版只有 9 个示例词时，请直接使用新版。保留新版 stardict.db 和 ecdict-search.db。
六本词书共 16,267 个不同单词，内置 340 多万个英汉词条。中文释义由 AI 辅助校订，供学习参考。
内置词库无需手动导入。可选建库工具位于 _internal\BuildVocabulary.exe，操作前请备份学习库。
分享程序请使用原始压缩包，避免分享个人学习记录。窗口空白时请检查 Microsoft Edge WebView2 运行时。

许可与来源
内置外刊和真题的权利归原权利人，不适用项目代码的 MIT 许可。
程序及依赖许可见 _internal\licenses。项目 MIT 许可不涵盖外部考试词书及其内容。
词书来源 https://github.com/kajweb/dict
离线词典 https://github.com/skywind3000/ECDICT
源码、使用说明与反馈 https://github.com/mpz-zzz/WordBook

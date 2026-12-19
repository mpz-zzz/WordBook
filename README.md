# WordBook · 四六级与考研背单词

WordBook 是一款 Windows 桌面背单词工具。可以按四级、六级或考研词库逐词学习，也可以把拼写相近的词放在一起比较。词库、收藏和学习进度都保存在本机。

**[下载 Windows x64 版 · v1.1.0](https://github.com/mpz-zzz/WordBook/releases/download/v1.1.0/WordBook-v1.1.0-win-x64.zip)**　·　[所有发行版](https://github.com/mpz-zzz/WordBook/releases)

完整解压到可写文件夹，双击 `WordBook.exe` 即可体验 9 个示例词，无需安装 Python。请保留 `_internal` 和 `data` 文件夹。

**修复 v1.0.0 启动报错**　如果看到 `Failed to resolve Python.Runtime.Loader.Initialize`，请下载上方的新版 并解压到新目录。新版将 .NET 界面组件封装在主程序中，无需更改 Windows 安全设置。

**导入词库**　压缩包内有 `BuildVocabulary.exe` 和 `使用说明.txt`。完整词书需自行准备。如需沿用旧进度，先退出程序并备份旧版的 `data/vocab.db`，再将旧库复制到新目录，替换其中的示例库。

**[从源码试用](#从源码试用)** · [卡片快捷键](#卡片快捷键) · [用 Python 导入词库](#在本地导入词库)

## 单词卡片

按方向键或 W、A、S、D 切换单词。误标熟或误收藏时，按 Ctrl + Z 撤销，按 Ctrl + Y 重做。

先关掉「显示中文」，试着回忆词义，再按空格查看答案。卡片会根据词库内容展示音标、双语例句、常用短语和关联词。点击底部的关联词标签，可以接着学同一组词。

[![单词卡片，以 boundary 为例展示释义、例句、短语和关联词](docs/images/word-card.png)](docs/images/word-card.png)

## 关联学习

在「形近易混」中选择一组词，比如 `case`、`care`、`cave`，就能并排比较拼写和用法。还可以切换到「同根词族」或「同近义词」，按首字母筛选，或隐藏组内已熟词。

[![关联学习界面，左侧选择形近易混词组，右侧对照单词、释义和例句](docs/images/related-words.png)](docs/images/related-words.png)

截图展示的是导入完整词库后的使用效果。源码附带 9 个自编示例词，试用时无需下载外部词库。

## 从源码试用

建议使用 Python 3.13 和带有 WebView2 运行时的 Windows 系统。项目要求 Python 3.11 或更高版本。在项目根目录打开 PowerShell，依次运行以下命令。

~~~powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe scripts\build_vocab_db.py --demo
.\.venv\Scripts\python.exe run_wordbook.py
~~~

只有首次试用时需要创建示例库。以后直接运行最后一行即可。示例词分布在三个词库标签中，方便体验切换和关联学习，分组仅用于演示。

## 卡片快捷键

| 操作 | 快捷键 |
| --- | --- |
| 上一个单词 | ←、↑、A 或 W |
| 下一个单词 | →、↓、D 或 S |
| 隐藏中文时临时显示、收起释义 | 空格 |
| 标熟并移出学习列表 | M |
| 撤销上一次标熟、取消标熟、收藏或取消收藏 | Ctrl + Z |
| 重新执行刚才撤销的操作 | Ctrl + Y |
| 收藏或取消收藏 | F |
| 朗读单词，效果取决于系统可用语音 | V |

标熟后可在 4 秒内点击提示中的「撤销」。提示消失后仍可按 Ctrl + Z，连续按可依次撤销当前视图中最近的 50 次操作。按 Ctrl + Y 可以依次重做，翻页不影响重做。撤销后若再更改单词的标熟或收藏状态，之前的重做记录会清空。

切换页面、词库、首字母、关联筛选或排序，以及关闭软件时会清空撤销和重做记录。搜索框内的 Ctrl + Z 和 Ctrl + Y 只作用于文字编辑。

在“已标熟”中取消标熟，单词就会重新进入学习列表。

## 在本地导入词库

导入脚本适配 [kajweb/dict](https://github.com/kajweb/dict) 的逐行 JSON 格式。原始词书及由其生成的数据库均未随本项目分发。请只使用有权使用的词库，发布应用时请单独核实数据的再分发许可。

在项目根目录下创建 `raw_books` 文件夹，放入以下三个 ZIP 文件，无需解压。

| 类别 | 文件名 |
| --- | --- |
| 四级 | 1521164635506_CET4_2.zip |
| 六级 | 1524052554766_CET6_2.zip |
| 考研 | 1521164654696_KaoYan_2.zip |

如果还没有生成过数据库，在项目根目录运行以下命令。

~~~powershell
.\.venv\Scripts\python.exe scripts\build_vocab_db.py
~~~

程序默认读取 `data/vocab.db`。这个文件同时保存词条、收藏、标熟记录和偏好设置。建库脚本遇到已有文件时会停止，保护原有数据。

从示例库切换到个人词库时，先退出 WordBook，再运行以下命令生成独立的新库。

~~~powershell
.\.venv\Scripts\python.exe scripts\build_vocab_db.py --output data\vocab-new.db
~~~

确认生成成功后，先将原来的 `vocab.db` 移到单独的备份目录，再把 `vocab-new.db` 改名为 `vocab.db`。新库从零开始记录进度。需要恢复旧进度时，请退出程序并换回备份。

## 测试与打包

测试使用临时数据库和模拟注册表，可独立于外部词库运行。

~~~powershell
.\.venv\Scripts\python.exe -m pytest -q
~~~

使用 PyInstaller 生成 Windows 便携版。请在全新的打包目录中执行以下命令。主程序内置界面和 Python.NET 组件，建库工具使用 `_internal` 目录中的运行库。

~~~powershell
.\.venv\Scripts\python.exe -m PyInstaller WordBook.spec
.\dist\WordBook\BuildVocabulary.exe --demo
Copy-Item -LiteralPath .\LICENSE -Destination .\dist\WordBook\LICENSE
~~~

使用便携版时，请保留整个 `dist\WordBook` 目录，包括 `WordBook.exe`、`BuildVocabulary.exe`、`_internal`、`data\vocab.db` 和 `LICENSE`。下一次构建可能会替换打包目录，请把日常使用的程序放到其他可写目录中。

发布前请从浏览器下载 ZIP，用 Windows 资源管理器解压到新目录。确认能看到单词卡片、切换到「关联学习」，并检查建库工具不会覆盖已有数据库。

## 数据与隐私

- 源码模式在项目根目录读写 `data/vocab.db`，便携版在 EXE 所在目录读写同名文件。
- 分享前请使用全新生成的示例库。请勿提交个人数据库、备份、原始词书或用过的便携版目录。
- 开启自启动后，程序会把启动命令写入当前 Windows 用户的启动项。移动或移除程序前可以先在设置中关闭该选项。

## 开源许可

WordBook 的原创代码采用 [MIT 许可证](LICENSE)。分发软件副本或其中的实质性部分时，请保留版权声明和许可声明。

第三方依赖和外部词库各自适用原有许可。上述 MIT 许可证不涵盖从 [kajweb/dict](https://github.com/kajweb/dict) 导入的词条、释义、例句等内容。

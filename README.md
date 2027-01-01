# WordBook

**[下载 WordBook](https://github.com/mpz-zzz/WordBook/releases/download/v1.9.0/WordBook-v1.9.0-win-x64.zip)**　Windows 64 位（x64） · v1.9.0 · ZIP · 约 246 MB

Windows 版内置 **1,391 条可背短语、26,758 条短语词典条目、16,267 个单词和 825 篇阅读材料**。下载完整 ZIP，解压后即可离线使用。阅读时选中英文按 **Ctrl + J** 查短语，按 **Ctrl + Shift + P** 进入背短语。

## 开始使用

1. 右键点击下载的压缩包，选择「全部提取」。
2. 打开解压后的 `WordBook` 文件夹，双击 **`WordBook.exe`**。六本词书已内置，打开就能背。
3. 在「背单词」页点击右上角的「全部词库」，选择一本词书，点击空白处收起菜单。按**空格键**切换到下一个单词。

下图蓝色选中的就是启动程序。请保留旁边的 `_internal` 和 `data` 文件夹。

[![在文件夹中双击蓝色选中的 WordBook.exe](docs/images/wordbook-launch.png)](docs/images/wordbook-launch.png)

## 软件介绍

WordBook 是一款 Windows 离线背单词软件，内置四级、六级、考研、雅思、托福和 GRE 六本词书。学习进度会自动保存在电脑上，下次打开可以接着背。

遇到容易混淆的词，可以把它们并排放在一起，比较释义，再把自己的记法写在两个词之间。

### 背短语和查短语

点「背短语」，在右上角选择要复习的短语库。勾选四级和六级后，重复的短语只出现一次，合计 692 条。再加考研，共 919 条。同一条短语在不同库中共享收藏、标熟和暂不背状态。

- **考研**有 662 条，支持多选 S、A、B、C、D 级。按 Ctrl + 1 和 Ctrl + 2 可同时复习 S、A 级的 126 条。
- **通用英语**有 729 条。还可以按四级、六级、雅思、托福、GRE 词表或日常口语、学术英语、短语动词、习语选库。各库有重叠，词表收录不代表真题频次。
- **阅读时查短语**。选中短语后按 Ctrl + J，或直接打开「短语库」输入英文、中文或例句。选择考研后，等级中的「全部」只含考研短语。其他学习库可按核心、常用、拓展过滤。查短语不会改变背诵范围。标为「词典」的条目仅供查询。

[![短语查询中按义项查看 put up 的结构、双语例句和分离式高亮](docs/images/phrase-lookup.png)](docs/images/phrase-lookup.png)

| 操作 | 默认按键 |
| --- | --- |
| 查看所在短语界面的快捷键 | F1 |
| 打开或关闭短语库 / 进入背短语 | Ctrl + J / Ctrl + Shift + P |
| 选择短语库 / 切换排序 | Ctrl + B / Ctrl + O |
| 多选等级 / 恢复全部等级 | Ctrl + 1 至 5 / Ctrl + 0 |
| 背短语时切换待背、收藏、已熟、暂不背 | 1、2、3、4 |
| 查看完整解析 / 换例句 / 重新洗牌 | D / E / R |
| 自动发音 / 始终显示中文 | A / C |
| 查询时收藏 / 展开全部解析 / 定位相关表达 | Ctrl + D / Ctrl + E / Ctrl + I |

在「设置 → 自定义快捷键」中可改键。背短语时按 Ctrl + B 打开选库菜单，用 ↑ ↓ 移动，空格勾选，Esc 完成。

### 阅读英文文章

点「英语阅读」，选一个分类，再用「文章目录」按标题、年份或已读状态找文章。首次打开自动载入正文，无需另外下载资源包。

| 分类 | 篇数 |
| --- | ---: |
| 经济学人 | 605 |
| 考研真题 | 201 |
| 四六级真题 | 19 |
| **合计** | **825** |

点正文中的单词，右侧会显示释义、词形和它所在的句子。打开「本篇词表」查看与词书匹配的单词。

[![阅读页显示三个内置分类，点击正文单词可在右侧查看词义](docs/images/reading.png)](docs/images/reading.png)

- **导入自己的文章。** 点「＋ 导入文章」，粘贴正文或选择 TXT、Markdown、DOCX、文字版 PDF。核对分段，选择分类，点「保存并阅读」。扫描件请先做文字识别。[查看导入格式和分类说明](英语阅读.md)
- **复习文章里的词。** 正文字号、标注词库和标注范围会自动保存，换文章或重启后沿用。每篇文章分别保留阅读位置。用方向键选词，按 `V` 发音，用 `Shift + F` 收藏变形。点「完成阅读」后，可在目录筛选未读文章。
- **请 AI 解释长难句。** 选中原文，点「询问 ChatGPT」。软件会复制选文和问题，尝试打开桌面应用或 ChatGPT 网页。按 `Ctrl + V` 粘贴，检查后自行发送。联网和账号由所用服务提供。
- 篇数按阅读材料统计，包含标注为节选或简讯的内容。真题按篇目整理，部分标题为便于检索而拟写。

### 用卡片背词

按**空格键**查看下一个词，按 `Shift + 空格` 返回上一个词。关掉「显示中文」后，可以先回忆词义，再轻按 `Alt` 查看答案。切换到下一张卡片时，中文会重新隐藏。

例如，**trail** 作名词时可以表示「小径」或「踪迹」，作动词时可以表示「追踪」或「落后于」。点「发音」听读音，展开「例句与短语」查看用法。开启「自动发音」后，每次换词都会朗读。

[![雅思词书的 trail 卡片，按词性列出释义，下方显示同根词和形近词](docs/images/trail-card.png)](docs/images/trail-card.png)

图中选的是「雅思」，并开启了乱序。首次打开时默认显示「全部词库」，进度从第一个词开始。

### 管理学习进度

| 卡片上的操作 | 对学习进度的影响 | 在哪里查看或恢复 |
| --- | --- | --- |
| 收藏 | 加入收藏，仍会出现在待背列表里 | 我的词库 → 已收藏 |
| 标熟并移出 | 从所有词书的待背列表中移出 | 我的词库 → 已标熟 → 取消标熟 |
| 暂不背 | 暂时跳过，保留收藏和标熟记录 | 我的词库 → 暂不背 → 移回 |

误点后可以立即点击「撤销」，或在当前页面按 `Ctrl + Z`。

### 选择词书和学习顺序

六本词书合计 **16,267 个不同的单词**。同时选四级和六级，重复的词只出现一次，共用学习记录和笔记。

在「筛选与排序」里，可以按首字母筛选、切换顺序或乱序，也可以选「速览」，一页查看多个词。乱序会自动保存，点击「重新洗牌」才会重新排列。

[![在「背单词」页点击右上角的「全部词库」选择词书](docs/images/choose-book.png)](docs/images/choose-book.png)

### 按考研等级复习

考研词书共 **5,852 个词**。在右上角勾选「考研」，打开「筛选与排序」，点击 S、A、B、C、D 中的一个或多个等级。例如先点 S 再点 A，就能一起复习这两级。再点一次可取消，全部取消即不限等级。

- 卡片左上角显示当前单词的等级。展开「考研真题」可看出现次数和年份数，有例句的词还可查看上下文。等级仅供安排复习顺序参考。
- 取消「考研」再勾选，回到不限等级。取消某个等级再选，从第一张待背卡片开始。勾选「启动时恢复上次页面和进度」后，直接退出再打开可接着背。
- 单选托福等其他词书或选择「全部词库」时，隐藏考研专属标签和真题信息。「关联学习」仍可查看分组和个人关联。

[![同时勾选 S 和 A 两个考研等级](docs/images/exam-grades.png)](docs/images/exam-grades.png)

### 自动分组

打开「关联学习 → 自动分组」，在左侧选一组词，右侧就能并排查看释义和例句。可以按「同根词族」「形近易混」或「同近义词」浏览。

例如，选中 **general** 这一组，就能一起比较 **generalist**（通才）、**generalization**（概括）和 **generalize**（概括、归纳）。只想看正在背的词书时，勾选「仅显示所选词库内的单词」。

[![自动分组中的 general 同根词族，左侧选择词组，右侧并排显示单词卡片](docs/images/general-family.png)](docs/images/general-family.png)

### 我的关联

**borrow** 和 **lend** 都能翻译成「借」。可以用「谁向谁借书」把这两个词区分开。

1. 在「背单词」页面的「中英文查词」框输入 `borrow`，点击「跳转到背词卡片」。
2. 点击「＋ 关联」，搜索并选中 `lend`。
3. 在「关联说明」里写下「我向你借书，用 borrow。你把书借给我，用 lend。」点击「保存关联」。
4. 打开「关联学习 → 我的关联」，即可对照两个词。点击连线上的文字可以修改说明。

[![borrow 和 lend 的卡片并排显示，连线上写有借入和借出的区别](docs/images/borrow-lend.png)](docs/images/borrow-lend.png)

回到 **borrow** 的背词卡片，就能看到 **lend** 和它的简短释义「借出，借给」。一个词可以关联多个词，每条连线都可以单独写说明。

### 查词根、前缀和后缀

按 `Ctrl + K` 打开「构词表」。例如搜索 **demo**，可以看到 **demo-** 表示「人民、民众、人口」，再看 **democracy** 和 **demography** 两个例词。也可以搜索 `-tion` 或「否定」。

写笔记或关联说明时，选中文字再按 `Ctrl + K`，构词表会自动填入选中的内容。按 `Esc` 返回原处继续写。

[![在构词表里搜索 demo，查看词根、释义和例词](docs/images/roots.png)](docs/images/roots.png)

### 离线查词

按 `Ctrl + F` 打开查词框。只记得中文，可以输入「机器学习」找 **machine learning**。记不清拼写，可以试着输入 `recieve`，看看拼写建议里的 `receive`。

内置英汉词典有 **340 多万个词条**，查词范围比六本考试词书大。只查词不会增加待背数量，按 `Esc` 就能回到原来的卡片。如果主动点击「牛津词典 ↗」，软件会打开浏览器，把查询词发送到牛津词典网站。

### 添加笔记和修正释义

点「＋ 笔记」，写下最多 120 字的记忆提示，再点「保存笔记」。同一个词在不同词书里共用这份笔记。隐藏中文时，笔记和关联提示也会一起隐藏。

卡片上灰色的字是补充释义。六本词书的中文释义经过 AI 辅助校订，仍可能有错。点释义旁的「修正」，改好后点「保存修正」。想恢复时，再点「修正」里的「清除个人修正」。

打开「我的笔记」可以集中查看和搜索写过笔记的词。背词卡片上的笔记与关联说明共用一个紫色区域。按 `N` 编辑笔记，按 `L` 添加关联。

### 批量校订中文释义

1. 打开「设置 → 中文释义管理 → 导出模板」。可以按词书筛选、搜索中英文，或直接粘贴一串单词。勾选「预填当前释义」即可带上现有释义。
2. 点「选择文件夹并导出」。每份 JSON 最多 50 词。把需要校订的文件和同目录的 `AI校订提示词.txt` 交给 AI，要求保留文件名、全部单词和原拼写。导出只在本地生成文件，不会自动上传。
3. 点「导入其他校订文件…」，选择返回的 JSON。检查预览再点「确认导入」。个人修正优先显示，可撤销最近一次导入。AI 生成的词义仍需核对。

[![选择单词并预填当前释义，导出供 AI 校订的 JSON](docs/images/template.png)](docs/images/template.png)

### 桌面悬浮窗

点右上角的齿轮，打开「桌面悬浮窗」，桌面上就会多出一个彩色的 **W**。拖动它可以换位置，点一下就能打开或收起背词窗口。

开启悬浮窗后，点窗口右上角的 × 会把窗口收起来。要完全退出，请右键点悬浮窗，选「退出 WordBook」。同时开启「开机自启」后，下次登录 Windows 时只显示悬浮窗。

<details>
<summary>打开程序与创建桌面快捷方式</summary>

- 下载后找不到文件时，在浏览器按 `Ctrl + J` 打开下载记录，点击文件旁边的文件夹图标。
- 如果看不到 `.exe`，双击名称为 `WordBook`、类型为「应用程序」的文件。
- 保留程序旁边的 `data` 和 `_internal` 文件夹。要从桌面启动，右键点击 `WordBook.exe`，选择「发送到 → 桌面快捷方式」。如果没看到「发送到」，先点「显示更多选项」。
- 如果提示缺少词库，请检查 `data` 文件夹内是否有 `vocab.db`。文件缺失时，请保留旧数据，将下载包完整解压到新文件夹。
- 如果完整解压后打开仍是空白窗口，可以从[微软 WebView2 下载页](https://developer.microsoft.com/microsoft-edge/webview2/)安装显示界面所需的运行组件，然后重新打开 WordBook。

</details>

<details>
<summary>常用快捷键和改键方法</summary>

在卡片上可以直接按下面的键。如果界面显示 `Option`，在 Windows 键盘上按 `Alt` 即可。

| 想做什么 | 默认按键 |
| --- | --- |
| 下一个词 / 上一个词 | 空格 / Shift + 空格 |
| 临时显示或隐藏当前词的中文 | 轻按 Alt |
| 听发音 / 展开例句与短语 | V / E |
| 收藏 / 标熟 / 暂不背 | F / M / P |
| 写笔记 / 添加关联 | N / L |
| 打开或关闭构词表 | Ctrl + K |
| 保存笔记或关联 / 取消编辑 | Ctrl + Enter / Esc |
| 查词 / 跳到结果对应的背词卡片 | Ctrl + F / Ctrl + Enter |
| 撤销 / 重做 | Ctrl + Z / Ctrl + Y |

点「设置」里的「自定义快捷键」，选中要修改的按键，按下新的组合，最后点「保存」。需要时也可以恢复默认值。

**「我的关联」默认快捷键**

| 操作 | 快捷键 |
| --- | --- |
| 上一组 / 下一组 | ↑ / ↓，也可用 Shift + 空格 / 空格 |
| 在组内选词 | ← / → |
| 选中直接相连的词 | Ctrl + L |
| 继续关联 / 编辑关联 | L / Shift + L |
| 发音 / 写笔记 | V / N |
| 搜索单词、释义或说明 | Ctrl + F |
| 保留筛选并返回卡片 / 清空搜索 | 在搜索框按 Enter / Esc |
| 保存说明 / 取消编辑 | 在编辑框按 Ctrl + Enter / Esc |
| 解除关联 | 在编辑框按两次 Ctrl + D |

有多个关联词时，按 ↑ ↓ 选择后按 Enter 确认，也可按数字 1–9 直接选择。左下角显示当前快捷键，发音、笔记、搜索和关联操作沿用「设置 → 自定义快捷键」中的按键。

</details>

<details>
<summary>换电脑、备份或从旧版升级</summary>

学习进度、笔记、收藏和个人关联都保存在本机。**备份前先彻底退出，再把整个 `data` 文件夹复制到另一处**。请勿把用过的软件文件夹或备份公开分享。

- **原样换电脑。** 如果开了「开机自启」，先在旧电脑关闭。退出后把整个 WordBook 文件夹复制到新电脑，打开其中的 `WordBook.exe`。确认记录还在后，按需重新开启自启。
- **升级到新版。** 关闭旧版自启并退出，备份后把新版解压到新文件夹。旧版只有 9 个示例词的，直接用新版即可。
- **要沿用原来的完整词库和进度。** 在新版首次打开前，将旧版备份里的 `vocab.db`、`associations.db`、`reading.db` 和 `personal-meanings.json` 复制到新版的 `data` 文件夹。没有的文件可以跳过。两份学习库不会自动合并，替换后会沿用旧词书的词数和分组。
- **从 v1.7.x 或 v1.8.0 升级。** 保留旧版的 `reading.db` 和 `vocab.db` 后，首次进入英语阅读会自动补齐 825 篇材料。原有的练习、已读状态、个人导入和分类会保留。
- 保留新版的 `stardict.db` 和 `ecdict-search.db`。内置释义随程序提供，旧的 `meanings.json` 和 `meanings.previous.json` 无需复制。自行导入的额外批次可在「设置 → 中文释义管理」里重新导入。

[查看各版本的下载文件和更新说明](https://github.com/mpz-zzz/WordBook/releases)

</details>

<details>
<summary>开发者说明 · 从源码试用、导入词库、测试与打包</summary>

#### 从源码试用

以下命令仅供开发者用 9 个自编示例词测试。直接背词请下载页面顶部的 Windows 版，GitHub 的 Source code 压缩包含 4 篇原创练习，不含预建词库和 825 篇第三方阅读材料。

建议使用 Python 3.13 和带有 WebView2 运行时的 Windows 系统。项目要求 Python 3.11 或更高版本。在项目根目录打开 PowerShell，依次运行以下命令。

~~~powershell
py -3.13 -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
.\.venv\Scripts\python.exe scripts\build_vocab_db.py --demo
.\.venv\Scripts\python.exe run_wordbook.py
~~~

只有首次试用时需要创建示例库。以后直接运行最后一行即可。示例词分布在三个词库标签中，方便体验切换和关联学习，分组仅用于演示。

#### 校订中文释义

程序内置[全部 327 批校订结果](glossary)。如需导入其他批次，打开「设置 → 中文释义管理」，先预览，再确认导入。个人修正优先于其他导入，其他导入优先于内置释义。可以撤销最近一次有变化的导入。

开发者可用 `python scripts/export_glossary.py raw_books output --dictionary data/stardict.db` 从六本原始词书导出参考资料。每批结果文件名与单词键须和任务完全一致。结果仅包含中文核心提示、常用义和更多义。例如单词值可写为 `{"core":"","main":[["n","三明治"]],"extra":[["v","把…夹在两者之间"]]}`。额外导入时可填 null 跳过不确定的词，发行版内置批次须覆盖全部词头。应用会校验格式和词表，语义需要另行复核。

#### 在本地导入词库

导入脚本适配 [kajweb/dict](https://github.com/kajweb/dict) 的逐行 JSON 格式。Windows 版已包含六本词书生成的数据库，无需重复导入。以下操作仅供自定义词库或从源码构建使用。原始 ZIP 不随包提供。请只使用有权使用的词库，发布应用时请单独核实数据的再分发许可。

在项目根目录下创建 `raw_books` 文件夹，放入前三个 ZIP 文件。后三个词书可以按需放入，均无需解压。

| 类别 | 文件名 |
| --- | --- |
| 四级 | 1521164635506_CET4_2.zip |
| 六级 | 1524052554766_CET6_2.zip |
| 考研 | 1521164654696_KaoYan_2.zip |
| 雅思 | 1521164657744_IELTS_2.zip |
| 托福 | 1521164640451_TOEFL_2.zip |
| GRE | 1521164637271_GRE_2.zip |

如果还没有生成过数据库，在项目根目录运行以下命令。

~~~powershell
.\.venv\Scripts\python.exe scripts\build_vocab_db.py
~~~

程序默认读取 `data/vocab.db`。这个文件同时保存词条、短笔记、收藏、标熟记录、暂不背列表和偏好设置。建库脚本遇到已有文件时会停止，保护原有数据。

需要在建库时补全基本词义，可将 ECDICT 的 `stardict.db` 放在输出数据库或原学习库旁，也可使用 `--dictionary` 指定文件位置。缺少词典时仍会合并已提供的词书。旧版学习库可以用下方扩充命令生成包含新释义的副本，仅替换词典文件不会自动修改已有卡片。

给现有学习库增加词书时，先退出程序并备份 data 目录，保留原词书，放入新增 ZIP，然后运行以下命令。生成的新文件保留原始单词、笔记、学习状态和乱序队列，并根据提供的词书重建自动分组。确认生成成功后把原文件另存，再将扩充后的文件改名为 vocab.db。自建关联仍使用原来的 associations.db。

~~~powershell
.\.venv\Scripts\python.exe scripts\build_vocab_db.py --extend-from data\vocab.db --output data\vocab-expanded.db
~~~

从示例库切换到个人词库时，先退出 WordBook，再运行以下命令生成独立的新库。

~~~powershell
.\.venv\Scripts\python.exe scripts\build_vocab_db.py --output data\vocab-new.db
~~~

确认生成成功后，先将原来的 `vocab.db` 移到单独的备份目录，再把 `vocab-new.db` 改名为 `vocab.db`。新库从零开始记录进度。需要恢复旧进度时，请退出程序并换回备份。

#### 测试与打包

测试使用临时数据库和模拟注册表，可独立于外部词库运行。

~~~powershell
.\.venv\Scripts\python.exe -m pytest -q
~~~

使用 PyInstaller 生成 Windows 便携版。请在全新的打包目录中执行以下命令。发行版需备齐上文的六本词书，并在项目根目录的 data 文件夹准备 [ECDICT 增强版](https://github.com/skywind3000/ECDICT/releases/tag/1.0.28) 的 `stardict.db`（解压 `ecdict-sqlite-28.zip`）和 [LICENSE](https://github.com/skywind3000/ECDICT/blob/master/LICENSE)（保存为 `LICENSE-ECDICT.txt`）。建库脚本会拒绝覆盖已有 data 目录。主程序内置界面和 Python.NET 组件，可选建库工具位于 `_internal\BuildVocabulary.exe`。

~~~powershell
.\.venv\Scripts\python.exe -m PyInstaller WordBook.spec
.\.venv\Scripts\python.exe scripts\build_release_vocab.py --dictionary .\data\stardict.db
.\.venv\Scripts\python.exe scripts\build_release_dictionary.py --dictionary .\data\stardict.db
Copy-Item -LiteralPath .\英语阅读.md -Destination .\dist\WordBook\英语阅读.md
Copy-Item -LiteralPath .\LICENSE -Destination .\dist\WordBook\_internal\licenses\LICENSE
Copy-Item -LiteralPath .\README.txt -Destination .\dist\WordBook\README.txt
~~~

词典打包脚本保留所有词条和 WordBook 用到的字段，生成中文反查和拼写建议索引，并复制词典许可证。

构建时可用环境变量 `WORDBOOK_READING_PACK` 指定有权分发的文章 JSON 文件。文件结构参照 `src/wordbook/ui/readings.json`，各篇编号必须唯一，并在版本间保持稳定。提供完整文章包时，新建阅读库只载入该包中的文章，升级时保留已有练习。可通过 `WORDBOOK_EXAM_DATA` 指定含例句的 kaoyan-data.js，分级表须与仓库一致。

源码版提供短语卡片与通用例句。Windows 发行版还包含短语词典、考研例句和正文定位数据。构建时可设置 `WORDBOOK_PHRASE_DATA` 指向可分发的完整 `phrase-bank-data.js`，条目 ID、名称及分组须与源码一致。打包时请将 `docs/phrase-licenses` 复制到 `_internal/licenses/phrases`。

发行词库脚本按内置分级表的词序生成考研词书。PyInstaller 将 `glossary/batch_*.json` 合并为程序内置的只读资源。建库脚本检查校订批次是否覆盖六本词书，并检查词头和释义格式。修改校订结果后需重新打包程序。使用便携版时请保留整个 `dist\WordBook` 目录。下一次构建可能会替换打包目录，请把日常使用的程序放到其他可写目录中。

发布前请从浏览器下载 ZIP，用 Windows 资源管理器解压到新目录。确认能看到单词卡片、切换到「关联学习」，并检查建库工具不会覆盖已有数据库。

#### 数据与隐私

- 源码模式在项目根目录读写 `data/vocab.db`，便携版在 EXE 所在目录读写同名文件。
- 分享前请使用仅由原始词书和词典全新生成的学习库。请勿提交个人数据库、备份、原始词书或用过的便携版目录。
- 开启自启动后，程序会把启动命令写入当前 Windows 用户的启动项。移动或移除程序前可以先在设置中关闭该选项。

</details>

---

**开源许可与数据来源**

WordBook 的原创代码采用 [MIT 许可证](LICENSE)。分发软件副本或其中的实质性部分时，请保留版权声明和许可声明。

发行版中的六本有道考试词书来自 [kajweb/dict](https://github.com/kajweb/dict)，内置英汉词典和部分考试词释义来自 [ECDICT](https://github.com/skywind3000/ECDICT)，其 MIT 许可见发行包中的 `_internal/licenses/LICENSE-ECDICT.txt`。文字版 PDF 的提取使用 [pypdf](https://github.com/py-pdf/pypdf)，许可见发行包中的 `_internal/licenses/LICENSE-pypdf.txt`。第三方依赖和外部词库各自适用原有许可。WordBook 的 MIT 许可证不涵盖从 [kajweb/dict](https://github.com/kajweb/dict) 导入的词条、释义、例句等内容。

Windows 版中的《经济学人》（The Economist）和考试阅读材料仅随应用提供。相关作品的权利归原权利人，项目代码的 MIT 许可不适用于这些文章。

短语库的部分分组依据 [2ndLA/english-phrases](https://github.com/2ndLA/english-phrases)，部分例句由 [EnglishCue](https://englishcue.app/datasets) 提供。详见[短语数据来源、改动与许可](docs/phrase-licenses/README.md)。

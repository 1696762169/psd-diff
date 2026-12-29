# PSD Diff

正式版 1.0.1。独显状态和差异高亮提示分别与图层数量及图像信息同行显示，减少操作时的布局跳动。

VS Code 的只读 PSD / PSB 差异查看器。点击源代码管理中的 PSD 变更，左右分别展示 Git 版本与当前版本的合成预览和图层信息。右键 PSD，选择 PSD Diff: Compare Git Changes，查看集中式图层差异报告。

## 安装与使用

1. 在本项目中运行 uv sync，创建包含 psd-tools 的 Python 环境。
2. 在 VS Code 的扩展视图菜单选择从 VSIX 安装，选择 psd-diff.vsix。
3. 在用户设置中填写 PSD Diff: Python Path，指向本项目 .venv 中的 Python（Windows：.venv/Scripts/python.exe）。
4. 若 PSD 默认没有使用扩展，在用户 settings.json 加入 workbench.diffEditorAssociations，将 *.psd 和 *.psb 关联 psdDiff.viewer。
5. 在 Git 仓库源代码管理中点击有变更的 PSD。

在 Photoshop 等外部编辑器保存 PSD 后，打开的工作区预览自动刷新。Git 旧版保持原样。每个已打开文件的刷新任务串行执行，新保存会取消前一次解析，关闭预览会释放监听和取消正在执行的解析。

只读操作：不会保存、编辑、提交或覆盖原 PSD。合成预览使用 PSD 中已保存的合成图，不保证重建 Photoshop 的全部效果。像素与图层信息相同不代表全部二进制元数据相同；无法解析的字段会明确提示。最大输入 256 MiB，合成预览最大 1800 像素。该版本已在 VS Code 1.151.1 验证入口。

图层列表默认仅显示变更：绿色新增、红色删除、黄色属性变化、蓝色像素或蒙版变化。点击眼睛图标可以切换查看所有图层或仅变更图层，保存刷新后保留当前选择，左右预览同步。文件夹尺寸为所有子图层（包括隐藏图层）的包围矩形；派生边界与矢量蒙版坐标归一化变化不会误报。

画板按钮联动两侧的上方图片和下方图层，可见且可准确裁出的画板使用已保存合成图，其他画板按需渲染并缓存；「全部」恢复整张 PSD。隐藏画板独立预览时仅在内存中显示，原文件不受影响。

元数据栏仅在存在实质文档属性变化时出现，位于画板栏上方。保存时间、实例 ID、自动切片不作为变化展示。

点击任一变更图层，左右预览同步独显该图层（保留整张画板及透明背景）；再次点击或点击关闭退出。变更图层会后台分批预渲染，缓存有内存上限，关闭对比取消任务并释放缓存。SciPy 支持描边等图层效果。

点击图层标题右侧、眼睛左边的菱形高亮开关，可同时为旧版（红色）和新版（绿色）显示原始像素差异。新增或删除像素只在对应版本显示；颜色或透明度变化在仍有内容的一侧显示，并附带外发光以突出细小变化。画板与图层独显同样支持高亮；保存后自动刷新，关闭对比时释放缓存。

## 开发与测试

- uv sync 安装 Python 依赖
- npm install 安装开发类型
- npm test 运行单元测试和本地 PSD 样本测试（样本未入库）
- python test/run_integration.py 启动隔离的 VS Code 测试实例，运行 Git 变更入口集成测试（Windows）
- python tools/package_vsix.py 生成本地安装包

## Agent CLI 与独立 Skill

在任意 Git 仓库中分析 PSD：node src/cli.js --repo <仓库> --file <PSD路径> --json。默认 HEAD 与工作区比较，支持 --base、--target、--old-file、--before 与 --after。按需 --render-layer 或 --render-artboard 并指定 --output-dir 导出图像。python tools/package_skill.py 生成 dist/psd-diff-skill.zip；可额外传入绝对的 psd-diff skill 目录安装自包含脚本。Skill 内使用其自己的 scripts/.venv，直接调用 CLI，无需引用插件仓库。

对比打开后后台批量预渲染整图、全部画板和发生变化的图层，同步缓存两侧预览与差异高亮；点击未准备的范围会优先处理。内存缓存有限，较大的缓存临时存放于磁盘，关闭对比或保存后取消旧任务并清理。透明棋盘仅覆盖居中的真实图片范围，不拉伸、不放大。

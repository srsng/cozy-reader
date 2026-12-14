# TODO List

## 常规

### eazy

- [x] 修改背景图片设置的“重选背景图”功能位置（已移至背景页图片列表行操作区 images.svelte，任意非 internal 图可重选，不再要求激活态；custom.svelte 原按钮与函数已删除）
- [x] 在设置页面的销毁钩子中添加立即保存
- [x] 背景图片支持修改路径
- [x] 添加goto背景图设置 util-btn， 图标`<Wallpaper />`
- [x] 恢复钩子 adapter
- [ ] 系统标题栏似乎去不掉了 (打包出来其他设备没有标题栏？？)
- [x] zoom添加数值显示（设置页常显；标题栏 zoom 弹层未传 label 不显示数值，如需补齐另立条目）
- [x] 给 zoom 注册应用全局快捷键
- [x] 主题数据编辑区
- [x] 优化std主题选择器
- [x] reader文本等可选中（跨页选择仍待支持，见 useTextSelector handleScroll TODO）
- [x] 应用页面元数据（title、description）
- [x] ~~window-vibrancy~~（已用 Tauri 内置窗口效果 setEffects 替代，见 ThemeRuntime）
- [x] css默认值问题：ui透明度默认从0.1开始；移除body入场动画的透明度
- [x] 四色主题颜色问题：accent明暗模式颜色值对调
- [ ] 增强主题预览组件，完全覆盖所有主题css变量（ThemePreview 现为孤儿组件，唯一引用方 deprecated/theme.svelte 已删除；先决定复用还是清理）
- [x] 重构slider的使用，封装带有contorls的slider组件
- [x] 切换最大化/全屏时，保存窗口状态
- [x] 错误处理: 原有的背景图片被删除或移走
- [ ] 优化thumbnail：hover时显示详情信息（封面支持已实现，见 BookThumbnail + useAutoSaveBookCover）
- [x] 阻止原本的 ctrl+r，f5等刷新快捷键
- [ ] 长图缩放样式（首行缩进已实现：reader/style.ts text-indent + LayoutPanel 缩进滑条；zoomLongPic 字段与注释设置项已随 8646fa5/4cc586a 删除，现行 ReaderSettings 无长图字段——需按全新功能立项（M），非「接通」小项）
- [ ] 为APP状态添加一个是否有焦点的标记，并添加一个防误触功能：当窗口没有焦点时，部分功能如翻页会被保护。
- [x] 设置中的tab默认会不选中，或者说选中了但是没有显示（主设置页已有 getRouteTab 校验；背景页病灶为 'golbal' 拼写与页面 'global' 不匹配，已修正 route.svelte.ts / app.d.ts / navigation schema 三处）
- [ ] review app.css body 层对 --background 变量的使用（layout.css 独立背景容器已全部改用 `--settings-bg-*` 系列，原 review 对象不存在）
- [ ] 为项目接入 cargo-deny
- [ ] 为项目完善 法律法规、隐私条款、致谢等说明文件

### hard

- [x] 调整设置架构，支持搜索设置项（逻辑与测试齐全，但搜索框 UI 在 settings/+page.svelte 被临时注释隐藏，恢复时间待跟踪）
- [x] fix: 从深色mode切换到浅色模式时会有一个闪光弹效果：切换主题模式时，背景会瞬间从暗色切换到亮色（正常，但导致不好的体验），导致屏幕会突然像是吃了闪光弹一样突然很亮。
- [x] bug: slider的进度条丢失
- [x] bug: 页面没法滚动
- [x] bug: 一些颜色消失，包括tab选中强调色、slider的进度条颜色

- [x] 将当前的路由历史记录换成更加原生的实现，提升带state的goto在项目中的兼容性，解决goto 带 `{ state: { ... } }` 后（去设置与背景设置页面的utils按钮），偶尔出现的错误

    ```txt
    Uncaught (in promise) DataCloneError: Failed to execute 'pushState' on 'History': PointerEvent object could not be cloned.
        at history.pushState (client.js:96:21)
        at navigate (client.js:1596:6)
    ```

- [ ] 将 Tauri 内置窗口效果（theme.effects/setEffects，替代 window-vibrancy）合并到背景图片设置中一并管理（现挂在 theme.effects 设置组）
- [ ] reader epub的注解，脚注等支持tooltip显示，而不跳转（现状断链：FootnotePopup 监听的 footnote-popup 事件全仓无 dispatch 来源，唯一挂载点 BooksGrid 是孤儿组件；foliate-js 自带 FootnoteHandler 未接入。BooksGrid/FootnotePopup 暂保留，做此项时基于 FootnoteHandler 重写）
- [x] 优化store的计时器保存，在立即保存中判断是否在计时（考虑清除计时器？因为有新的保存请求）——已迁移到 `$lib/utils/persistence`：flush/forceSave 取消排队防抖，保存竞态由 version 处理

- [ ] typography系列组件 样式控制器，用于控制reader的各种设置需要改变样式的地方
- [ ] 调整主题导入架构，减少重复代码
- [ ] 参考 cozy-reader-old的主题，增加新主题类型`simple`

    ```json
    {
        "theme-light-blue": {
            "name": "Blue | 蓝",
            "type": "light",
            "css": {
                "--header-color": "#006fc9",
                "--header-text-color": "#e5e7eb",
                "--background-color": "#f2f2f2",
                "--text-color": "#323130"
            }
        },
        "theme-gray-blue": {
            "name": "Gray-Blue | 灰蓝",
            "type": "both",
            "css": {
                "--header-color": "#374151",
                "--background-color": "#4b5563",
                "--text-color": "#e5e7eb"
            }
        },
        "theme-dark-gray": {
            "name": "Gray | 暗灰",
            "type": "dark",
            "css": {
                "--header-color": "#333333",
                "--background-color": "#282828",
                "--text-color": "#e5e7eb"
            }
        },
        "theme-light-coral": {
            "name": "Coral | 珊瑚红",
            "type": "light",
            "css": {
                "--header-color": "#f08080",
                "--header-text-color": "#f2f4f8",
                "--background-color": "#f2f2f2",
                "--text-color": "#323130"
            }
        },
        "theme-light-yellow123": {
            "name": "bulue",
            "type": "light",
            "css": {
                "--header-color": "#a63030",
                "--background-color": "#7e6767",
                "--text-color": "#331010",
                "--header-text-color": "#d57272"
            }
        }
    }
    ```

- [ ] 升级tauri等rust依赖，并排除可能的错误
- [x] md支持渲染数学公式
- [x] 增强md：table等组件（typography/table.svelte + renderers 18 类 + MarkdownContent 递归渲染已实现）
- [ ] md渲染优化（人工测试发现，基准样例见 tests/reader/markdown-rendering-sample.md；实现见 docs/design-quickwins-md-render.md，自动化已全绿，交互部分待人工回归）
    - [x] 徽标链接渲染优化（badge 图链，如 `[![alt](img)](url)`：link.svelte 以 tokens 判定 image-only，去 LinkIcon 与 underline 样式，保留 tooltip 与点击复制）
    - [x] md内嵌视频默认不播放（双层修复：html.svelte 经 stripMediaAutoplay 剥离 autoplay 补 preload；media block 扩展整块捕获 + Media renderer 原生 video/audio 点击播放，复杂形态回退 html。实测 video 不在 marked 块级标签表、开闭标签曾拆成 inline token 致 DOM 断裂，已修）
    - [x] details/summary支持优化（details block 扩展整块捕获，内部空行不再截断；Details renderer 原生折叠交互 + 阅读器样式适配。正文 md 递归渲染留作后续增强，现保守原样渲染）
    - [x] 多个连续html块仅单个换行分隔时，marked 合并成一个 html token/代码块（实例级包装 html tokenizer 按标签配平拆分，嵌套/pre/script/注释不拆；lexer 单测 + SSR 双 figure 断言已固化）
- [x] 书籍drag添加到书架
    - [x] 支持批量添加
- [x] 找出dev时老是莫名无响应 ( 似乎是 最大化就触发)
- [x] 给背景图添加：internal标注字段，创建时间
- [ ] 实现内置背景图(资源附加问题，可能直接把图片放public就实现了？)
- [ ] 给titlebar等添加几种状态，如apptitle（常规状态）、header（固定在顶部）、hide（完全隐藏）、slide（平时隐藏，鼠标靠近滑出来）
- [x] 透明
    - [x] 窗口透明
    - [x] 背景图透明
- [ ] 修复上层overlay失效问题（静态核实两个失效面：滤镜滑条无 backdrop-filter、只作用于遮罩自身纯色；.app-layout isolation:isolate 把 z-index:1000 锁在布局 stacking context 内，Dialog/CommandPalette portal 到 body、Toaster 在布局外，均盖在遮罩上。「完全不可见」级失效需运行时复现确认后再重构）
- [x] 修复背景层overlay坏掉了的问题
- [ ] 优化背景图片设置相关代码：runtime/BackgroundRuntime.svelte（原 background-action 已重构移除）、+layout.svelte 渲染 BackgroundRuntime 的初始化/更改/响应链路
- [ ] reader
- [ ] 加强对window的自定义，参考Trans与old Cozy Reader
- [ ] 优化整体的i18n方案
- [ ] api系统
- [x] 全局快捷键系统
- [ ] 事件系统 - 事件列表 管理事件（旧事件服务已随 1bdeac9 移除；现存零散 CustomEvent：touch-swipe、iframe-single-click 等；iframe 事件旧链路已删除，触摸翻页需重新接线）
- [x] 全局toast
- [x] 全局应用状态
- [ ] 为bar添加变体封装
- [ ] 集中管理theme
- [x] 集中管理window相关修改应用
- [x] 主题背景图支持
- [x] 背景图可以自定义与某一主题绑定
    - [ ] 优化主题与背景图之间的关系(好抽象)
- [ ] 背景图设置页面 图片列表 动画格格不入——还是给Card——已封装组件添加动画的问题
- [ ] Pony主题（8 个角色 css 均为 0 字节空壳，applyPonyName 是 console.log 桩；设置项可选但选了无效果）
- [x] 深色模式下按钮hover效果尤其是close window按钮不佳，destructive颜色没有
- [ ] 尺寸/大小过渡动画
    - [ ] 优化主题数据编辑区高度变化动画（载体已迁移：deprecated/theme.svelte 已删除，现由 settings-registry theme.config 组 + SettingsGroup 承载）
    - => 新思路：新增元素时，scale+slide过渡，挤压父元素尺寸
- [ ] review 自定义titlebar配置页及相关组件的代码
    - src/lib/components/layout/{AppTitleBar,ConfigurableBar,BarSection,BarButton}.svelte + titlebarContributions.ts（原 layout/custom/\* 与 ButtonTypeSelector.svelte 已删除）
    - src/lib/components/forms/bar/\*
    - src/routes/settings/bar-config/+page.svelte
    - [ ] 支持多webview-window，记得在app state中添加window列表以管理
    - [ ] 支持多tab tablist-warper manager
- [x] 数据库版本管理（drizzle journal → codegen 按版本生成 Migration → tauri-plugin-sql add_migrations 全链路已实装；目前仅 0000 一个版本，多版本升级路径待实际行使）
- [ ] CI/CD构建
    - [x] CI 检查流水线（.github/workflows/ci.yml：web job 跑 test/check:desktop/check:database/prettier，rust job 跑 cargo check 数据库两 crate）
    - [x] CI 补 cozy-reader crate check（源码核实：frontendDist 存在性校验仅在启用 custom-protocol 的 release 分支，该 feature 只由 tauri CLI build 时注入，裸 cargo check 无需前端产物；已加入 ci.yml rust job，待 CI 首跑实测确认；嵌套 Cargo.lock 漂移已清理）
    - [ ] CD 发布构建
    - [ ] 支持绿色版
- [x] 统一格式化既有漂移文件（94 个已 prettier --write，全仓 check 归零；CI prettier 步骤已转为阻塞）

## super hard

- [ ] 将仓库改为[turborepo](https://turborepo.com/)模式
    - [ ] 了解turborepo管理方式
    - [x] 将 foliate.js 作为submodule添加到仓库（已完成，指向 srsng/foliate-js fork；此项独立于 turborepo 改造）

    - [ ] 考虑 djvu.js kthoom villain.js（pdf.js 已集成：foliate-js/pdf.js + vendor/pdfjs + document.ts makePDF）

    - [ ] 将旧项目的 icon相关功能、fastlink项目作为crate一部分
        - [ ] 重构icon相关功能作为一个crate
        - [ ] 重构fastlink项目

    - [ ] ...

## 平台特定

### Windows

- [ ] 对"Win+Z"快捷键添加`<Group />`按钮

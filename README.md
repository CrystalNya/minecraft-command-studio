# Minecraft 指令工坊

在浏览器里配置 Minecraft Java 版 26.2 和 26.3 的装备，实时生成 `/give` 指令。可以从装备预设开始，也能编辑单个物品的数据组件与嵌套 SNBT。

## 开始使用

1. 选游戏版本，再选物品或装备预设。
2. 用按钮添加附魔、属性词条、纹饰、名称和备注。备注的每一行都可以单独设置字体、颜色、渐变和文字样式。
3. 在右侧预览，最后复制指令。指令较长时，可以下载没有行首斜杠的 `.mcfunction` 文件。
4. 若你在服务端控制台执行指令，把 `@s` 改成玩家名。执行 `/give` 需要游戏内的相应指令权限。

「组件 / NBT」提供游戏本体组件清单、任意组件值、组件移除和可点选的 SNBT 类型。模组、数据包和自定义资源包的命名空间 ID 可以手动填写。是否能成功使用某个非原版 ID 由目标游戏环境决定。

站点在本地浏览器生成指令。页面中填写的内容无需发送到服务器。

## 原版目录

| 版本 | 物品 | 组件 | 属性 | 附魔 | 纹饰图案 | 纹饰材质 |
| --- | ---: | ---: | ---: | ---: | ---: | ---: |
| 26.2 | 1,537 | 111 | 40 | 43 | 18 | 11 |
| 26.3 | 1,658 | 122 | 40 | 43 | 18 | 11 |

目录生成自 Mojang 官方客户端的 Java 注册表、内置数据包和简体中文语言资源。生成脚本在 `scripts/` 下，仓库只包含提取后的目录。两版各有 3 个游戏内部临时组件，可在目录查看，由游戏自身限制通过指令写入。

普通生存附魔的等级上限因附魔而异。这两版 Java 命令接受的附魔等级是 1–255。浏览器可检查 SNBT 结构，各组件的游戏语义仍由对应版本的解析器判定。

## 原版物品预览

默认外观使用对应版本的 [Rendermite 原版物品图标](https://rendermite.dev/)，例如方块、装备和特殊物品的背包渲染。状态选项从 Mojang 客户端的物品模型定义生成。原版贴图由 [MCAsset Cloud](https://mcasset.cloud/) 和 [mcmeta](https://github.com/misode/mcmeta) 提供，带上下文的模型交给本地固定版本的 [MineRender](https://minerender.org/) WebGL 渲染器。

附魔光效、纹饰、染色、药水颜色和耐久可随组件更新。弓的拉弦、弩的装填、鞘翅破损、盾牌格挡、钟面和其他使用姿态可在「预览状态」里切换。这个菜单只改变预览。附魔光效下拉框会直接编辑指令中的 `enchantment_glint_override` 数据组件。

部分特殊模型或姿态依赖浏览器的 WebGL 2 和该版本的模型支持。不可用时显示原版背包图标。自定义资源包模型需要相应资源包。Minecraft 资产归其权利人所有。

## 本地运行

安装 Node.js 20 或更新版本后运行：

```sh
npm run dev
npm test
```

打开 `http://127.0.0.1:4173/`。项目不需要安装 npm 依赖或执行打包。

## GitHub Pages

仓库根目录就是站点源目录。推送后在 **Settings → Pages** 选 **Deploy from a branch**，分支选 `main`，目录选 `/(root)`。所有资产都使用相对路径，同时支持个人域名和 `username.github.io/repository/` 下的项目页面。

- [GitHub Pages 发布源](https://docs.github.com/en/pages/getting-started-with-github-pages/configuring-a-publishing-source-for-your-github-pages-site)
- [Minecraft Java 26.2 更新说明](https://www.minecraft.net/en-us/article/minecraft-java-edition-26-2)
- [Minecraft Java 26.3 更新说明](https://www.minecraft.net/en-us/article/minecraft-java-edition-26-3)

此项目与 Mojang 或 Microsoft 无关联。

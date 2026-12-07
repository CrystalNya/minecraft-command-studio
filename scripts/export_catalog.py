"""Generate one frontend catalog from an official Minecraft Java client.

This uses the game registries for item, attribute and component identifiers and
the built-in data pack for enchantments and armor trims. Only metadata goes
into the output. Provide the Mojang launcher metadata and library directories
for the same release and optionally the zh_cn.json entry from its asset index.
"""

import argparse
import hashlib
import json
import os
from pathlib import Path
import subprocess
import tempfile
from zipfile import ZipFile


COMPONENT_DETAILS = {
    "additional_trade_cost": ("额外交易成本", "作为额外交易成本时的物品和数量。", None),
    "attribute_modifiers": ("属性修饰符", "在指定装备槽应用的实体属性加成。", None),
    "banner_patterns": ("旗帜图案", "盾牌和旗帜的图案层。", None),
    "base_color": ("底色", "使用染料色名，例如 red。", '"red"'),
    "block_entity_data": ("方块实体数据", "放置该物品后写入方块实体的自定义数据。", '{id:"minecraft:chest",CustomName:{text:"储物箱"}}'),
    "block_state": ("方块状态", "放置对应方块时设置状态属性。", '{facing:"north"}'),
    "blocks_attacks": ("格挡攻击", "盾牌式格挡参数，包括延迟和可抵挡的伤害。", None),
    "break_sound": ("损坏音效", "物品耐久耗尽时播放的声音。", '"minecraft:entity.item.break"'),
    "bundle_contents": ("收纳袋内容", "收纳袋中的物品堆叠。", None),
    "can_break": ("可破坏方块", "附带冒险模式下允许破坏的方块判定。", '[{blocks:"minecraft:stone"}]'),
    "can_place_on": ("可放置位置", "附带冒险模式下允许放置的方块判定。", '[{blocks:"minecraft:stone"}]'),
    "charged_projectiles": ("弩中装填的弹射物", "装填完成后储存的弹射物。", '[{id:"minecraft:arrow",count:1}]'),
    "consumable": ("消耗行为", "使用时消耗该物品的动画、音效与效果。", None),
    "container": ("容器内容", "按槽位保存的物品堆叠。", None),
    "container_loot": ("容器战利品", "容器首次打开时要生成的战利品表。", '{loot_table:"minecraft:chests/simple_dungeon"}'),
    "creative_slot_lock": ("创造模式槽位锁定", "创造模式专用的槽位锁定标记。", "{}"),
    "custom_data": ("自定义数据（NBT）", "可保存任意键和值的 SNBT 复合标签。", '{example:1b,tags:["demo"]}'),
    "custom_model_data": ("自定义模型数据", "资源包根据浮点数、布尔、字符串和颜色数组切换物品模型。", '{floats:[1.0f],flags:[true],strings:["demo"],colors:[16711680]}'),
    "custom_name": ("自定义名称", "物品的显示名称，接受 Minecraft 文本组件。", '{text:"自定义装备",color:"#67e8f9",italic:false}'),
    "damage": ("已损耗耐久", "该物品已经损耗的耐久值。", "10"),
    "damage_resistant": ("伤害抗性", "定义物品免疫的伤害类型集合。", '{types:"#minecraft:is_fire"}'),
    "damage_type": ("伤害类型", "定义武器使用的伤害类型。", '"minecraft:player_attack"'),
    "death_protection": ("免死保护", "定义实体濒死时消耗物品以发动的保护效果。", None),
    "debug_stick_state": ("调试棒状态", "调试棒为各方块记忆的目标属性。", None),
    "dyed_color": ("染色", "物品的染料色，使用 24 位十进制 RGB。", "16711680"),
    "enchantment_glint_override": ("强制附魔光效", "强制开启或关闭物品的附魔光泽。", "true"),
    "enchantable": ("可附魔性", "影响附魔台结果的可附魔性。", None),
    "enchantments": ("附魔", "实际施加于物品的附魔和等级。", '{"minecraft:sharpness":5}'),
    "entity_data": ("实体数据", "施放该物品生成实体时所使用的自定义数据。", None),
    "equippable": ("装备行为", "装备槽、外观资源和穿脱行为。", None),
    "fireworks": ("烟花火箭数据", "火箭飞行时长和爆炸效果。", None),
    "firework_explosion": ("烟花爆炸", "爆炸的形状、颜色、闪烁和尾迹。", '{shape:"small_ball",colors:[16711680]}'),
    "food": ("食物属性", "食物恢复的饥饿值和饱和度。", None),
    "instrument": ("号角乐器", "号角使用的乐器注册表 ID。", '"minecraft:ponder_goat_horn"'),
    "item_model": ("物品模型", "资源包中的物品模型 ID。", '"minecraft:netherite_sword"'),
    "item_name": ("基础物品名称", "物品基础名称，接受 Minecraft 文本组件。", '{text:"新名称",italic:false}'),
    "jukebox_playable": ("唱片机播放", "定义使用唱片机播放的歌曲。", '"minecraft:13"'),
    "kinetic_weapon": ("动能武器", "长矛式蓄力冲击武器的行为。", None),
    "lock": ("容器锁", "指定打开容器所需的物品匹配条件。", None),
    "lodestone_tracker": ("磁石追踪", "指定指南针所追踪的维度和坐标。", None),
    "lore": ("备注文字", "物品提示下方的多行文本组件。", '[{text:"可自定义备注",color:"#c084fc",italic:false}]'),
    "map_color": ("地图颜色", "地图物品提示所用颜色。", None),
    "map_decorations": ("地图标记", "地图数据中保存的标记。", None),
    "map_id": ("地图 ID", "此物品所引用的存档地图编号。", "0"),
    "max_damage": ("最大耐久", "最大可用耐久值。", "2000"),
    "max_stack_size": ("最大堆叠数量", "一个格子允许放置的最大数量。", "64"),
    "minimum_attack_charge": ("最低攻击蓄力", "发动攻击前所需的最小攻击冷却进度。", None),
    "note_block_sound": ("音符盒音效", "放在音符盒上时覆盖其音效。", '"minecraft:block.note_block.bell"'),
    "ominous_bottle_amplifier": ("不祥之瓶等级", "不祥效果的内部等级，从 0 开始。", "2"),
    "piercing_weapon": ("穿刺武器", "长矛式穿刺武器的攻击行为。", None),
    "potion_contents": ("药水内容", "药水基础类型、颜色与附带的状态效果。", '{potion:"minecraft:strong_healing"}'),
    "potion_duration_scale": ("药水时长倍率", "药水效果持续时间的倍率。", "1.5f"),
    "profile": ("头颅档案", "玩家头颅等物品引用的玩家档案和皮肤属性。", '{name:"Notch"}'),
    "rarity": ("稀有度", "控制默认物品名称色，取值为 common、uncommon、rare、epic。", '"epic"'),
    "recipes": ("知识之书配方", "使用知识之书时解锁的配方 ID 列表。", None),
    "repair_cost": ("铁砧先前作业惩罚", "影响后续铁砧操作费用。", "7"),
    "repairable": ("修复材料", "允许作为此装备的修理材料的物品或标签。", '{items:"minecraft:netherite_ingot"}'),
    "stored_enchantments": ("储存的附魔", "附魔书储存的附魔与等级。", '{"minecraft:mending":1}'),
    "suspicious_stew_effects": ("迷之炖菜效果", "使用迷之炖菜时附带的状态效果。", None),
    "tool": ("工具行为", "定义各类方块的挖掘速度和正确工具判定。", None),
    "tooltip_display": ("提示显示", "控制整个提示，以及哪些组件的文本会出现在提示中。", '{hidden_components:["minecraft:enchantments"]}'),
    "tooltip_style": ("提示外观", "资源包中物品提示边框样式的资源 ID。", '"minecraft:example"'),
    "trim": ("盔甲纹饰", "从游戏注册表选择纹饰样式和纹饰材料。", '{pattern:"minecraft:silence",material:"minecraft:diamond"}'),
    "unbreakable": ("无法破坏", "物品不会正常损耗耐久。", "{}"),
    "use_cooldown": ("使用冷却", "限制使用间隔，并可在一组物品之间共享冷却。", "{seconds:1.0f}"),
    "use_remainder": ("使用后的剩余物", "消耗此物品时留下的物品。", None),
    "weapon": ("武器属性", "定义击中时损耗的耐久和盾牌失效时间。", None),
    "writable_book_content": ("书与笔内容", "可编辑书籍的页面。", None),
    "written_book_content": ("成书内容", "保存已签名书籍的标题、作者、版本和文本页。", None),
    "block_transformer": ("方块转换规则", "右键物品转换方块时引用的规则。", None),
    "brewing_fuel": ("酿造燃料", "酿造台消耗该物品时提供的使用次数。", None),
    "compostable": ("可堆肥性", "物品在堆肥桶中提高堆肥层级的概率。", None),
    "cooking_fuel": ("熔炉燃料", "燃烧时长及其烹饪速度倍率。", None),
    "villager_food": ("村民食物值", "村民获取此物品时获得的食物值。", None),
    "mob_visibility": ("生物视野修饰", "穿戴时对特定生物施加可见度修饰。", None),
    "sign_text_front": ("告示牌正面文字", "放置告示牌时写入正面的内容。", None),
    "sign_text_back": ("告示牌背面文字", "放置告示牌时写入背面的内容。", None),
    "waxed": ("涂蜡标记", "标记放置后的内容已经涂蜡。", "{}"),
}


def read_json(path):
    return path.read_bytes().decode("utf-8-sig")


def java_libraries(metadata, roots):
    result = []
    for library in metadata["libraries"]:
        artifact = library.get("downloads", {}).get("artifact", {})
        if not artifact or "natives-" in artifact["path"]:
            continue
        for root in roots:
            path = root / artifact["path"]
            if path.is_file():
                result.append(path)
                break
    return result


def dump_registries(java, client, metadata, libraries):
    source = Path(__file__).resolve().parent / "DumpMinecraftRegistries.java"
    classpath = os.pathsep.join(str(path) for path in [client, *java_libraries(metadata, libraries)])
    args = [java, "-Dfile.encoding=UTF-8", "-Duser.language=en", "-Duser.country=US", "-cp", classpath, str(source)]
    with tempfile.TemporaryDirectory(prefix="mc-registry-dump-") as directory:
        process = subprocess.run(args, cwd=directory, check=False, capture_output=True, encoding="utf-8", timeout=180)
    marker = "COMMAND_STUDIO_REGISTRIES:"
    for line in process.stdout.splitlines():
        if marker in line and process.returncode == 0:
            return json.loads(line.split(marker, 1)[1])
    raise RuntimeError(f"Minecraft registry extractor failed:\n{process.stdout}\n{process.stderr}")


def vanilla_pack_entries(archive, registry):
    prefix = f"data/minecraft/{registry}/"
    for path in sorted(archive.namelist()):
        if path.startswith(prefix) and path.endswith(".json"):
            yield f"minecraft:{path[len(prefix):-5]}", json.loads(archive.read(path))


def item_category(identifier, translation, english_name):
    path = identifier.split(":", 1)[1]
    if path.endswith(("_helmet", "_chestplate", "_leggings", "_boots", "_horse_armor", "_nautilus_armor")) \
            or path in {"elytra", "shield", "wolf_armor", "turtle_helmet"}:
        return "盔甲"
    if path.endswith(("_sword", "_spear")) or path in {"bow", "crossbow", "trident", "mace", "wind_charge"}:
        return "武器"
    if path.endswith(("_axe", "_pickaxe", "_shovel", "_hoe")) or path in {
        "shears", "brush", "flint_and_steel", "fishing_rod", "carrot_on_a_stick", "warped_fungus_on_a_stick",
        "debug_stick", "compass", "recovery_compass", "clock", "spyglass", "bucket",
    }:
        return "工具"
    if "potion" in path or path in {"experience_bottle", "ominous_bottle", "honey_bottle", "milk_bucket"}:
        return "饮品"
    if path.startswith("cooked_") or english_name.endswith(("Stew", "Soup", "Apple", "Pie")) \
            or path in {"bread", "carrot", "golden_carrot", "potato", "baked_potato", "cookie", "dried_kelp",
                        "beetroot", "beef", "chicken", "cod", "mutton", "porkchop", "rabbit", "salmon",
                        "sweet_berries", "glow_berries", "melon_slice", "chorus_fruit", "pufferfish",
                        "tropical_fish", "rotten_flesh", "spider_eye", "poisonous_potato"}:
        return "食物"
    if translation.startswith("block."):
        return "方块"
    if path.endswith(("_ingot", "_nugget", "_scrap", "_smithing_template")) or path in {
        "amethyst_shard", "lapis_lazuli", "diamond", "emerald", "redstone", "quartz", "stick",
    }:
        return "材料"
    return "其他"


def create_catalog(archive, dump, locale, pack_version):
    english = json.loads(archive.read("assets/minecraft/lang/en_us.json"))

    def label(translation, identifier):
        return locale.get(translation) or english.get(translation) or identifier.split(":", 1)[-1]

    def translated_entry(identifier, data):
        desc = data.get("description", {})
        translation = desc.get("translate", "") if isinstance(desc, dict) else ""
        fallback = desc.get("text") if isinstance(desc, dict) else desc
        entry = {"id": identifier, "label": label(translation, identifier) if translation else fallback or label("", identifier)}
        if "max_level" in data:
            entry["maxLevel"] = data["max_level"]
        return entry

    items = []
    for identifier, translation in dump["items"].items():
        english_label = english.get(translation, identifier)
        items.append({
            "id": identifier,
            "label": label(translation, identifier),
            "englishLabel": english_label,
            "category": item_category(identifier, translation, english_label),
        })

    attributes = [
        {"id": identifier, "label": label(translation, identifier)}
        for identifier, translation in dump["attributes"].items()
    ]

    components = []
    for identifier, value in dump["components"].items():
        path = identifier.split(":", 1)[1]
        title, description, example = COMPONENT_DETAILS.get(path, (path, "", None))
        entry = {"id": identifier, "label": title, "commandSupported": value["persistent"]}
        if not value["persistent"]:
            description = "游戏内部临时组件，不能在 /give 中设置或移除。"
        elif not description:
            description = "原版物品数据组件，填写该版本的 SNBT 值。"
        entry["description"] = description
        if value["persistent"]:
            if example:
                entry["sample"] = example
            elif "sample" in value and len(value["sample"]) < 1500:
                entry["sample"] = value["sample"]
                entry["sampleItem"] = value["sampleItem"]
        components.append(entry)

    dataset = {
        "items": items,
        "enchantments": [translated_entry(identifier, data) for identifier, data in vanilla_pack_entries(archive, "enchantment")],
        "attributes": attributes,
        "components": components,
        "trimPatterns": [translated_entry(identifier, data) for identifier, data in vanilla_pack_entries(archive, "trim_pattern")],
        "trimMaterials": [translated_entry(identifier, data) for identifier, data in vanilla_pack_entries(archive, "trim_material")],
    }
    for name, values in dataset.items():
        identifiers = [entry["id"] for entry in values]
        if not identifiers or len(identifiers) != len(set(identifiers)):
            raise ValueError(f"{pack_version}: empty registry or duplicate IDs in {name}")
    return dataset


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--client", type=Path, required=True, help="Official unmodified 26.2 or 26.3 client JAR")
    parser.add_argument("--metadata", type=Path, required=True, help="Official version metadata JSON")
    parser.add_argument("--libraries", action="append", type=Path, required=True, help="Library root; repeat for multiple directories")
    parser.add_argument("--locale", type=Path, help="zh_cn.json from the corresponding Mojang asset index")
    parser.add_argument("--java", default="java", help="Path to Java 25 or newer")
    parser.add_argument("--output", type=Path, help="Output JS module; defaults to src/catalog-data-<version>.mjs")
    args = parser.parse_args()
    args.client = args.client.resolve()
    args.libraries = [path.resolve() for path in args.libraries]
    metadata = json.loads(read_json(args.metadata))
    with args.client.open("rb") as client:
        sha1 = hashlib.file_digest(client, "sha1").hexdigest()
    expected = metadata.get("downloads", {}).get("client", {}).get("sha1")
    if sha1 != expected:
        parser.error("client JAR SHA-1 does not match Mojang version metadata")

    locale = json.loads(read_json(args.locale)) if args.locale else {}
    with ZipFile(args.client) as archive:
        version = json.loads(archive.read("version.json"))["id"]
        if version not in {"26.2", "26.3"} or version != metadata["id"]:
            parser.error("expected matching official 26.2 or 26.3 client and metadata")
        dataset = create_catalog(archive, dump_registries(args.java, args.client, metadata, args.libraries), locale, version)
    output = args.output or Path(__file__).resolve().parents[1] / "src" / f"catalog-data-{version}.mjs"
    output.parent.mkdir(parents=True, exist_ok=True)
    payload = json.dumps(dataset, separators=(",", ":"), ensure_ascii=False)
    header = f"// Generated by scripts/export_catalog.py from Mojang Java Edition {version}.\n// Official client SHA-1: {sha1}\n"
    output.write_text(f"{header}export default {payload};\n", encoding="utf-8")
    print(f"{version}: " + ", ".join(f"{name}={len(values)}" for name, values in dataset.items()))


if __name__ == "__main__":
    main()
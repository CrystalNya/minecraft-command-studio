import generated from './vanilla-item-states.mjs';
import { parseSnbtTree } from './command.mjs';

const plain = (value) => String(value ?? '').replace(/^minecraft:/, '');
const vanilla = (value) => !String(value ?? '').includes(':') ? 'minecraft:' + value : String(value ?? '');
const nonVisual = new Set([
  'custom_name', 'item_name', 'lore', 'rarity', 'tooltip_display', 'attribute_modifiers',
  'repair_cost', 'custom_data'
]);

function valueOf(node) {
  switch (node.type) {
    case 'compound': return Object.fromEntries(node.value.map(({ key, node: part }) => [key, valueOf(part)]));
    case 'list': return node.value.map(valueOf);
    case 'byte_array':
    case 'int_array':
    case 'long_array': return node.value.map(Number);
    case 'byte':
    case 'short':
    case 'int':
    case 'long':
    case 'float':
    case 'double': return Number(node.value);
    default: return node.value;
  }
}

export function itemComponents(entries = []) {
  const components = Object.create(null);
  const removed = [];
  for (const entry of entries) {
    const key = plain(entry.id);
    if (nonVisual.has(key)) continue;
    if (entry.remove) {
      removed.push(entry.id);
      continue;
    }
    try {
      components[entry.id] = valueOf(parseSnbtTree(entry.value));
    } catch {
      // The command editor reports invalid rows. Keep the rest of the visual preview live.
    }
  }
  return { components, removed };
}

function stateNodes(tree, byProperty = new Map()) {
  if (!tree) return byProperty;
  if (tree.property) {
    const kind = plain(tree.property);
    const nodes = byProperty.get(kind) || [];
    nodes.push(tree);
    byProperty.set(kind, nodes);
  }
  for (const leaf of [tree.on_true, tree.on_false, tree.fallback]) stateNodes(leaf, byProperty);
  for (const branch of [...(tree.cases || []), ...(tree.entries || [])]) stateNodes(branch.model, byProperty);
  for (const branch of tree.models || []) stateNodes(branch, byProperty);
  return byProperty;
}

const previewLabels = {
  shield: '举盾格挡', goat_horn: '吹响号角', trident: '蓄力投掷',
  arrow: '装填箭矢', rocket: '装填烟花', gui: '背包', ground: '掉落物',
  fixed: '物品展示框', on_shelf: '展示架', first_person_right_hand: '第一人称手持',
  third_person_right_hand: '第三人称手持'
};

export function previewOptions(version, modelId) {
  const nodes = stateNodes(generated[version]?.trees[modelId]);
  const id = plain(modelId);
  const choices = [{ id: 'default', label: '默认 · 根据组件' }];
  const add = (id, label, properties = {}, extras = {}) => choices.push({ id, label, properties, ...extras });

  if (nodes.has('using_item')) {
    const stages = nodes.get('use_duration') || nodes.get('crossbow/pull');
    if (stages) {
      const stageKey = plain(stages[0].property);
      const scale = stages[0].scale ?? 1;
      const amounts = [...new Set([0, ...stages.flatMap(node => node.entries.map(({ threshold }) => threshold / scale))])];
      amounts.forEach((value, index) => add('using-' + index,
        (stageKey === 'crossbow/pull' ? '装填' : '拉弦') + ' · ' + (index + 1) + ' / ' + amounts.length,
        { using_item: true, [stageKey]: value + Number.EPSILON }, { clearCharge: stageKey === 'crossbow/pull' }));
    } else {
      add('using', previewLabels[id] || '使用中', { using_item: true }, {
        displayContext: id === 'trident' ? 'first_person_right_hand' : undefined
      });
    }
  }
  if (nodes.has('charge_type')) {
    add('uncharged', '弩 · 未装填', { charge_type: 'none', using_item: false }, { clearCharge: true });
    add('charged-arrow', previewLabels.arrow, { charge_type: 'arrow' }, { projectile: 'minecraft:arrow' });
    add('charged-rocket', previewLabels.rocket, { charge_type: 'rocket' }, { projectile: 'minecraft:firework_rocket' });
  }
  if (nodes.has('broken')) add('broken', '破损', { broken: true });
  if (nodes.has('fishing_rod/cast')) add('cast', '抛竿', { 'fishing_rod/cast': true });
  if (nodes.has('bundle/has_selected_item')) add('bundle-open', '打开收纳袋', { 'bundle/has_selected_item': true }, { openBundle: true });
  if (nodes.has('local_time')) {
    const sample = nodes.get('local_time')[0].cases[0].when;
    add('calendar', '原版节日外观', { local_time: Array.isArray(sample) ? sample[0] : sample });
  }
  if (nodes.has('display_context')) {
    add('first-person', previewLabels.first_person_right_hand, {}, { displayContext: 'first_person_right_hand' });
    add('third-person', previewLabels.third_person_right_hand, {}, { displayContext: 'third_person_right_hand' });
    add('fixed', previewLabels.fixed, {}, { displayContext: 'fixed' });
  }

  for (const key of ['use_cycle', 'time', 'compass']) {
    const node = nodes.get(key)?.[0];
    if (!node) continue;
    const unique = new Set();
    node.entries.forEach(({ threshold, model }, index) => {
      if (unique.has(model.model)) return;
      unique.add(model.model);
      const value = (threshold + 0.000001) / (node.scale ?? 1);
      const label = key === 'time' ? '钟面' : key === 'compass' ? '指针' : '刷拭';
      add(key + '-' + index, label + ' · ' + String(index + 1).padStart(2, '0'), { [key]: value });
    });
  }

  for (const node of nodes.get('block_state') || []) {
    for (const branch of node.cases || []) {
      for (const value of [].concat(branch.when)) {
        const key = 'block-' + node.block_state_property + '-' + value;
        if (!choices.some(entry => entry.id === key)) {
          add(key, '方块状态 · ' + node.block_state_property + '=' + value, {}, {
            blockProperty: node.block_state_property, blockValue: value
          });
        }
      }
    }
  }
  return choices;
}

function propertiesForRenderer(properties = {}) {
  return Object.fromEntries(Object.entries(properties).map(([key, val]) => [vanilla(key), val]));
}

function choiceValue(node, context) {
  const prop = plain(node.property);
  if (Object.hasOwn(context.properties, node.property)) return context.properties[node.property];
  const components = context.components;
  switch (prop) {
    case 'display_context': return context.displayContext;
    case 'trim_material': return components['minecraft:trim']?.material;
    case 'block_state': return components['minecraft:block_state']?.[node.block_state_property];
    case 'charge_type': {
      const ammo = components['minecraft:charged_projectiles']?.[0]?.id;
      return !ammo ? 'none' : plain(ammo) === 'firework_rocket' ? 'rocket' : 'arrow';
    }
    case 'context_dimension': return 'minecraft:overworld';
    case 'broken': return Number(components['minecraft:damage'] || 0) >= (context.maxDamage || Infinity) - 1;
    default: return undefined;
  }
}

function matchingModel(tree, context) {
  if (!tree) return undefined;
  const value = choiceValue(tree, context);
  switch (plain(tree.type)) {
    case 'condition': return matchingModel(value ? tree.on_true : tree.on_false, context);
    case 'select': {
      const branch = tree.cases.find(entry => [].concat(entry.when).includes(value));
      return matchingModel(branch?.model ?? tree.fallback, context);
    }
    case 'range_dispatch': {
      const amount = Number(value ?? 0) * (tree.scale ?? 1);
      const branch = tree.entries.findLast(entry => Number(entry.threshold) <= amount);
      return matchingModel(branch?.model ?? tree.fallback, context);
    }
    case 'model': return tree.model;
    default: return undefined;
  }
}

function visualVariant(context, custom) {
  const selected = generated[context.version];
  const tree = selected?.trees[context.modelId];
  const chosen = matchingModel(tree, context);
  const baseline = matchingModel(tree, {
    ...context, components: {}, properties: {}, displayContext: 'gui', maxDamage: 0
  });
  if (chosen === baseline && !custom) return undefined;
  return selected?.sprites[chosen];
}

export function makeItemPreview(version, itemId, entries, count, chosenId, defaults = {}) {
  const { components, removed } = itemComponents(entries);
  const known = defaults[version]?.[itemId] || {};
  const modelId = vanilla(components['minecraft:item_model'] || itemId || 'air');
  const options = previewOptions(version, modelId);
  const choice = options.find(option => option.id === chosenId) || options[0];
  if (choice.clearCharge) components['minecraft:charged_projectiles'] = [];
  if (choice.projectile) components['minecraft:charged_projectiles'] = [{ id: choice.projectile, count: 1 }];
  if (choice.blockProperty) components['minecraft:block_state'] = {
    ...components['minecraft:block_state'], [choice.blockProperty]: choice.blockValue
  };
  const maxDamage = Math.max(0, Number(components['minecraft:max_damage'] ?? known.damage ?? 0) || 0);
  if (choice.properties?.broken && maxDamage) components['minecraft:damage'] = maxDamage - 1;

  const selected = components['minecraft:bundle_contents']?.[0];
  const itemReferences = choice.openBundle && selected?.id
    ? { 'minecraft:bundle/selected_item': vanilla(selected.id) } : undefined;
  const override = components['minecraft:enchantment_glint_override'];
  const hasEnchants = Object.keys(components['minecraft:enchantments'] || {}).length > 0
    || Object.keys(components['minecraft:stored_enchantments'] || {}).length > 0;
  const glint = override === undefined
    ? Boolean((!removed.includes('minecraft:enchantment_glint_override') && known.glint) || hasEnchants)
    : override === true || override === 1;
  const context = {
    version, itemId, modelId, components, removed, count: Math.max(1, Number(count) || 1),
    properties: propertiesForRenderer(choice.properties), displayContext: choice.displayContext || 'gui',
    itemReferences, glint, maxDamage, damage: Math.max(0, Number(components['minecraft:damage']) || 0)
  };

  return { options, choice, context: { ...context, variantIcon: visualVariant(context, modelId !== itemId) } };
}

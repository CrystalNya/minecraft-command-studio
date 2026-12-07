import { createVanillaRenderer } from './src/item-renderer.mjs';
import { createItemIconFallback, fallbackLayers, vanillaInventoryIcon } from './src/item-icon-fallback.mjs?v=catalog-icons-1';
import { makeItemPreview } from './src/item-visual-state.mjs';
import previewDefaults from './src/vanilla-preview-defaults.mjs';
import { initialState, emptyText, generateCommand, serializeSnbt, parseSnbtTree } from './src/command.mjs';
import {
  versions, itemsFor, enchantmentsFor, componentsFor, attributesFor,
  trimPatternsFor, trimMaterialsFor
} from './src/catalog.mjs';

const storageKey = 'mc-command-studio-v1';
const stack = {
  enchantments: { id: 'minecraft:sharpness', level: 1 },
  attributes: { attribute: 'minecraft:attack_damage', id: '', amount: 1, operation: 'add_value', slot: 'mainhand' },
  raw: { id: '', value: '{}', remove: false }
};
const option = (id, label) => ({ id, label });
const operations = [
  option('add_value', '固定加减'),
  option('add_multiplied_base', '按基础值加成'),
  option('add_multiplied_total', '按最终值乘算')
];
const slots = [
  option('any', '任意槽位'), option('mainhand', '主手'), option('offhand', '副手'),
  option('hand', '双手'), option('armor', '盔甲'), option('head', '头部'),
  option('chest', '胸部'), option('legs', '腿部'), option('feet', '脚部'),
  option('body', '身体'), option('saddle', '鞍')
];
const formats = [
  ['bold', '粗体'], ['italic', '斜体'], ['underlined', '下划线'],
  ['strikethrough', '删除线'], ['obfuscated', '扰码']
];
const namedColors = {
  black: '#000000', dark_blue: '#0000aa', dark_green: '#00aa00', dark_aqua: '#00aaaa',
  dark_red: '#aa0000', dark_purple: '#aa00aa', gold: '#ffaa00', gray: '#aaaaaa',
  dark_gray: '#555555', blue: '#5555ff', green: '#55ff55', aqua: '#55ffff',
  red: '#ff5555', light_purple: '#ff55ff', yellow: '#ffff55', white: '#ffffff'
};
const treeTypes = [
  option('compound', '复合标签 { }'), option('list', '列表 [ ]'),
  option('string', '字符串'), option('boolean', '布尔值'),
  option('byte', '字节 Byte'), option('short', '短整数 Short'), option('int', '整数 Int'),
  option('long', '长整数 Long'), option('float', '浮点数 Float'), option('double', '双精度 Double'),
  option('byte_array', '字节数组 [B; ]'), option('int_array', '整数数组 [I; ]'),
  option('long_array', '长整数数组 [L; ]'), option('raw', '原始 SNBT')
];
const treeLists = new Set(['compound', 'list', 'byte_array', 'int_array', 'long_array']);

const byId = (id) => document.getElementById(id);
const stateInput = (path) => Array.from(document.querySelectorAll('[data-path]')).find((input) => input.dataset.path === path);
const clone = (data) => structuredClone(data);
const catalogDialog = byId('catalog-dialog');
const treeDialog = byId('tree-dialog');
let state = restoreState();
let catalog;
let dialogType;
let dialogCount;
let dialogRestore;
let dialogPick;
let tree;
let treePath;
let treeRestore;
let result;
let storageTimer;
let noticeTimer;

function restoreState() {
  const defaults = initialState();
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey));
    if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
      const restored = { ...defaults, ...saved };
      if (!versions.includes(restored.version)) restored.version = defaults.version;
      for (const key of ['enchantments', 'attributes', 'lore', 'raw', 'hideComponents']) {
        if (!Array.isArray(restored[key])) restored[key] = [];
      }
      return restored;
    }
  } catch {
    // Editing still works on a browser that blocks storage.
  }
  return defaults;
}

function saveState() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    // The current edits remain available for this session.
  }
}

function get(path) {
  return path.split('.').reduce((target, part) => target?.[part], state);
}

function set(path, value) {
  const parts = path.split('.');
  const key = parts.pop();
  const target = parts.reduce((object, part) => object[part], state);
  target[key] = value;
}

function element(tag, properties = {}, children = []) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(properties)) {
    if (value !== undefined && value !== null) node[key] = value;
  }
  node.append(...children);
  return node;
}

function mkButton(text, action, className = 'button secondary', label = text) {
  const button = element('button', { type: 'button', textContent: text, className });
  button.setAttribute('aria-label', label);
  button.addEventListener('click', action);
  return button;
}

function field(title, input) {
  return element('label', { className: 'field' }, [element('span', { textContent: title }), input]);
}

function choose(values, value, path) {
  const select = element('select');
  for (const entry of values) select.add(new Option(entry.label, entry.id));
  select.value = value;
  if (path) select.dataset.path = path;
  return select;
}

function inputFor(value, path, properties = {}) {
  const input = element('input', { type: 'text', value: displayValue(value), ...properties });
  input.dataset.path = path;
  return input;
}

function pickForInput(input, type, title) {
  openCatalog(type, {
    title,
    selected: type === 'targets' ? input.value : fullId(input.value),
    apply: (entry) => {
      input.value = entry.id;
      handleInput({ target: input, type: 'input' });
      input.focus();
    }
  });
}

function catalogField(title, input, type) {
  input.id = 'pick-' + input.dataset.path.replaceAll('.', '-');
  input.autocomplete = 'off';
  const button = mkButton('选择', () => pickForInput(input, type, '选择' + title), 'button secondary', '选择' + title);
  button.setAttribute('aria-haspopup', 'dialog');
  button.setAttribute('aria-controls', 'catalog-dialog');
  return element('div', { className: 'field' }, [
    element('label', { htmlFor: input.id, textContent: title }),
    element('div', { className: 'joint' }, [input, button])
  ]);
}

function displayValue(value) {
  if (value && typeof value === 'object') {
    try { return serializeSnbt(value); } catch { return ''; }
  }
  return value ?? '';
}

function textareaFor(path, placeholder) {
  const input = element('textarea', { rows: 2, value: displayValue(get(path)), placeholder, spellcheck: false });
  input.dataset.path = path;
  return input;
}

function emptyMessage(text) {
  return element('p', { className: 'empty', textContent: text });
}

function removeButton(collection, index, label) {
  return mkButton('移除', () => {
    state[collection].splice(index, 1);
    renderEditors();
    update();
  }, 'icon-button remove', label);
}

function switchFor(label, path, value) {
  const check = element('input', { type: 'checkbox', checked: Boolean(value) });
  check.dataset.path = path;
  return element('label', { className: 'switch' }, [check, element('span', { textContent: label })]);
}

function catalogMap(entries) {
  return new Map(entries.map((entry) => [entry.id, entry]));
}

function refreshCatalogs() {
  const version = state.version;
  catalog = {
    items: itemsFor(version),
    targets: [option('@s', '自己'), option('@p', '最近的玩家'), option('@a', '所有玩家'), option('@r', '随机玩家')],
    enchantments: enchantmentsFor(version),
    attributes: attributesFor(version),
    components: componentsFor(version),
    patterns: trimPatternsFor(version),
    materials: trimMaterialsFor(version)
  };
  catalog.itemById = catalogMap(catalog.items);
  catalog.enchantmentById = catalogMap(catalog.enchantments);
  catalog.attributeById = catalogMap(catalog.attributes);
  catalog.componentById = catalogMap(catalog.components);
  setSelectOptions(byId('trim-pattern'), [option('', '无纹饰'), ...catalog.patterns], state.trim?.pattern);
  setSelectOptions(byId('trim-material'), [option('', '请选择材质'), ...catalog.materials], state.trim?.material);
}

function setSelectOptions(select, entries, value) {
  select.replaceChildren(...entries.map((entry) => new Option(entry.label, entry.id)));
  select.value = value || '';
}

function fullId(value) {
  const trimmed = String(value ?? '').trim();
  return trimmed && !trimmed.includes(':') ? 'minecraft:' + trimmed : trimmed;
}

function friendlyId(id) {
  return String(id ?? '').replace(/^[^:]+:/, '').replace(/_/g, ' ');
}

function labelFor(map, identifier, fallback = '') {
  return map.get(fullId(identifier))?.label || friendlyId(identifier) || fallback;
}

function syncBaseInputs() {
  for (const input of document.querySelectorAll('.workspace [data-path], #version')) {
    const path = input.dataset.path;
    if (!path || path.includes('.')) continue;
    if (input.type === 'checkbox') input.checked = Boolean(get(path));
    else input.value = displayValue(get(path));
  }
  byId('trim-pattern').value = state.trim?.pattern || '';
  byId('trim-material').value = state.trim?.material || '';
  byId('trim-material').disabled = !state.trim?.pattern;
}

function renderEnchantments() {
  const list = byId('enchantments');
  const rows = state.enchantments.map((entry, index) => {
    const prefix = 'enchantments.' + index + '.';
    const name = inputFor(entry.id, prefix + 'id', { spellcheck: false, placeholder: '输入附魔 ID' });
    const level = inputFor(entry.level, prefix + 'level', { type: 'number', min: 1, max: 255, step: 1 });
    const note = element('span', { className: 'inline-note', id: 'enchant-note-' + index });
    return element('div', { className: 'row enchant-row' }, [
      catalogField('附魔', name, 'enchantments'), field('等级', level), removeButton('enchantments', index, '移除此附魔'), note
    ]);
  });
  list.replaceChildren(...(rows.length ? rows : [emptyMessage('暂无附魔。点「添加附魔」选择第一项。')]));
  updateEnchantmentNotes();
}

function updateEnchantmentNotes() {
  state.enchantments.forEach((entry, index) => {
    const note = byId('enchant-note-' + index);
    const info = catalog.enchantmentById.get(fullId(entry.id));
    if (note) {
      note.textContent = info
        ? [info.label, info.maxLevel ? '原版常规上限 ' + info.maxLevel : '', info.description].filter(Boolean).join(' · ')
        : '支持自定义数据包或模组附魔 ID。';
    }
  });
}

function renderAttributes() {
  const list = byId('attribute-list');
  const rows = state.attributes.map((entry, index) => {
    const prefix = 'attributes.' + index + '.';
    const attribute = inputFor(entry.attribute, prefix + 'attribute', { spellcheck: false, placeholder: '输入属性 ID' });
    const amount = inputFor(entry.amount, prefix + 'amount', { type: 'number', step: 'any', placeholder: '例如 10 或 -0.2' });
    const id = inputFor(entry.id, prefix + 'id', { spellcheck: false, placeholder: '留空自动生成' });
    const note = element('span', { className: 'inline-note', id: 'attr-note-' + index });
    return element('div', { className: 'row attribute-row' }, [
      element('div', { className: 'row-top' }, [element('strong', { textContent: '属性修改器 ' + (index + 1) }), removeButton('attributes', index, '移除此属性')]),
      catalogField('属性类型', attribute, 'attributes'), field('数值', amount),
      field('运算', choose(operations, entry.operation, prefix + 'operation')),
      field('生效槽位', choose(slots, entry.slot, prefix + 'slot')),
      field('修改器资源 ID', id), note
    ]);
  });
  list.replaceChildren(...(rows.length ? rows : [emptyMessage('暂无额外属性。')]));
  updateAttributeNotes();
}

function updateAttributeNotes() {
  state.attributes.forEach((entry, index) => {
    const note = byId('attr-note-' + index);
    const info = catalog.attributeById.get(fullId(entry.attribute));
    if (note) note.textContent = info ? [info.label, info.description].filter(Boolean).join(' · ') : '';
  });
}

function colorCss(color) {
  if (/^#[0-9a-f]{6}$/i.test(String(color))) return color;
  return Object.hasOwn(namedColors, color) ? namedColors[color] : '';
}

function colorInput(path, value, label) {
  const text = inputFor(value, path, { placeholder: '#ffffff', spellcheck: false, className: 'mono' });
  text.setAttribute('aria-label', label + '十六进制色值');
  const picker = inputFor(colorCss(value) || '#ffffff', path, { type: 'color' });
  picker.dataset.picker = 'true';
  picker.setAttribute('aria-label', label + '取色器');
  return element('div', { className: 'color-pair' }, [picker, text]);
}

function textEditor(path, heading, index) {
  const data = get(path);
  const content = textareaFor(path + '.text', index === undefined ? '填写自定义物品名称' : '填写这一行的备注');
  const colorMode = choose([option('solid', '单色'), option('gradient', '渐变')], data.mode, path + '.mode');
  const actions = [];
  if (index !== undefined) {
    const move = (direction) => {
      const other = index + direction;
      [state.lore[index], state.lore[other]] = [state.lore[other], state.lore[index]];
      renderTextEditors();
      update();
      stateInput('lore.' + other + '.text')?.focus();
    };
    const up = mkButton('上移', () => move(-1), 'icon-button', '上移第 ' + (index + 1) + ' 行备注');
    const down = mkButton('下移', () => move(1), 'icon-button', '下移第 ' + (index + 1) + ' 行备注');
    up.disabled = index === 0;
    down.disabled = index === state.lore.length - 1;
    actions.push(up, down, removeButton('lore', index, '移除第 ' + (index + 1) + ' 行备注'));
  }
  const font = inputFor(data.font, path + '.font', { placeholder: '默认字体，或输入资源包字体 ID', spellcheck: false });
  const rows = [
    element('div', { className: 'row-top' }, [element('strong', { textContent: heading }), element('div', { className: 'move-buttons' }, actions)]),
    field(index === undefined ? '名称文本' : '备注文本', content),
    element('div', { className: 'text-color-row' }, [
      field('颜色模式', colorMode), data.mode === 'gradient'
        ? field('渐变插值', choose([option('rgb', 'RGB · 直接过渡'), option('hsv', 'HSV · 沿色环过渡')], data.gradientSpace, path + '.gradientSpace'))
        : field('文字颜色', colorInput(path + '.color', data.color, heading + '颜色'))
    ])
  ];
  if (data.mode === 'gradient') {
    const stops = Array.isArray(data.stops) && data.stops.length >= 2 ? data.stops : ['#62e9d1', '#f8bb78'];
    if (data.stops !== stops) data.stops = stops;
    const stopRows = stops.map((color, stop) => {
      const remove = mkButton('移除', () => {
        data.stops.splice(stop, 1);
        renderTextEditors();
        update();
      }, 'icon-button remove', '移除第 ' + (stop + 1) + ' 个颜色');
      remove.disabled = stops.length <= 2;
      return element('div', { className: 'stop-row' }, [
        element('span', { textContent: '颜色 ' + (stop + 1) }),
        colorInput(path + '.stops.' + stop, color, heading + '渐变颜色 ' + (stop + 1)), remove
      ]);
    });
    const add = mkButton('添加渐变色', () => {
      data.stops.push(colorCss(data.stops.at(-1)) || '#ffffff');
      renderTextEditors();
      update();
      stateInput(path + '.stops.' + (data.stops.length - 1))?.focus();
    });
    rows.push(element('div', { className: 'gradient-box' }, [element('div', { className: 'stop-list' }, stopRows), add]));
  }
  const fonts = [
    option('minecraft:default', '默认'), option('minecraft:uniform', '统一字体'),
    option('minecraft:alt', '附魔台字母'), option('minecraft:illageralt', '灾厄村民字母')
  ];
  const fontButtons = fonts.map((entry) => mkButton(entry.label, () => {
    set(path + '.font', entry.id);
    font.value = entry.id;
    update();
  }, 'button secondary', heading + '使用' + entry.label));
  const fontNote = element('span', { className: 'field-note', textContent: '字体的最终效果以游戏和资源包为准。' });
  rows.push(
    field('字体资源 ID', font),
    element('div', { className: 'inline-actions font-buttons' }, fontButtons),
    fontNote,
    element('div', { className: 'format-options' },
    formats.map(([key, label]) => switchFor(label, path + '.' + key, data[key]))));
  return element('div', { className: 'text-editor' }, rows);
}

function renderTextEditors() {
  if (!state.name || typeof state.name !== 'object') state.name = emptyText();
  byId('name-editor').replaceChildren(textEditor('name', '物品名称'));
  const lore = state.lore.map((_, index) => textEditor('lore.' + index, '第 ' + (index + 1) + ' 行', index));
  byId('lore-list').replaceChildren(...(lore.length ? lore : [emptyMessage('暂无备注。可以添加多行。')]));
}

function renderRaw() {
  const rows = state.raw.map((entry, index) => {
    const path = 'raw.' + index;
    const id = inputFor(entry.id, path + '.id', { spellcheck: false, placeholder: '例如 minecraft:glider' });
    const txt = textareaFor(path + '.value', '{key:"value"}');
    txt.className = 'mono';
    const treeButton = mkButton('树形编辑', () => openTree(path + '.value'));
    txt.disabled = treeButton.disabled = Boolean(entry.remove);
    const existing = catalog.componentById.get(fullId(entry.id));
    const note = element('span', { className: 'field-note', id: 'raw-note-' + index, textContent: existing?.description || '' });
    return element('div', { className: 'row raw-row' }, [
      element('div', { className: 'row-top' }, [
        element('strong', { textContent: '组件 ' + (index + 1) }),
        removeButton('raw', index, '移除此组件行')
      ]),
      catalogField('组件资源 ID', id, 'components'),
      switchFor('从物品移除此组件', path + '.remove', entry.remove),
      element('div', { className: 'raw-value' }, [field('组件值 · SNBT', txt), note, treeButton])
    ]);
  });
  byId('raw-list').replaceChildren(...(rows.length ? rows : [emptyMessage('暂无额外组件。可以从目录插入一个示例。')]));
  syncBaseInputs();
}

function renderHidden() {
  byId('hidden-list').replaceChildren(...state.hideComponents.map((id, index) => mkButton(
    id + ' ×',
    () => {
      state.hideComponents.splice(index, 1);
      renderHidden();
      update();
    },
    'chip mono',
    '停止隐藏 ' + id
  )));
}

function renderEditors() {
  syncBaseInputs();
  renderEnchantments();
  renderAttributes();
  renderTextEditors();
  renderRaw();
  renderHidden();
}

function renderSegments(segments) {
  return (segments || []).map((segment) => {
    const span = element('span', { textContent: segment.text });
    const color = colorCss(segment.color);
    if (color) span.style.color = color;
    if (segment.bold) span.style.fontWeight = '750';
    if (segment.italic) span.style.fontStyle = 'italic';
    const decoration = [segment.underlined ? 'underline' : '', segment.strikethrough ? 'line-through' : ''].filter(Boolean);
    if (decoration.length) span.style.textDecoration = decoration.join(' ');
    if (segment.obfuscated) span.classList.add('tooltip-obfuscated');
    if (segment.font === 'minecraft:uniform') span.style.fontFamily = 'var(--mono)';
    return span;
  });
}

function tooltipLine(text, classes) {
  return element('div', { className: 'tooltip-row ' + classes, textContent: text });
}

const fallbackHost = byId('item-preview-fallback');
const liveHost = byId('item-preview-live');
const fallbackPreview = createItemIconFallback(fallbackHost);
const livePreview = createVanillaRenderer(liveHost);
const visualSelect = byId('item-preview-state');
const glintSelect = byId('item-preview-glint');
const visualStatus = byId('item-preview-status');
let visualOptionsKey = '';
let visualRequestKey = '';
let visualTicket = 0;

function renderItemIcon(item) {
  const existing = makeItemPreview(state.version, item, result.entries, state.count, visualSelect.value, previewDefaults);
  const optionsKey = [state.version, existing.context.modelId, existing.options.length].join('/');
  const selectionChanged = optionsKey !== visualOptionsKey;
  const { options, choice, context } = selectionChanged
    ? makeItemPreview(state.version, item, result.entries, state.count, 'default', previewDefaults)
    : existing;
  if (selectionChanged) {
    visualOptionsKey = optionsKey;
    setSelectOptions(visualSelect, options, choice.id);
    byId('item-preview-state-field').hidden = options.length < 2;
  }

  const override = context.components['minecraft:enchantment_glint_override'];
  glintSelect.value = override === undefined ? '' : (override === true || override === 1) ? 'true' : 'false';
  glintSelect.disabled = !item || item === 'minecraft:air';

  const key = JSON.stringify(context);
  if (key === visualRequestKey) return;
  visualRequestKey = key;
  const ticket = ++visualTicket;
  const visualIsEmpty = !item || item === 'minecraft:air';
  const knownModel = catalog.itemById.has(context.modelId) || Boolean(context.variantIcon);
  const customVisual = context.modelId !== item || Object.keys(context.components).some(id =>
    [
      'trim', 'dyed_color', 'potion_contents', 'firework_explosion', 'base_color', 'banner_patterns',
      'profile', 'pot_decorations', 'block_state', 'charged_projectiles', 'bundle_contents', 'custom_model_data'
    ].includes(id.replace(/^minecraft:/, ''))
  );
  const useLive = !visualIsEmpty && (choice.id !== 'default' || customVisual || context.glint
    || context.damage > 0 || context.count > 1 && context.count < 100);
  const removedModel = context.removed.includes('minecraft:item_model');
  const requiresCustomPack = !visualIsEmpty && !context.modelId.startsWith('minecraft:');

  fallbackHost.hidden = false;
  liveHost.hidden = true;
  byId('item-preview-durability').hidden = !(context.damage > 0 && context.maxDamage > 0);
  if (context.maxDamage > 0) {
    const fraction = Math.min(1, Math.max(0, 1 - context.damage / context.maxDamage));
    byId('item-preview-durability').style.setProperty('--durability-width', Math.round(fraction * 13) / 13 * 100 + '%');
    byId('item-preview-durability').style.setProperty('--durability-color', 'hsl(' + 120 * fraction + 'deg 100% 50%)');
  }
  visualStatus.textContent = '';
  if (visualIsEmpty || removedModel || requiresCustomPack) {
    fallbackPreview.hide();
    livePreview.hide();
    byId('item-preview-durability').hidden = true;
    if (removedModel) visualStatus.textContent = '物品模型组件已移除。';
    else if (requiresCustomPack) visualStatus.textContent = '这个模型需要安装相应的模组或资源包。';
    return;
  }

  const fallbackTask = fallbackPreview.render({
    ...context,
    knownModel,
    modelId: knownModel ? context.modelId : item
  });
  // Prefer the original 2D sprite for a resolved flat state or layered trim/dye.
  // Some WebGL item model renderers omit the atlas palette or special overlay.
  const iconPlan = fallbackLayers({ ...context, modelId: knownModel ? context.modelId : item, knownModel });
  const preferIcon = context.displayContext === 'gui'
    && Boolean(context.variantIcon || iconPlan?.reveal.length || iconPlan?.base[0]?.tint);
  if (!useLive || preferIcon) livePreview.hide();
  const liveTask = !useLive ? Promise.resolve(false)
    : preferIcon ? fallbackTask.then(visible => visible ? false : livePreview.render(context))
    : livePreview.render(context);
  void Promise.all([fallbackTask, liveTask]).then(([iconVisible, liveVisible]) => {
    if (ticket !== visualTicket) return;
    if (liveVisible) {
      liveHost.hidden = false;
      fallbackHost.hidden = true;
      byId('item-preview-durability').hidden = true;
      return;
    }
    if (choice.id !== 'default' && !context.variantIcon && !context.components['minecraft:charged_projectiles']?.length && iconVisible) {
      visualStatus.textContent = '当前浏览器未能绘制此状态，已显示原版物品图标。';
    } else if (!iconVisible) {
      visualStatus.textContent = '暂时无法加载这个物品的原版材质。';
    }
  }).catch(() => {
    if (ticket === visualTicket) visualStatus.textContent = '暂时无法加载这个物品的原版材质。';
  });
}

liveHost.addEventListener('vanilla-preview-unavailable', () => {
  liveHost.hidden = true;
  fallbackHost.hidden = false;
});
visualSelect.addEventListener('change', renderPreview);
glintSelect.addEventListener('change', () => {
  const id = 'minecraft:enchantment_glint_override';
  const value = glintSelect.value;
  const index = state.raw.findIndex(entry => fullId(entry.id?.replace(/^!/, '')) === id);
  if (index !== -1) state.raw.splice(index, 1);
  if (value) state.raw.push({ id, value, remove: false });
  renderRaw();
  update();
});

function renderPreview() {
  const item = fullId(state.item);
  const name = labelFor(catalog.itemById, item, '未选择物品');
  byId('item-label').textContent = catalog.itemById.get(item)?.label || '';
  byId('preview-edition').textContent = 'JAVA ' + state.version;
  byId('preview-item-id').textContent = item || '未选择物品';
  byId('preview-count').textContent = '数量 ' + (state.count || 1);
  renderItemIcon(item);
  const custom = result.preview?.name || [];
  const title = element('div', { className: 'item-name' }, custom.length ? renderSegments(custom) : [name]);
  const tooltip = [title];
  if (state.hideTooltip) {
    tooltip.push(tooltipLine('物品提示已隐藏', 'tooltip-info'));
  } else {
    const hidden = new Set(state.hideComponents.map(fullId));
    if (!hidden.has('minecraft:enchantments')) {
      state.enchantments.filter((entry) => entry.id).forEach((entry) => {
        tooltip.push(tooltipLine(labelFor(catalog.enchantmentById, entry.id) + ' ' + entry.level, 'tooltip-enchantment'));
      });
    }
    if (state.unbreakable && !hidden.has('minecraft:unbreakable')) tooltip.push(tooltipLine('无法破坏', 'tooltip-info'));
    if (state.trim?.pattern && !hidden.has('minecraft:trim')) {
      const pattern = catalog.patterns.find((entry) => entry.id === fullId(state.trim.pattern));
      const material = catalog.materials.find((entry) => entry.id === fullId(state.trim.material));
      tooltip.push(tooltipLine('纹饰 · ' + (pattern?.label || friendlyId(state.trim.pattern)) + ' / ' + (material?.label || friendlyId(state.trim.material)), 'tooltip-info'));
    }
    if (!hidden.has('minecraft:attribute_modifiers')) {
      for (const entry of state.attributes.filter((modifier) => modifier.attribute && modifier.amount !== '')) {
        const prefix = Number(entry.amount) >= 0 ? '+' : '';
        const amount = entry.operation === 'add_value' ? entry.amount : Number(entry.amount) * 100 + '%';
        tooltip.push(tooltipLine(prefix + amount + ' ' + labelFor(catalog.attributeById, entry.attribute), 'tooltip-stat'));
      }
    }
    if (!hidden.has('minecraft:lore')) {
      for (const line of result.preview?.lore || []) {
        tooltip.push(element('div', { className: 'tooltip-row tooltip-lore' + (line.length ? '' : ' tooltip-blank') }, renderSegments(line)));
      }
    }
  }
  byId('item-tooltip').replaceChildren(...tooltip);
}

function renderResult() {
  result = generateCommand(state);
  const output = byId('command-output');
  output.textContent = result.command || '请修正下列问题以生成指令。';
  const count = result.command ? result.command.length : 0;
  byId('command-length').textContent = count ? count + ' 字符' : '';
  const components = result.entries?.length ?? 0;
  byId('entry-count').textContent = components + ' 个组件';
  byId('copy-button').disabled = !result.command;
  byId('download-button').disabled = !result.functionLine;
  const messages = [
    ...(result.errors || []).map((message) => ['error', message]),
    ...(result.warnings || []).map((message) => ['warning', message])
  ];
  byId('issues').replaceChildren(...messages.map(([kind, message]) => element('p', {
    className: 'issue ' + kind, textContent: message
  })));
  renderPreview();
}

function update() {
  renderResult();
  clearTimeout(storageTimer);
  storageTimer = setTimeout(saveState, 180);
}

function replaceState(next) {
  const previous = state.version;
  state = next;
  if (state.version !== previous) refreshCatalogs();
  renderEditors();
  update();
}

function addRow(collection) {
  const settings = collection === 'lore' ? emptyText() : clone(stack[collection]);
  state[collection].push(settings);
  const index = state[collection].length - 1;
  const rerender = { enchantments: renderEnchantments, attributes: renderAttributes, lore: renderTextEditors, raw: renderRaw }[collection];
  rerender();
  update();
  const property = collection === 'attributes' ? 'attribute' : collection === 'lore' ? 'text' : 'id';
  stateInput(collection + '.' + index + '.' + property)?.focus();
}

function infoStatus(message) {
  clearTimeout(noticeTimer);
  byId('action-status').textContent = message;
  noticeTimer = setTimeout(() => { byId('action-status').textContent = ''; }, 4200);
}

async function copyCommand() {
  if (!result.command) return;
  try {
    await navigator.clipboard.writeText(result.command);
    infoStatus('已复制指令。');
  } catch {
    const range = document.createRange();
    range.selectNodeContents(byId('command-output'));
    const selection = window.getSelection();
    selection.removeAllRanges();
    selection.addRange(range);
    infoStatus('已选中指令，请按 Ctrl+C 或 ⌘C 复制。');
  }
}

function downloadCommand() {
  if (!result.functionLine) return;
  const blob = new Blob([result.functionLine + '\n'], { type: 'text/plain;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const anchor = element('a', { href: url, download: 'give-' + (friendlyId(state.item).replace(/\W+/g, '-') || 'item') + '.mcfunction' });
  document.body.append(anchor);
  anchor.click();
  anchor.remove();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
  infoStatus('已下载函数文件。');
}

const presets = {
  sword: { item: 'netherite_sword', name: '锋利 X · 下界合金剑', enchantments: [['sharpness', 10], ['looting', 3], ['sweeping_edge', 3]] },
  pickaxe: { item: 'netherite_pickaxe', name: '效率 X · 下界合金镐', enchantments: [['efficiency', 10], ['fortune', 3]] },
  chestplate: { item: 'netherite_chestplate', name: '幽静 · 钻石纹饰胸甲', enchantments: [['protection', 4], ['thorns', 3], ['unbreaking', 3], ['mending', 1]], trim: { pattern: 'minecraft:silence', material: 'minecraft:diamond' } },
  mace: { item: 'mace', name: '风爆 III · 重锤', enchantments: [['density', 5], ['wind_burst', 3]] }
};

function applyPreset(key) {
  const preset = presets[key];
  const next = initialState();
  next.version = state.version;
  next.target = state.target;
  next.item = 'minecraft:' + preset.item;
  next.count = 1;
  next.name = {
    ...emptyText(preset.name),
    text: preset.name,
    color: '#e7ceff',
    mode: 'gradient',
    stops: key === 'chestplate' ? ['#d7faff', '#5dc9ed'] : ['#f8c993', '#9af5dc'],
    gradientSpace: 'rgb',
    bold: true,
    italic: false
  };
  next.lore = [];
  next.enchantments = preset.enchantments.map(([id, level]) => ({ id: 'minecraft:' + id, level }));
  next.attributes = [];
  next.unbreakable = true;
  next.trim = preset.trim ? clone(preset.trim) : null;
  replaceState(next);
  infoStatus('已应用「' + preset.name + '」。');
}

function catalogThumbnail(id) {
  const slot = element('span', { className: 'catalog-thumbnail' });
  slot.setAttribute('aria-hidden', 'true');
  const src = vanillaInventoryIcon(state.version, id);
  if (src) {
    const icon = element('img', { alt: '', width: 32, height: 32, loading: 'lazy', decoding: 'async', draggable: false });
    icon.addEventListener('error', () => icon.remove(), { once: true });
    icon.src = src;
    slot.append(icon);
  }
  return slot;
}

function renderCatalog() {
  const query = byId('catalog-search').value.trim().toLowerCase();
  const source = catalog[dialogType];
  const matches = query ? source.filter((entry) =>
    [entry.id, entry.label, entry.category, entry.description].filter(Boolean)
      .some((text) => String(text).toLowerCase().includes(query))
  ) : source;
  byId('catalog-count').textContent = matches.length
    ? '共 ' + matches.length + ' 项，显示前 ' + Math.min(dialogCount, matches.length) + ' 项。'
    : dialogType === 'targets' ? '没有找到对应目标。可以关闭目录并直接输入玩家名。'
      : '没有找到对应结果。可以关闭目录并手动输入资源 ID。';
  const rows = matches.slice(0, dialogCount).map((entry) => {
    const content = [
      element('strong', {}, [
        element('span', { textContent: entry.label }),
        element('code', { textContent: entry.id })
      ])
    ];
    if (entry.description) content.push(element('span', { className: 'helper', textContent: entry.description }));
    if (dialogType === 'components' && typeof entry.sample === 'string') {
      const example = entry.sample.length > 170 ? entry.sample.slice(0, 169) + '…' : entry.sample;
      content.push(element('span', { className: 'helper mono', textContent: '示例 ' + example }));
      if (entry.sampleItem) {
        content.push(element('span', { className: 'helper', textContent: '示例物品 · ' + labelFor(catalog.itemById, entry.sampleItem) }));
      }
    }
    const button = mkButton('', () => applyCatalogEntry(entry), 'catalog-item', entry.label + ' ' + entry.id);
    if (dialogType === 'components' && entry.commandSupported === false) {
      content.push(element('span', { className: 'helper', textContent: '游戏内部组件，不能通过 /give 写入。' }));
      button.disabled = true;
    }
    if (dialogPick?.selected === entry.id) button.setAttribute('aria-current', 'true');
    if (dialogType === 'items') {
      button.classList.add('catalog-item-with-thumbnail');
      button.append(catalogThumbnail(entry.id), element('span', { className: 'catalog-item-text' }, content));
    } else {
      button.append(...content);
    }
    return button;
  });
  byId('catalog-results').replaceChildren(...rows);
  byId('catalog-more').hidden = matches.length <= dialogCount;
}

function openCatalog(type, pick = null) {
  dialogType = type;
  dialogPick = pick;
  dialogCount = 36;
  dialogRestore = document.activeElement;
  const labels = {
    items: ['物品目录', '例如 重锤 或 minecraft:mace'],
    targets: ['选择接收者', '例如 最近的玩家 或 @p'],
    enchantments: ['附魔目录 · 选择以添加', '例如 锋利 或 minecraft:sharpness'],
    attributes: ['属性目录 · 选择以添加', '例如 攻击速度 或 minecraft:attack_speed'],
    components: ['组件目录 · 选择以插入', '例如 无法破坏 或 minecraft:unbreakable']
  };
  const [title, placeholder] = labels[type];
  byId('catalog-title').textContent = pick?.title || title;
  byId('catalog-search').placeholder = placeholder;
  byId('catalog-search').value = '';
  renderCatalog();
  catalogDialog.showModal();
  byId('catalog-search').focus();
}

function applyCatalogEntry(entry) {
  catalogDialog.close();
  if (dialogPick) {
    dialogPick.apply(entry);
    return;
  }
  if (dialogType === 'items') {
    state.item = entry.id;
    syncBaseInputs();
    byId('item').focus();
  } else if (dialogType === 'enchantments') {
    let index = state.enchantments.findIndex((row) => fullId(row.id) === entry.id);
    if (index === -1) {
      state.enchantments.push({ id: entry.id, level: entry.maxLevel || 1 });
      index = state.enchantments.length - 1;
    }
    renderEnchantments();
    stateInput('enchantments.' + index + '.level')?.focus();
  } else if (dialogType === 'attributes') {
    const index = state.attributes.length;
    state.attributes.push({ ...stack.attributes, attribute: entry.id });
    renderAttributes();
    stateInput('attributes.' + index + '.amount')?.focus();
  } else {
    let index = state.raw.findIndex((row) => fullId(row.id) === entry.id);
    if (index === -1) {
      state.raw.push({ id: entry.id, value: entry.sample ?? '', remove: false });
      index = state.raw.length - 1;
    }
    renderRaw();
    stateInput('raw.' + index + '.value')?.focus();
  }
  update();
}

function defaultNode(type) {
  if (treeLists.has(type)) return { type, value: [] };
  const value = type === 'boolean' ? true : type === 'string' ? '' : type === 'raw' ? '{}' : '0';
  return { type, value };
}

function renderTreePreview() {
  const preview = byId('tree-preview');
  const issue = byId('tree-error');
  try {
    const snbt = serializeSnbt(tree);
    if (treePath === 'customData' && !snbt.startsWith('{')) throw new Error('自定义数据的根类型需要是复合标签。');
    preview.value = snbt;
    issue.textContent = '';
    byId('apply-tree').disabled = false;
  } catch (error) {
    preview.value = '';
    issue.textContent = error.message;
    byId('apply-tree').disabled = true;
  }
}

function mutateTree(mutator) {
  mutator();
  renderTree();
}

function treeInput(value, onInput, properties = {}) {
  const input = element('input', { type: 'text', value, spellcheck: false, ...properties });
  input.addEventListener('input', () => {
    onInput(input.value);
    renderTreePreview();
  });
  return input;
}

function treeNode(node, { key, setKey, remove, ordinal } = {}) {
  const root = !remove;
  const type = choose(treeTypes, node.type);
  type.addEventListener('change', () => mutateTree(() => Object.assign(node, defaultNode(type.value))));
  const heading = [];
  if (setKey) heading.push(field('字段名', treeInput(key, setKey, { placeholder: '例如 quality' })));
  else if (!root) heading.push(element('span', { className: 'helper', textContent: '项目 ' + ordinal }));
  heading.push(field('数据类型', type));
  if (remove) heading.push(mkButton('移除', () => mutateTree(remove), 'icon-button remove', '移除这个字段或值'));
  const contents = [element('div', { className: 'tree-header' + (root ? ' root' : '') }, heading)];
  if (treeLists.has(node.type)) {
    const children = node.value.map((entry, index) => {
      const discard = () => node.value.splice(index, 1);
      if (node.type === 'compound') return treeNode(entry.node, { key: entry.key, setKey: (key) => { entry.key = key; }, remove: discard });
      if (node.type === 'list') return treeNode(entry, { ordinal: index + 1, remove: discard });
      return element('div', { className: 'joint' }, [
        field('整数 ' + (index + 1), treeInput(entry, (value) => { node.value[index] = value; })),
        mkButton('移除', () => mutateTree(discard), 'icon-button remove', '移除整数 ' + (index + 1))
      ]);
    });
    const add = mkButton(node.type === 'compound' ? '添加字段' : '添加值', () => mutateTree(() => {
      if (node.type === 'compound') {
        let index = node.value.length + 1;
        while (node.value.some((entry) => entry.key === 'field_' + index)) index++;
        node.value.push({ key: 'field_' + index, node: defaultNode('string') });
      } else if (node.type === 'list') node.value.push(defaultNode(node.value.at(-1)?.type || 'string'));
      else node.value.push('0');
    }));
    if (children.length) contents.push(element('div', { className: 'tree-children' }, children));
    contents.push(element('div', { className: 'tree-actions' }, [add]));
  } else if (node.type === 'boolean') {
    const value = choose([option('true', '是 · true'), option('false', '否 · false')], String(node.value));
    value.addEventListener('change', () => { node.value = value.value === 'true'; renderTreePreview(); });
    contents.push(field('字段值', value));
  } else if (node.type === 'raw') {
    const value = element('textarea', { value: node.value, className: 'mono', rows: 3, spellcheck: false });
    value.addEventListener('input', () => { node.value = value.value; renderTreePreview(); });
    contents.push(field('原始 SNBT', value));
  } else {
    contents.push(field('字段值', treeInput(node.value, (value) => { node.value = value; }, { placeholder: node.type === 'string' ? '填写文本' : '填写数值' })));
  }
  return element('div', { className: 'tree-node' }, contents);
}

function renderTree() {
  byId('tree-editor').replaceChildren(treeNode(tree));
  renderTreePreview();
}

function openTree(path) {
  treeRestore = document.activeElement;
  treePath = path;
  const current = get(path);
  if (current && typeof current === 'object') {
    tree = clone(current);
  } else {
    const value = String(current ?? '').trim();
    tree = value && value !== '{}' ? { type: 'raw', value } : defaultNode('compound');
    if (value) {
      try {
        tree = parseSnbtTree(value);
      } catch {
        // Keep unparsed text editable when the source SNBT needs repairs.
      }
    }
  }
  byId('tree-title').textContent = path === 'customData' ? '自定义数据 · SNBT 树形编辑' : '组件值 · SNBT 树形编辑';
  byId('apply-tree').textContent = path === 'customData' ? '应用到自定义数据' : '应用到组件';
  renderTree();
  treeDialog.showModal();
}

function applyTree() {
  try {
    serializeSnbt(tree);
  } catch (error) {
    byId('tree-error').textContent = error.message;
    return;
  }
  set(treePath, clone(tree));
  treeDialog.close();
  if (treePath === 'customData') syncBaseInputs();
  else renderRaw();
  update();
  stateInput(treePath)?.focus();
}

function updateTrim(input) {
  const pattern = input.dataset.special === 'trim-pattern' ? input.value : byId('trim-pattern').value;
  const material = input.dataset.special === 'trim-material' ? input.value : state.trim?.material || 'minecraft:diamond';
  state.trim = pattern ? { pattern, material } : null;
  syncBaseInputs();
  update();
}

function addHidden() {
  const input = byId('hidden-components');
  const id = fullId(input.value);
  if (!id || state.hideComponents.includes(id)) return;
  state.hideComponents.push(id);
  input.value = '';
  renderHidden();
  update();
}

function handleInput(event) {
  const input = event.target;
  if (input.dataset?.special) {
    if (event.type === 'change') updateTrim(input);
    return;
  }
  const path = input.dataset?.path;
  if (!path) return;
  const value = input.type === 'checkbox' ? input.checked : input.value;
  if (path === 'version' && value !== state.version) {
    state.version = value;
    refreshCatalogs();
    renderEditors();
  } else {
    set(path, value);
  }
  if (path.startsWith('enchantments.')) updateEnchantmentNotes();
  if (path.startsWith('attributes.')) updateAttributeNotes();
  if (path.endsWith('.mode')) {
    renderTextEditors();
    stateInput(path)?.focus();
  }
  if (path.startsWith('raw.') && path.endsWith('.remove')) {
    renderRaw();
    stateInput(path)?.focus();
  } else if (path.startsWith('raw.') && path.endsWith('.id')) {
    const index = path.split('.')[1];
    byId('raw-note-' + index).textContent = catalog.componentById.get(fullId(value))?.description || '';
  }
  const swatch = input.closest('.color-pair');
  if (swatch) {
    if (input.dataset.picker) swatch.querySelector('input[type=text]').value = value;
    else if (colorCss(value)) swatch.querySelector('input[type=color]').value = colorCss(value);
  }
  update();
}

setSelectOptions(byId('version'), versions.map((version) => option(version, 'Java ' + version)), state.version);
refreshCatalogs();
renderEditors();
renderResult();

document.addEventListener('input', (event) => {
  if (event.target.tagName !== 'SELECT' && event.target.type !== 'checkbox') handleInput(event);
});
document.addEventListener('change', (event) => {
  if (event.target.tagName === 'SELECT' || event.target.type === 'checkbox') handleInput(event);
});
document.querySelectorAll('[data-add]').forEach((button) => button.addEventListener('click', () => addRow(button.dataset.add)));
document.querySelectorAll('[data-preset]').forEach((button) => button.addEventListener('click', () => applyPreset(button.dataset.preset)));
document.querySelectorAll('[data-tree]').forEach((button) => button.addEventListener('click', () => openTree(button.dataset.tree)));

byId('browse-items').addEventListener('click', () => openCatalog('items'));
byId('browse-targets').addEventListener('click', () => pickForInput(byId('target'), 'targets', '选择接收者'));
byId('browse-hidden-components').addEventListener('click', () => openCatalog('components', {
  title: '选择要隐藏的组件',
  apply: (entry) => {
    byId('hidden-components').value = entry.id;
    addHidden();
    byId('hidden-components').focus();
  }
}));
byId('browse-enchantments').addEventListener('click', () => openCatalog('enchantments'));
byId('browse-attributes').addEventListener('click', () => openCatalog('attributes'));
byId('browse-components').addEventListener('click', () => openCatalog('components'));
byId('catalog-search').addEventListener('input', () => { dialogCount = 36; renderCatalog(); });
byId('catalog-search').addEventListener('keydown', (event) => {
  if (event.key !== 'ArrowDown' && event.key !== 'Enter') return;
  const choices = byId('catalog-results').querySelectorAll('button:not(:disabled)');
  if (!choices.length || (event.key === 'Enter' && choices.length !== 1)) return;
  event.preventDefault();
  if (event.key === 'Enter') choices[0].click();
  else choices[0].focus();
});
byId('catalog-more').addEventListener('click', () => { dialogCount += 36; renderCatalog(); });
catalogDialog.addEventListener('close', () => {
  if (!document.activeElement || document.activeElement === document.body) dialogRestore?.focus();
});
treeDialog.addEventListener('close', () => {
  if (!document.activeElement || document.activeElement === document.body) treeRestore?.focus();
});
byId('apply-tree').addEventListener('click', applyTree);
byId('add-hidden-component').addEventListener('click', addHidden);
byId('hidden-components').addEventListener('keydown', (event) => {
  if (event.key === 'Enter') { event.preventDefault(); addHidden(); }
});
byId('copy-button').addEventListener('click', copyCommand);
byId('download-button').addEventListener('click', downloadCommand);
const resetDialog = byId('reset-dialog');
document.querySelectorAll('[data-reset-editor]').forEach((button) => {
  button.addEventListener('click', () => resetDialog.showModal());
});
byId('reset-form').addEventListener('submit', (event) => {
  if (event.submitter?.value !== 'reset') return;
  visualSelect.value = 'default';
  byId('hidden-components').value = '';
  replaceState({ ...initialState(), version: state.version });
  saveState();
  infoStatus('已重置编辑内容。');
});
byId('guide-button').addEventListener('click', () => {
  byId('guide').open = true;
  byId('guide').querySelector('summary').focus({ preventScroll: true });
  byId('guide').scrollIntoView({ block: 'center' });
});
document.querySelectorAll('.section-nav a').forEach((link) => link.addEventListener('click', () => {
  const section = document.querySelector(link.hash);
  if (section instanceof HTMLDetailsElement) section.open = true;
}));
window.addEventListener('pagehide', saveState);
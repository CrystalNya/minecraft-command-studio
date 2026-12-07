import { componentsFor } from './catalog.mjs';

/**
 * Java Edition item components and SNBT. Browser-native; no network calls.
 * Modern item names and enchantment maps use their direct SNBT forms.
 */

export const supportedVersions = Object.freeze(['26.2', '26.3']);
const ID = /^(?:[a-z0-9_.-]+:)?[a-z0-9_./-]+$/;
const USERNAME = /^[A-Za-z0-9_]{1,16}$/;
const UUID = /^[\da-f]{8}(?:-[\da-f]{4}){3}-[\da-f]{12}$/i;
const INTEGER = /^-?\d+$/;
const DECIMAL = /^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i;
const SIMPLE_KEY = /^[a-z_][a-z0-9_.+-]*$/i;
const HEX = /^#?[a-f\d]{6}$/i;
const COLOR_NAMES = new Map(Object.entries({
  black: '#000000', dark_blue: '#0000aa', dark_green: '#00aa00', dark_aqua: '#00aaaa',
  dark_red: '#aa0000', dark_purple: '#aa00aa', gold: '#ffaa00', gray: '#aaaaaa',
  dark_gray: '#555555', blue: '#5555ff', green: '#55ff55', aqua: '#55ffff',
  red: '#ff5555', light_purple: '#ff55ff', yellow: '#ffff55', white: '#ffffff',
}));
const STYLES = ['bold', 'italic', 'underlined', 'strikethrough', 'obfuscated'];
const OPERATIONS = new Set(['add_value', 'add_multiplied_base', 'add_multiplied_total']);
const SLOTS = new Set(['any', 'hand', 'mainhand', 'offhand', 'armor', 'head', 'chest', 'legs', 'feet', 'body', 'saddle']);
const RARITIES = new Set(['common', 'uncommon', 'rare', 'epic']);
const NBT_INT = {
  byte: { min: -128n, max: 127n, suffix: 'b' },
  short: { min: -32768n, max: 32767n, suffix: 's' },
  int: { min: -2147483648n, max: 2147483647n, suffix: '' },
  long: { min: -9223372036854775808n, max: 9223372036854775807n, suffix: 'L' },
};
const MAX_NBT_DEPTH = 512;
const graphemeSegmenter = typeof Intl.Segmenter === 'function'
  ? new Intl.Segmenter(undefined, { granularity: 'grapheme' })
  : null;

export function emptyText(text = '') {
  return {
    text, color: '#ffffff', mode: 'solid', stops: ['#39e8b5', '#ad84ff'], gradientSpace: 'rgb',
    font: '', bold: false, italic: false, underlined: false, strikethrough: false, obfuscated: false,
  };
}

export function initialState() {
  return {
    version: '26.3', target: '@s', item: 'minecraft:netherite_sword', count: 1,
    name: emptyText(), lore: [], enchantments: [], attributes: [], unbreakable: false,
    damage: '', maxDamage: '', maxStackSize: '', repairCost: '', rarity: '', trim: null,
    hideTooltip: false, hideComponents: [], customModel: '', customData: '', raw: [],
  };
}

function namespaced(value) {
  return value.includes(':') ? value : 'minecraft:' + value;
}

function requireId(value, label) {
  const id = String(value ?? '').trim();
  if (!ID.test(id)) throw new Error(label + '请填写有效 ID，例如 minecraft:sharpness。');
  return namespaced(id);
}

function quoteSnbt(text) {
  // Escape characters disallowed in in-game chat without changing the decoded text.
  return JSON.stringify(String(text)).replace(/[\u007f§\u2028\u2029]/g,
    char => '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0'));
}

function keySnbt(key) {
  return SIMPLE_KEY.test(key) ? key : quoteSnbt(key);
}

function record(fields) {
  return '{' + fields.map(([key, value]) => keySnbt(key) + ':' + value).join(',') + '}';
}

function list(items) {
  return '[' + items.join(',') + ']';
}

function signedInteger(value, type) {
  const table = NBT_INT[type];
  if (typeof value === 'number' && !Number.isSafeInteger(value)) {
    throw new Error('超过安全整数范围的值需要用字符串输入。');
  }
  const input = String(value ?? '').trim();
  if (!INTEGER.test(input)) throw new Error(type + ' 需要一个整数。');
  const integer = BigInt(input);
  if (integer < table.min || integer > table.max) {
    throw new Error(type + ' 的范围是 ' + table.min + ' 到 ' + table.max + '。');
  }
  return String(integer) + table.suffix;
}

function decimal(value, label) {
  const input = String(value ?? '').trim();
  const number = Number(input);
  if (!DECIMAL.test(input) || !Number.isFinite(number)) throw new Error(label + '需要一个有限数字。');
  return number;
}

/**
 * Read a single SNBT value. The normalized string retains input value types.
 * The optional tree translates common values to editable nodes and preserves
 * rarer syntax as raw nodes.
 */
function readSnbt(raw, withTree) {
  if (typeof raw !== 'string' || !raw.trim()) throw new Error('SNBT 值不能为空。');
  let cursor = 0;
  const next = () => raw[cursor];
  const whitespace = () => {
    while (cursor < raw.length && /\s/.test(next())) cursor++;
  };
  const fail = message => {
    throw new Error(message + '（第 ' + (cursor + 1) + ' 个字符）');
  };
  const take = expected => {
    whitespace();
    if (next() !== expected) fail('缺少 ' + expected);
    cursor++;
  };
  const emit = (text, type = 'raw', value = text) => withTree ? { text, node: { type, value } } : { text };

  function quoted() {
    const delimiter = raw[cursor++];
    let result = delimiter;
    while (cursor < raw.length) {
      const char = raw[cursor++];
      if (char === delimiter) return result + char;
      if (char !== '\\') {
        result += /[\u0000-\u001f\u007f§\u2028\u2029]/.test(char)
          ? '\\u' + char.charCodeAt(0).toString(16).padStart(4, '0') : char;
        continue;
      }
      if (cursor >= raw.length) fail('引号内的转义未结束');
      const escape = raw[cursor++];
      result += '\\' + escape;
      if ('"\'\\bstnfr'.includes(escape)) continue;
      if ('xuU'.includes(escape)) {
        const units = { x: 2, u: 4, U: 8 }[escape];
        const digits = raw.slice(cursor, cursor + units);
        if (digits.length !== units || !/^[\da-f]+$/i.test(digits)) fail('Unicode 转义的十六进制数字不完整');
        result += digits;
        cursor += units;
      } else if (escape === 'N') {
        if (next() !== '{') fail('命名 Unicode 转义需要 {名称}');
        const end = raw.indexOf('}', cursor + 1);
        if (end < 0 || end === cursor + 1 || /[\r\n]/.test(raw.slice(cursor, end))) fail('命名 Unicode 转义未结束');
        result += raw.slice(cursor, end + 1);
        cursor = end + 1;
      } else {
        fail('无法识别的转义序列');
      }
    }
    fail('字符串缺少结束引号');
  }

  function atom() {
    const start = cursor;
    while (cursor < raw.length && /[a-z0-9_.+-]/i.test(next())) cursor++;
    if (start === cursor) fail('缺少 SNBT 值');
    return raw.slice(start, cursor);
  }

  function enclosed(end, readEntry) {
    whitespace();
    const result = [];
    if (next() === end) {
      cursor++;
      return result;
    }
    for (;;) {
      result.push(readEntry());
      whitespace();
      if (next() === end) {
        cursor++;
        return result;
      }
      take(',');
      whitespace();
      if (next() === end) {
        cursor++;
        return result;
      }
    }
  }

  function value(depth) {
    if (depth > MAX_NBT_DEPTH) fail('SNBT 嵌套过深');
    whitespace();
    const char = next();
    if (char === '"' || char === "'") {
      const token = quoted();
      const text = withTree ? readQuotedText(token) : null;
      return text === null ? emit(token) : emit(token, 'string', text);
    }
    if (char === '{') {
      cursor++;
      const pairs = enclosed('}', () => {
        const token = next() === '"' || next() === "'" ? quoted() : atom();
        const quotedKey = token.startsWith('"') || token.startsWith("'");
        if (!quotedKey && !SIMPLE_KEY.test(token)) fail('复合标签的键需要引号');
        take(':');
        return { token, key: withTree && quotedKey ? readQuotedText(token) : token, child: value(depth + 1) };
      });
      const text = '{' + pairs.map(({ token, child }) => token + ':' + child.text).join(',') + '}';
      if (!withTree) return emit(text);
      const keys = pairs.map(pair => pair.key);
      if (keys.includes(null) || new Set(keys).size !== keys.length) return emit(text);
      return emit(text, 'compound', pairs.map(({ key, child }) => ({ key, node: child.node })));
    }
    if (char === '[') {
      cursor++;
      whitespace();
      if (next() && /[BIL]/.test(next())) {
        const start = cursor++;
        const prefix = raw[start];
        whitespace();
        if (next() === ';') {
          cursor++;
          const items = enclosed(']', () => {
            if (!next() || !/[+\-\d]/.test(next())) fail('类型化数组需要整数');
            return atom();
          });
          const text = '[' + prefix + ';' + items.join(',') + ']';
          if (!withTree) return emit(text);
          const integerType = { B: 'byte', I: 'int', L: 'long' }[prefix];
          const decimals = items.map(item => /^([+-]?(?:0|[1-9]\d*))([bBsSiIlL]?)$/.exec(item));
          if (decimals.some(match => !match)) return emit(text);
          const numbers = decimals.map(match => match[1].replace(/^\+/, ''));
          try {
            const widths = Object.keys(NBT_INT);
            decimals.forEach((match, index) => {
              const explicit = { b: 'byte', s: 'short', i: 'int', l: 'long' }[match[2].toLowerCase()];
              const type = explicit ?? integerType;
              if (widths.indexOf(type) > widths.indexOf(integerType)) throw new Error('数组元素类型过宽。');
              signedInteger(numbers[index], type);
            });
          } catch {
            return emit(text);
          }
          return emit(text, integerType + '_array', numbers);
        }
        cursor = start;
      }
      const children = enclosed(']', () => value(depth + 1));
      return emit(list(children.map(child => child.text)), 'list', withTree ? children.map(child => child.node) : []);
    }
    const token = atom();
    whitespace();
    if (next() !== '(') {
      if (!withTree) return emit(token);
      const tree = atomTree(token);
      return emit(token, tree.type, tree.value);
    }
    if (!['bool', 'uuid'].includes(token)) fail('未知的 SNBT 函数 ' + token);
    cursor++;
    const argument = value(depth + 1);
    take(')');
    return emit(token + '(' + argument.text + ')');
  }

  const result = value(0);
  whitespace();
  if (cursor !== raw.length) fail('值后面有多余内容');
  return result;
}

function readQuotedText(token) {
  let editable = true;
  const decoded = token.slice(1, -1).replace(
    /\\(?:([bstnfr'"\\])|x([\da-fA-F]{2})|u([\da-fA-F]{4})|U([\da-fA-F]{8})|N\{[^}]*\})/g,
    (original, escaped, shortHex, unicode, codepoint) => {
      if (escaped) return ({ b: '\b', s: ' ', t: '\t', n: '\n', f: '\f', r: '\r' })[escaped] ?? escaped;
      const hex = shortHex ?? unicode ?? codepoint;
      if (hex && Number.parseInt(hex, 16) <= 0x10ffff) return String.fromCodePoint(Number.parseInt(hex, 16));
      editable = false;
      return original;
    },
  );
  return editable ? decoded : null;
}

function atomTree(token) {
  if (token === 'true' || token === 'false') return { type: 'boolean', value: token === 'true' };
  const integer = /^([+-]?(?:0|[1-9]\d*))([bBsSiIlL]?)$/.exec(token);
  if (integer) {
    const type = ({ b: 'byte', s: 'short', i: 'int', l: 'long', '': 'int' })[integer[2].toLowerCase()];
    const value = integer[1].replace(/^\+/, '');
    try {
      signedInteger(value, type);
      return { type, value };
    } catch {
      return { type: 'raw', value: token };
    }
  }
  const suffix = token.slice(-1).toLowerCase();
  const number = suffix === 'f' || suffix === 'd' ? token.slice(0, -1) : token;
  if (DECIMAL.test(number) && Number.isFinite(Number(number))) {
    return { type: suffix === 'f' ? 'float' : 'double', value: number };
  }
  return { type: SIMPLE_KEY.test(token) ? 'string' : 'raw', value: token };
}

export function normalizeSnbt(raw) {
  return readSnbt(raw, false).text;
}

export function parseSnbtTree(raw) {
  return readSnbt(raw, true).node;
}


/** Serialize the editable typed tree used in the component and custom-data editors. */
export function serializeSnbt(node) {
  function encode(entry, depth) {
    if (!entry || typeof entry !== 'object') throw new Error('请选择 SNBT 数据类型。');
    if (depth > MAX_NBT_DEPTH) throw new Error('SNBT 嵌套过深。');
    const { type, value } = entry;
    if (type === 'compound') {
      if (!value || typeof value !== 'object') throw new Error('复合标签需要一组键值。');
      const children = Array.isArray(value)
        ? value.map(child => [String(child?.key ?? ''), child?.node])
        : Object.entries(value);
      const seen = new Set();
      return record(children.map(([key, child]) => {
        if (seen.has(key)) throw new Error('复合标签包含重复键：' + key);
        seen.add(key);
        return [key, encode(child, depth + 1)];
      }));
    }
    if (type === 'list') {
      if (!Array.isArray(value)) throw new Error('列表需要一组子标签。');
      return list(value.map(child => encode(child, depth + 1)));
    }
    if (['byte_array', 'int_array', 'long_array'].includes(type)) {
      if (!Array.isArray(value)) throw new Error('类型化数组需要一组整数。');
      const numberType = type.slice(0, -6);
      const prefix = { byte: 'B', int: 'I', long: 'L' }[numberType];
      return '[' + prefix + ';' + value.map(item => signedInteger(item, numberType)).join(',') + ']';
    }
    if (type === 'string') return quoteSnbt(value ?? '');
    if (type === 'raw') return normalizeSnbt(value);
    if (type === 'boolean') {
      if (value === true || value === 'true') return 'true';
      if (value === false || value === 'false') return 'false';
      throw new Error('布尔值必须是 true 或 false。');
    }
    if (Object.hasOwn(NBT_INT, type)) return signedInteger(value, type);
    if (type === 'float' || type === 'double') {
      const number = decimal(value, type + ' ');
      if (type === 'float' && !Number.isFinite(Math.fround(number))) throw new Error('数值超出 float 范围。');
      return (Object.is(number, -0) ? '-0' : String(number)) + (type === 'float' ? 'f' : 'd');
    }
    throw new Error('未知 SNBT 类型：' + type);
  }
  return encode(node, 0);
}

function colorHex(value) {
  const input = String(value ?? '').trim().toLowerCase();
  if (!input) return '';
  if (COLOR_NAMES.has(input)) return COLOR_NAMES.get(input);
  if (!HEX.test(input)) throw new Error('颜色须为 6 位十六进制或 Minecraft 颜色名。');
  return input.startsWith('#') ? input : '#' + input;
}

function hexToRgb(color) {
  return [1, 3, 5].map(index => Number.parseInt(color.slice(index, index + 2), 16));
}

function rgbToHex(rgb) {
  return '#' + rgb.map(channel => Math.round(channel).toString(16).padStart(2, '0')).join('');
}

function rgbToHsv(rgb) {
  const [r, g, b] = rgb.map(channel => channel / 255);
  const max = Math.max(r, g, b);
  const change = max - Math.min(r, g, b);
  let hue = 0;
  if (change) {
    if (max === r) hue = ((g - b) / change + 6) % 6;
    else if (max === g) hue = (b - r) / change + 2;
    else hue = (r - g) / change + 4;
  }
  return [hue / 6, max === 0 ? 0 : change / max, max];
}

function hsvToRgb([hue, saturation, value]) {
  const scaled = ((hue % 1) + 1) % 1 * 6;
  const chroma = value * saturation;
  const mid = chroma * (1 - Math.abs(scaled % 2 - 1));
  const base = value - chroma;
  const channels = [
    [chroma, mid, 0], [mid, chroma, 0], [0, chroma, mid],
    [0, mid, chroma], [mid, 0, chroma], [chroma, 0, mid],
  ];
  return channels[Math.floor(scaled)].map(channel => (channel + base) * 255);
}

function blend(left, right, factor, space) {
  if (factor <= 0) return left;
  if (factor >= 1) return right;
  const a = hexToRgb(left);
  const b = hexToRgb(right);
  const mix = (x, y) => x + (y - x) * factor;
  if (space !== 'hsv') return rgbToHex(a.map((channel, index) => mix(channel, b[index])));
  const [ah, as, av] = rgbToHsv(a);
  const [bh, bs, bv] = rgbToHsv(b);
  const firstHue = as ? ah : bh;
  const secondHue = bs ? bh : ah;
  const delta = ((secondHue - firstHue + 1.5) % 1) - 0.5;
  return rgbToHex(hsvToRgb([firstHue + delta * factor, mix(as, bs), mix(av, bv)]));
}

function styledText(style) {
  const input = String(style?.text ?? '');
  const color = colorHex(style?.color);
  const font = style?.font ? requireId(style.font, '字体') : '';
  const flags = Object.fromEntries(STYLES.map(key => [key, Boolean(style?.[key])]));
  const properties = [['italic', String(flags.italic)]];
  for (const key of STYLES) {
    if (key !== 'italic' && flags[key]) properties.push([key, 'true']);
  }
  if (font) properties.push(['font', quoteSnbt(font)]);
  const segment = (text, segmentColor) => ({ text, color: segmentColor, ...flags, font });
  if (style?.mode !== 'gradient' || !input) {
    return {
      value: record([['text', quoteSnbt(input)], ...properties, ...(color ? [['color', quoteSnbt(color)]] : [])]),
      preview: [segment(input, color)],
    };
  }
  if (!Array.isArray(style.stops) || style.stops.length < 2 || style.stops.some(stop => !stop)) {
    throw new Error('渐变至少需要两个颜色。');
  }
  const colors = style.stops.map(colorHex);
  const chars = graphemeSegmenter
    ? Array.from(graphemeSegmenter.segment(input), entry => entry.segment)
    : Array.from(input);
  const segments = [];
  for (let i = 0; i < chars.length; i++) {
    const point = chars.length === 1 ? 0 : i * (colors.length - 1) / (chars.length - 1);
    const stop = Math.min(Math.floor(point), colors.length - 2);
    const tint = blend(colors[stop], colors[stop + 1], point - stop, style.gradientSpace);
    if (segments.at(-1)?.color === tint) segments.at(-1).text += chars[i];
    else segments.push(segment(chars[i], tint));
  }
  const extra = segments.map(part => record([['text', quoteSnbt(part.text)], ['color', quoteSnbt(part.color)]]));
  return { value: record([['text', '""'], ...properties, ['extra', list(extra)]]), preview: segments };
}

function targetValue(input) {
  const target = String(input ?? '').trim();
  if (USERNAME.test(target) || UUID.test(target) || /^@[aenprs]$/.test(target)) return target;
  if (!/^@[aenprs]\[/.test(target) || !target.endsWith(']')) {
    throw new Error('目标请填玩家名、UUID 或选择器，例如 @s 或 @a。');
  }
  let quote = '';
  let escaped = false;
  const closers = [];
  for (let index = 2; index < target.length; index++) {
    const char = target[index];
    if (index > 2 && !closers.length) throw new Error('选择器结束后有多余内容。');
    if (/[\u0000-\u001f\u007f]/.test(char)) throw new Error('选择器不能包含换行或控制字符。');
    if (quote) {
      if (escaped) escaped = false;
      else if (char === '\\') escaped = true;
      else if (char === quote) quote = '';
    } else if (char === '"' || char === "'") quote = char;
    else if (char === '[' || char === '{' || char === '(') closers.push({ '[': ']', '{': '}', '(': ')' }[char]);
    else if (']})'.includes(char)) {
      if (closers.pop() !== char) throw new Error('目标选择器的括号不匹配。');
    } else if (!closers.length) throw new Error('选择器结束后有多余内容。');
  }
  if (quote || closers.length) throw new Error('目标选择器未完整关闭。');
  return target;
}

function boundedInt(value, min, max, label) {
  const input = String(value ?? '').trim();
  const number = Number(input);
  if (!INTEGER.test(input) || !Number.isSafeInteger(number) || number < min || number > max) {
    throw new Error(label + '必须是 ' + min + ' 到 ' + max + ' 的整数。');
  }
  return number;
}

function rawTag(value) {
  return typeof value === 'string' ? normalizeSnbt(value) : serializeSnbt(value);
}

function provided(value) {
  return value !== null && value !== undefined && String(value).trim() !== '';
}

export function generateCommand(state) {
  const config = { ...initialState(), ...state };
  const errors = [];
  const warnings = [];
  const components = new Map();
  const preview = { name: [], lore: [] };

  function tryRow(label, action) {
    try {
      return action();
    } catch (error) {
      errors.push(label + '：' + error.message);
      return null;
    }
  }

  function set(id, value, remove = false) {
    components.set(namespaced(id), { id: namespaced(id), value, remove });
  }

  if (!supportedVersions.includes(config.version)) errors.push('游戏版本请选择 Java 26.2 或 26.3。');
  const target = tryRow('玩家目标', () => targetValue(config.target));
  const item = tryRow('物品', () => requireId(config.item, '物品'));
  const count = tryRow('数量', () => boundedInt(config.count, 1, 9900, '数量'));

  if (String(config.name?.text ?? '')) {
    const name = tryRow('物品名称', () => styledText(config.name));
    if (name) {
      set('custom_name', name.value);
      preview.name = name.preview;
    }
  }

  if (config.lore.length) {
    if (config.lore.length > 256) errors.push('备注（Lore）最多 256 行。');
    const lore = config.lore.map((line, index) => tryRow('备注第 ' + (index + 1) + ' 行', () => styledText(line)));
    preview.lore = lore.map(entry => entry?.preview ?? []);
    if (lore.every(Boolean)) set('lore', list(lore.map(entry => entry.value)));
  }

  if (config.enchantments.length) {
    const enchantments = new Map();
    config.enchantments.forEach((entry, index) => tryRow('附魔第 ' + (index + 1) + ' 项', () => {
      const id = requireId(entry.id, '附魔');
      if (enchantments.has(id)) throw new Error('重复附魔 ' + id + '。');
      const level = boundedInt(entry.level, 1, 255, '附魔等级');
      enchantments.set(id, String(level));
    }));
    if (enchantments.size) {
      set(item === 'minecraft:enchanted_book' ? 'stored_enchantments' : 'enchantments', record([...enchantments]));
    }
  }

  if (config.attributes.length) {
    const modifiers = new Set();
    const attributes = config.attributes.map((entry, index) => tryRow('属性第 ' + (index + 1) + ' 项', () => {
      const type = requireId(entry.attribute, '属性');
      const modifierId = requireId(entry.id || 'itemforge:modifier_' + (index + 1), '修饰符');
      const amount = decimal(entry.amount, '数值');
      if (!OPERATIONS.has(entry.operation)) throw new Error('请选择计算方式。');
      if (!SLOTS.has(entry.slot)) throw new Error('请选择生效装备栏。');
      const key = type + '|' + modifierId;
      if (modifiers.has(key)) throw new Error('同一属性的修饰符 ID 重复。');
      modifiers.add(key);
      return record([
        ['id', quoteSnbt(modifierId)], ['type', quoteSnbt(type)], ['amount', String(amount)],
        ['operation', quoteSnbt(entry.operation)], ['slot', quoteSnbt(entry.slot)],
      ]);
    }));
    if (attributes.every(Boolean)) {
      set('attribute_modifiers', list(attributes));
      warnings.push('自定义属性列表会替换物品自带的修饰符，实际属性仍受游戏数值范围限制。');
    }
  }

  if (config.unbreakable) set('unbreakable', '{}');
  for (const [key, id, min, max, label] of [
    ['damage', 'damage', 0, 2147483647, '磨损'],
    ['maxDamage', 'max_damage', 1, 2147483647, '耐久上限'],
    ['maxStackSize', 'max_stack_size', 1, 99, '堆叠上限'],
    ['repairCost', 'repair_cost', 0, 2147483647, '修理惩罚'],
  ]) {
    if (provided(config[key])) tryRow(label, () => set(id, String(boundedInt(config[key], min, max, label))));
  }

  if (config.rarity) tryRow('稀有度', () => {
    if (!RARITIES.has(config.rarity)) throw new Error('请选择普通、罕见、稀有或史诗。');
    set('rarity', quoteSnbt(config.rarity));
  });

  if (config.trim) tryRow('盔甲纹饰', () => {
    const pattern = requireId(config.trim.pattern, '纹饰样式');
    const material = requireId(config.trim.material, '纹饰材质');
    set('trim', record([['pattern', quoteSnbt(pattern)], ['material', quoteSnbt(material)]]));
  });

  if (config.hideTooltip || config.hideComponents.length) tryRow('物品提示', () => {
    const hidden = [...new Set(config.hideComponents.map(id => requireId(id, '组件')))];
    const fields = [];
    if (config.hideTooltip) fields.push(['hide_tooltip', 'true']);
    if (hidden.length) fields.push(['hidden_components', list(hidden.map(quoteSnbt))]);
    set('tooltip_display', record(fields));
  });

  if (provided(config.customModel)) tryRow('模型 ID', () => set('item_model', quoteSnbt(requireId(config.customModel, '模型'))));
  if (provided(config.customData)) tryRow('自定义数据', () => {
    const value = rawTag(config.customData);
    if (!value.startsWith('{')) throw new Error('custom_data 的根必须是复合标签，例如 {cost:3}。');
    set('custom_data', value);
  });

  const rawIds = new Set();
  config.raw.forEach((entry, index) => tryRow('组件第 ' + (index + 1) + ' 项', () => {
    const originalId = String(entry.id ?? '').trim();
    const id = requireId(entry.remove ? originalId.replace(/^!/, '') : originalId, '组件');
    if (componentsFor(config.version).some(component => component.id === id && component.commandSupported === false)) {
      throw new Error(id + ' 是游戏内部临时组件，不能用 /give 设置或移除。');
    }
    if (rawIds.has(id)) throw new Error('重复编辑组件 ' + id + '。');
    rawIds.add(id);
    const value = entry.remove ? '' : rawTag(entry.value);
    if (components.has(id)) warnings.push('高级组件 ' + id + ' 已覆盖同名的可视化设置。');
    set(id, value, Boolean(entry.remove));
  }));

  const entries = [...components.values()];
  const stackSize = components.get('minecraft:max_stack_size');
  const maxDamage = components.get('minecraft:max_damage');
  if (stackSize && !stackSize.remove && maxDamage && !maxDamage.remove && Number(stackSize.value) > 1) {
    errors.push('设置耐久上限的物品不能同时把堆叠上限设置为大于 1。');
  }
  const explicitStackLimit = !stackSize?.remove && Number(stackSize?.value);
  if (explicitStackLimit && count > 100 * explicitStackLimit) {
    errors.push('按当前堆叠上限，这条指令一次最多发放 ' + (100 * explicitStackLimit) + ' 个。');
  } else if (!explicitStackLimit && count > 100) {
    warnings.push('给物品指令最多发放 100 组，实际组数取决于物品的堆叠上限。');
  }

  if (errors.length) return { command: '', functionLine: '', errors, warnings, entries, preview };
  const patches = entries.map(entry => entry.remove ? '!' + entry.id : entry.id + '=' + entry.value);
  const functionLine = 'give ' + target + ' ' + item + (patches.length ? list(patches) : '') + ' ' + count;
  const command = '/' + functionLine;
  if (functionLine.length > 2_000_000) {
    errors.push('这条指令超过 .mcfunction 的单行限制，请拆分内容。');
    return { command: '', functionLine: '', errors, warnings, entries, preview };
  }
  if (command.length > 32_500) {
    warnings.push('这条指令超过命令方块的字符限制，请下载 .mcfunction 文件。');
  } else if (command.length > 256) {
    warnings.push('这条指令超过聊天栏的 256 字符限制，请使用命令方块或 .mcfunction 文件。');
  }
  return { command, functionLine, errors, warnings, entries, preview };
}

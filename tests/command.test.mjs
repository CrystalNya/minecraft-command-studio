import test from 'node:test';
import assert from 'node:assert/strict';
import { emptyText, generateCommand, initialState, normalizeSnbt, parseSnbtTree, serializeSnbt } from '../src/command.mjs';

test('both versions produce the same supported base /give syntax', () => {
  for (const version of ['26.2', '26.3']) {
    const result = generateCommand({ ...initialState(), version });
    assert.equal(result.command, '/give @s minecraft:netherite_sword 1');
    assert.equal(result.functionLine, 'give @s minecraft:netherite_sword 1');
    assert.deepEqual(result.errors, []);
  }
});

test('uses direct enchantment maps and enchanted-book storage', () => {
  const enchantments = [{ id: 'sharpness', level: 255 }];
  assert.match(generateCommand({ enchantments }).command, /minecraft:enchantments=\{"minecraft:sharpness":255\}/);
  const book = generateCommand({ item: 'enchanted_book', enchantments });
  assert.match(book.command, /minecraft:enchanted_book\[minecraft:stored_enchantments=\{"minecraft:sharpness":255\}\]/);
});

test('reports the vanilla enchantment limit without silently lowering levels', () => {
  const invalid = generateCommand({ enchantments: [{ id: 'sharpness', level: '32767' }] });
  assert.equal(invalid.command, '');
  assert.match(invalid.errors[0], /255/);
});

test('produces flat attribute modifier list and trim component', () => {
  const result = generateCommand({
    item: 'netherite_chestplate',
    attributes: [{ attribute: 'armor', amount: -2.25, operation: 'add_value', slot: 'chest' }],
    trim: { pattern: 'silence', material: 'diamond' },
    unbreakable: true,
  });
  assert.match(result.command, /minecraft:attribute_modifiers=\[\{id:"itemforge:modifier_1",type:"minecraft:armor",amount:-2\.25,operation:"add_value",slot:"chest"\}\]/);
  assert.match(result.command, /minecraft:trim=\{pattern:"minecraft:silence",material:"minecraft:diamond"\}/);
  assert.match(result.command, /minecraft:unbreakable=\{\}/);
});

test('escapes quotes, section signs, backslashes and real newlines in names and lore', () => {
  const result = generateCommand({
    name: { ...emptyText('甲"乙\\§\n丙'), bold: true, font: 'uniform' },
    lore: [emptyText('行一\n行二'), emptyText()],
  });
  assert.deepEqual(result.errors, []);
  assert.match(result.command, /custom_name=\{text:"甲\\"乙\\\\\\u00a7\\n丙",italic:false,bold:true,font:"minecraft:uniform"/);
  assert.match(result.command, /lore=\[\{text:"行一\\n行二"/);
  assert.doesNotMatch(result.command, /\r|\n/);
});

test('multi-stop gradient preserves graphemes and style inheritance', () => {
  const result = generateCommand({
    name: {
      ...emptyText('A👩🏼‍🚀e\u0301B'),
      mode: 'gradient',
      bold: true,
      stops: ['#ff0000', '#00ff00', '#0000ff'],
    },
  });
  const preview = result.preview.name;
  assert.deepEqual(preview.map(part => part.text), ['A', '👩🏼‍🚀', 'e\u0301', 'B']);
  assert.deepEqual(preview.map(part => part.color), ['#ff0000', '#55aa00', '#00aa55', '#0000ff']);
  assert.ok(preview.every(part => part.bold));
  assert.match(result.command, /custom_name=\{text:"",italic:false,bold:true,extra:\[/);
});

test('HSV interpolates through saturated hue and normalizes named colors', () => {
  const result = generateCommand({
    lore: [{ ...emptyText('abc'), mode: 'gradient', stops: ['#ff0000', '#00ff00'], gradientSpace: 'hsv' }],
  });
  assert.equal(result.preview.lore[0][1].color, '#ffff00');
  const name = generateCommand({ name: { ...emptyText('你好'), color: 'gold' } });
  assert.equal(name.preview.name[0].color, '#ffaa00');
});

test('normalizes complex SNBT while preserving quote content and legal modern syntax', () => {
  const raw = '{\n a:[{b:[L;0, 4L,]},null,], "list key":[I;1b,2s,3], boolTrue:bool(1), id:uuid("6db24d78-a96e-4476-9fd4-01f634e11425"), }';
  const normalized = normalizeSnbt(raw);
  assert.equal(normalized, '{a:[{b:[L;0,4L]},null],"list key":[I;1b,2s,3],boolTrue:bool(1),id:uuid("6db24d78-a96e-4476-9fd4-01f634e11425")}');
  assert.equal(normalizeSnbt('"行一\n行二"'), '"行一\\u000a行二"');
  assert.equal(normalizeSnbt("'\\N{Snowman}\\x21\\u00a7'"), "'\\N{Snowman}\\x21\\u00a7'");
});

test('serializes typed trees without losing 64-bit precision', () => {
  const value = serializeSnbt({
    type: 'compound',
    value: [
      { key: 'a:b', node: { type: 'long', value: '9223372036854775807' } },
      { key: 'typed', node: { type: 'byte_array', value: [-128, '127'] } },
      { key: 'mix', node: { type: 'list', value: [{ type: 'boolean', value: false }, { type: 'short', value: '256' }] } },
      { key: 'fraction', node: { type: 'float', value: '-3.25' } },
    ],
  });
  assert.equal(value, '{"a:b":9223372036854775807L,typed:[B;-128b,127b],mix:[false,256s],fraction:-3.25f}');
  assert.equal(normalizeSnbt(value), value);
  assert.throws(() => serializeSnbt({ type: 'byte', value: 130 }), /byte.*127/);
  assert.throws(() => serializeSnbt({ type: 'long', value: 9007199254740994 }), /字符串/);
});

test('raw removals and replacements override visual settings', () => {
  const result = generateCommand({
    unbreakable: true,
    customData: { type: 'compound', value: { flag: { type: 'boolean', value: true } } },
    raw: [
      { id: 'unbreakable', remove: true },
      { id: 'minecraft:enchantment_glint_override', value: { type: 'boolean', value: true } },
    ],
  });
  assert.match(result.command, /!minecraft:unbreakable/);
  assert.match(result.command, /minecraft:enchantment_glint_override=true/);
  assert.match(result.command, /minecraft:custom_data=\{flag:true\}/);
  assert.equal(result.warnings.length, 1);
});

test('rejects malformed raw values and prevents values from breaking component boundaries', () => {
  for (const invalid of ['{x:2', '{,}', '[1,,]', '(3)', '{x:3}] 1', '"bad\\j"', '1,minecraft:damage=0', '{a:"x}']) {
    assert.throws(() => normalizeSnbt(invalid), undefined, invalid);
  }
  const result = generateCommand({ raw: [{ id: 'minecraft:custom_data', value: '{x:3}] 1' }] });
  assert.equal(result.command, '');
  assert.equal(result.errors.length, 1);
  assert.equal(generateCommand({ customData: '[1,2]' }).command, '');
});

test('warns about chat limit and preserves a function line without a slash', () => {
  const result = generateCommand({ name: emptyText('长'.repeat(257)) });
  assert.ok(result.command.startsWith('/give @s '));
  assert.equal(result.command.slice(1), result.functionLine);
  assert.equal(result.warnings.length, 1);
  assert.match(result.warnings[0], /256/);
});

test('validates counts, conflicting durability and hostile target text', () => {
  assert.equal(generateCommand({ target: '@a[distance=..5]' }).command, '/give @a[distance=..5] minecraft:netherite_sword 1');
  assert.equal(generateCommand({ target: '@a[]\nsay test' }).command, '');
  assert.equal(generateCommand({ maxDamage: 500, maxStackSize: 8 }).command, '');
  assert.equal(generateCommand({ count: 10000 }).command, '');
  assert.equal(generateCommand({ count: 101, maxStackSize: 1 }).command, '');
  assert.equal(generateCommand({ target: '@a[][]' }).command, '');
});


test('component samples become editable nodes while preserving modern scalar escape hatches', () => {
  const tree = parseSnbtTree("{a:[{b:\"x\"},true],n:9223372036854775807L,typed:[I;1b,2s,3],calc:bool(1),unicode:\"\\U00002603\\x21\",named:\"\\N{Snowman}\",base:0xCAFE}");
  assert.equal(tree.type, 'compound');
  const fields = Object.fromEntries(tree.value.map(({ key, node }) => [key, node]));
  assert.deepEqual(fields.n, { type: 'long', value: '9223372036854775807' });
  assert.deepEqual(fields.typed, { type: 'int_array', value: ['1', '2', '3'] });
  assert.deepEqual(fields.unicode, { type: 'string', value: '☃!' });
  assert.deepEqual(fields.calc, { type: 'raw', value: 'bool(1)' });
  assert.deepEqual(fields.base, { type: 'raw', value: '0xCAFE' });
  assert.equal(fields.named.type, 'raw');
  assert.equal(fields.a.value[0].value[0].node.type, 'string');
  assert.match(serializeSnbt(tree), /typed:\[I;1,2,3\]/);
});

test('refuses to reinterpret rare array syntax and preserves float negative zero', () => {
  const array = '[B;0x11sb,240ub]';
  assert.deepEqual(parseSnbtTree(array), { type: 'raw', value: array });
  assert.equal(serializeSnbt(parseSnbtTree('-0f')), '-0f');
});


test('the vanilla item parser cannot write or remove transient components', () => {
  for (const version of ['26.2', '26.3']) {
    for (const remove of [false, true]) {
      const result = generateCommand({ version, raw: [{ id: 'creative_slot_lock', value: '{}', remove }] });
      assert.equal(result.command, '');
      assert.match(result.errors[0], /游戏内部临时组件/);
    }
  }
});

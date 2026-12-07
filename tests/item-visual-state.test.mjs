import test from 'node:test';
import assert from 'node:assert/strict';
import defaults from '../src/vanilla-preview-defaults.mjs';
import { makeItemPreview } from '../src/item-visual-state.mjs';
import { fallbackLayers } from '../src/item-icon-fallback.mjs';

for (const version of ['26.2', '26.3']) {
  test(version + ' resolves original state textures for bows, crossbows and elytra', () => {
    const bow = makeItemPreview(version, 'minecraft:bow', [], 1, 'using-2', defaults);
    assert.equal(bow.context.variantIcon, 'minecraft:item/bow_pulling_2');
    assert.equal(bow.context.properties['minecraft:using_item'], true);

    const crossbow = makeItemPreview(version, 'minecraft:crossbow', [], 1, 'charged-rocket', defaults);
    assert.equal(crossbow.context.variantIcon, 'minecraft:item/crossbow_firework');
    assert.equal(crossbow.context.components['minecraft:charged_projectiles'][0].id, 'minecraft:firework_rocket');

    const elytra = makeItemPreview(version, 'minecraft:elytra', [], 1, 'broken', defaults);
    assert.equal(elytra.context.variantIcon, 'minecraft:item/elytra_broken');
    assert.equal(elytra.context.damage, 431);
  });

  test(version + ' keeps diamond trim visible with an independent glint layer', () => {
    const { context } = makeItemPreview(version, 'minecraft:netherite_chestplate', [
      { id: 'minecraft:trim', value: '{pattern:"minecraft:silence",material:"minecraft:diamond"}' },
      { id: 'minecraft:enchantments', value: '{protection:4}' }
    ], 1, 'default', defaults);
    const layers = fallbackLayers(context);
    assert.match(layers.reveal[0].urls[0], /chestplate_trim_diamond\.webp$/);
    assert.match(layers.glint, /enchanted_glint_item\.png$/);
    assert.equal(context.glint, true);
  });
}

test('a typed glint override takes precedence over the built-in item defaults', () => {
  const { context } = makeItemPreview('26.3', 'minecraft:enchanted_book', [
    { id: 'minecraft:enchantment_glint_override', value: '0b' }
  ], 1, 'default', defaults);
  assert.equal(context.glint, false);
  assert.equal(fallbackLayers(context).glint, '');
});

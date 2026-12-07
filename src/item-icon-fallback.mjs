import { itemsFor } from './catalog.mjs';

const VERSIONS = new Set(['26.2', '26.3']);
const CDN = 'https://assets.rendermite.dev/icons';
const RESOURCE_SOURCE = 'https://raw.githubusercontent.com/misode/mcmeta';
const NATURAL_GLINT = new Set(['enchanted_book', 'enchanted_golden_apple', 'experience_bottle', 'written_book']);
const TRIM_MATERIALS = new Set(['amethyst', 'copper', 'diamond', 'emerald', 'gold', 'iron', 'lapis', 'netherite', 'quartz', 'redstone', 'resin']);
const POTION_GLASS = {
  potion: 'rc_potion_bottle',
  splash_potion: 'rc_potion_bottle_splash',
  lingering_potion: 'rc_potion_bottle_lingering',
  tipped_arrow: 'rc_tipped_arrow_base'
};
const itemNames = new Map([...VERSIONS].map(version => [
  version, new Set(itemsFor(version).map(item => item.id.slice('minecraft:'.length)))
]));

function vanillaPath(id) {
  if (typeof id !== 'string') return '';
  const path = id.replace(/^minecraft:/, '');
  return /^(?:[a-z0-9_]+\/)*[a-z0-9_]+$/.test(path) ? path : '';
}

function cdnSprite(version, name, namespace = 'minecraft') {
  return CDN + '/' + version + '/items/' + namespace + '/' + name + '.webp';
}

export function vanillaInventoryIcon(version, id) {
  const path = vanillaPath(id);
  if (path && path !== 'air' && itemNames.get(version)?.has(path)) return cdnSprite(version, path);
  return '';
}

function component(components, name) {
  const id = 'minecraft:' + name;
  return components?.get?.(id) ?? components?.get?.(name) ?? components?.[id] ?? components?.[name];
}

function rgbHex(value) {
  if (typeof value === 'string' && /^#[0-9a-f]{6}$/i.test(value)) return value.toLowerCase();
  if (!Number.isInteger(value)) return '';
  return '#' + (value & 0xffffff).toString(16).padStart(6, '0');
}

function armorTrim(version, item, trim) {
  const match = /^(leather|chainmail|copper|iron|golden|diamond|netherite|turtle)_(helmet|chestplate|leggings|boots)$/.exec(item);
  const material = vanillaPath(trim?.material);
  if (!match || !TRIM_MATERIALS.has(material)) return [];

  const [, metal, slot] = match;
  if (metal === 'leather') {
    return [cdnSprite(version, item + '_' + material + '_trim', '_leather_armor')];
  }
  const light = slot + '_trim_' + material;
  return metal.replace(/^golden$/, 'gold') === material
    ? [cdnSprite(version, light + '_darker', '_armor_trims'), cdnSprite(version, light, '_armor_trims')]
    : [cdnSprite(version, light, '_armor_trims')];
}

function variantUrls(version, path) {
  if (!path.startsWith('item/') && !path.startsWith('block/')) return [];

  const asset = RESOURCE_SOURCE + '/' + version + '-assets/assets/minecraft/textures/' + path + '.png';
  if (path === 'item/crossbow_arrow') return [cdnSprite(version, 'arrow', '_crossbow'), asset];
  if (path === 'item/crossbow_firework') return [cdnSprite(version, 'rocket', '_crossbow'), asset];
  if (path.startsWith('block/')) return [];
  // The 26.3 CDN includes additional vanilla model sprites that 26.2 lacks.
  return version === '26.3' ? [cdnSprite(version, path.slice('item/'.length)), asset] : [asset];
}

function inferredVariant(model, components) {
  if (model === 'crossbow') {
    const charged = component(components, 'charged_projectiles')?.[0];
    const projectile = vanillaPath(charged?.id ?? charged?.item ?? charged);
    if (projectile) return 'item/crossbow_' + (projectile === 'firework_rocket' ? 'firework' : 'arrow');
  }
  if (model === 'elytra') {
    const maxDamage = Number(component(components, 'max_damage') ?? 432);
    const damage = Number(component(components, 'damage'));
    if (damage >= maxDamage - 1 && maxDamage > 0) return 'item/elytra_broken';
  }
  return '';
}

function asLayer(url, tint = '', inset = '') {
  return { urls: Array.isArray(url) ? url : [url], tint, inset };
}

/**
 * Select only versioned vanilla assets. No user input becomes a URL host,
 * and two-dimensional sprites never stand in for unknown block-model geometry.
 */
export function fallbackLayers(context) {
  const version = context?.version;
  const valid = itemNames.get(version);
  const item = vanillaPath(context?.itemId);
  const canonicalModel = vanillaPath(context?.modelId).replace(/^item\//, '').replace(/^block\//, '');
  const model = valid?.has(canonicalModel) ? canonicalModel : item;
  if (!valid?.has(model)) return null;
  if (item === 'air' || model === 'air') return { base: [], reveal: [], glint: '', silhouette: '' };

  const variant = vanillaPath(context.variantIcon) || inferredVariant(model, context.components);
  const baseUrl = vanillaInventoryIcon(version, model);
  const variantSources = variant && variant !== 'item/' + model ? variantUrls(version, variant) : [];
  const trim = armorTrim(version, model, component(context.components, 'trim'));
  const dye = component(context.components, 'dyed_color');
  const dyeColor = rgbHex(dye?.rgb ?? dye?.color ?? dye);
  const potion = component(context.components, 'potion_contents');
  const potionColor = rgbHex(potion?.custom_color);
  const base = [asLayer([...variantSources, baseUrl])];
  const reveal = [];

  if (!variantSources.length && /^leather_(helmet|chestplate|leggings|boots)$/.test(model) && dyeColor) {
    base.unshift(asLayer(cdnSprite(version, model + '_base', '_leather_armor'), dyeColor));
    reveal.push(asLayer(cdnSprite(version, model + '_overlay', '_leather_armor')));
  } else if (!variantSources.length && Object.hasOwn(POTION_GLASS, model) && potionColor) {
    const contents = model === 'tipped_arrow' ? 'rc_tipped_arrow_head' : 'rc_potion_content';
    base.unshift(asLayer(cdnSprite(version, contents), potionColor));
    reveal.push(asLayer(cdnSprite(version, POTION_GLASS[model])));
  } else if (variant.endsWith('_bundle_open_front') || variant === 'item/bundle_open_front') {
    const back = variant.replace(/_front$/, '_back');
    base.unshift(asLayer(variantUrls(version, back)));
    const contents = component(context.components, 'bundle_contents');
    const selected = vanillaPath(context.properties?.bundleSelectedItem ?? contents?.[0]?.id);
    if (valid.has(selected) && selected !== 'air') {
      reveal.push(asLayer(cdnSprite(version, selected), '', '16%'));
    }
    reveal.push(asLayer(variantSources));
  }

  if (trim.length) reveal.push(asLayer(trim));
  const override = component(context.components, 'enchantment_glint_override');
  const glint = override === false || override === 0 ? false : override === true || override === 1
    || (context.glint ?? (NATURAL_GLINT.has(item) || NATURAL_GLINT.has(model)));
  return {
    base,
    reveal,
    glint: glint ? 'https://assets.mcasset.cloud/' + version + '/assets/minecraft/textures/misc/enchanted_glint_item.png' : '',
    silhouette: baseUrl
  };
}

function cssUrl(url) {
  return 'url("' + url + '")';
}

function makeLayer(document, url, tint = '', inset = '') {
  if (!tint) {
    const image = document.createElement('img');
    image.alt = '';
    image.draggable = false;
    image.crossOrigin = 'anonymous';
    image.src = url;
    Object.assign(image.style, {
      position: 'absolute', inset: inset || '0', width: inset ? '68%' : '100%',
      height: inset ? '68%' : '100%', objectFit: 'contain', imageRendering: 'pixelated'
    });
    return image;
  }

  const layer = document.createElement('div');
  Object.assign(layer.style, {
    position: 'absolute', inset: '0', imageRendering: 'pixelated',
    backgroundColor: tint, backgroundImage: cssUrl(url), backgroundBlendMode: 'multiply',
    backgroundSize: '100% 100%', maskImage: cssUrl(url), maskSize: '100% 100%', maskRepeat: 'no-repeat'
  });
  return layer;
}

function makeGlint(document, texture, silhouette) {
  const mask = document.createElement('div');
  const layer = document.createElement('div');
  Object.assign(mask.style, {
    position: 'absolute', inset: '0', overflow: 'hidden',
    maskImage: cssUrl(silhouette), maskSize: '100% 100%', maskRepeat: 'no-repeat',
    mixBlendMode: 'screen'
  });
  Object.assign(layer.style, {
    position: 'absolute', inset: '-50%', backgroundImage: cssUrl(texture),
    backgroundSize: '512px 512px', opacity: '.6', transform: 'rotate(-8deg)'
  });
  mask.append(layer);
  return { mask, layer };
}

export function createItemIconFallback(container) {
  const document = container.ownerDocument;
  const frame = document.createElement('div');
  frame.className = 'vanilla-item-fallback';
  frame.ariaHidden = 'true';
  Object.assign(frame.style, {
    position: 'absolute', inset: '0', userSelect: 'none', pointerEvents: 'none', isolation: 'isolate'
  });
  frame.hidden = true;
  const images = new Map();
  let generation = 0;
  let animation;
  let activeKey = '';
  let activeRender = Promise.resolve(false);

  function ensureFrame() {
    if (frame.parentNode !== container) container.append(frame);
  }

  function clear() {
    animation?.cancel();
    animation = undefined;
    frame.replaceChildren();
  }

  function load(url) {
    if (!images.has(url)) {
      images.set(url, new Promise(resolve => {
        const image = document.createElement('img');
        const finish = ok => {
          clearTimeout(timeout);
          image.onload = null;
          image.onerror = null;
          resolve(ok);
        };
        const timeout = setTimeout(() => finish(false), 5000);
        image.crossOrigin = 'anonymous';
        image.onload = () => finish(image.naturalWidth > 0);
        image.onerror = () => finish(false);
        image.src = url;
      }));
    }
    return images.get(url);
  }

  async function firstLoaded(urls) {
    for (const url of urls) {
      if (await load(url)) return url;
    }
    return '';
  }

  async function renderCurrent(plan, serial) {
    let baseUrl = '';
    let selectedBase;
    for (const candidate of plan.base) {
      const url = await firstLoaded(candidate.urls);
      if (url) {
        selectedBase = candidate;
        baseUrl = url;
        break;
      }
    }
    if (serial !== generation) return false;
    if (plan.base.length && !baseUrl) return false;

    const baseCanvas = document.createDocumentFragment();
    if (baseUrl) baseCanvas.append(makeLayer(document, baseUrl, selectedBase.tint, selectedBase.inset));

    const overlays = await Promise.all(plan.reveal.map(async layer => ({
      layer, url: await firstLoaded(layer.urls)
    })));
    if (serial !== generation) return false;

    for (const { layer, url } of overlays) {
      if (url) baseCanvas.append(makeLayer(document, url, layer.tint, layer.inset));
    }

    let glintLayer;
    if (plan.glint && baseUrl && await load(plan.glint)) {
      const silhouette = selectedBase.tint ? (await load(plan.silhouette) ? plan.silhouette : baseUrl) : baseUrl;
      glintLayer = makeGlint(document, plan.glint, silhouette);
      baseCanvas.append(glintLayer.mask);
    }
    if (serial !== generation) return false;

    ensureFrame();
    frame.replaceChildren(baseCanvas);
    frame.hidden = false;
    const reduceMotion = document.defaultView?.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    if (glintLayer && !reduceMotion && glintLayer.layer.animate) {
      animation = glintLayer.layer.animate([
        { backgroundPosition: '-256px 1024px' },
        { backgroundPosition: '256px -1024px' }
      ], { duration: 32000, iterations: Infinity, easing: 'steps(480, end)' });
    }
    return true;
  }

  function hide() {
    generation++;
    activeKey = '';
    frame.hidden = true;
    clear();
  }

  return {
    render(context) {
      const plan = fallbackLayers(context);
      if (!plan) {
        hide();
        return Promise.resolve(false);
      }
      const key = JSON.stringify(plan);
      if (key === activeKey) return activeRender;
      activeKey = key;
      const serial = ++generation;
      clear();
      frame.hidden = true;
      ensureFrame();
      activeRender = renderCurrent(plan, serial);
      return activeRender;
    },
    hide,
    dispose() {
      hide();
      frame.remove();
      images.clear();
    }
  };
}

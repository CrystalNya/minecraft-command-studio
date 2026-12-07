const bundleUrl = new URL('../vendor/minerender-2.1.0-beta.11.js', import.meta.url);
const versions = new Set(['26.2', '26.3']);
const slotSize = 16;
let loading;

function loadMineRender() {
  if (!loading) {
    loading = new Promise((resolve, reject) => {
      const script = document.createElement('script');
      script.src = bundleUrl.href;
      script.async = true;
      script.onload = () => {
        const library = globalThis.MineRender;
        if (library?.Renderer && library.Models && library.AssetLoader && library.AssetKey) {
          resolve(library);
        } else {
          script.remove();
          reject(new Error('MineRender failed to initialize.'));
        }
      };
      script.onerror = () => {
        script.remove();
        reject(new Error('The item renderer could not be loaded.'));
      };
      document.head.append(script);
    }).catch(error => {
      loading = undefined;
      throw error;
    });
  }
  return loading;
}

function parseItemId(value) {
  if (typeof value !== 'string') return null;
  const [namespace, path] = value.includes(':') ? value.split(':') : ['minecraft', value];
  if (value.split(':').length > 2 || !/^[a-z0-9_.-]+$/.test(namespace) ||
      !path || !/^[a-z0-9_./-]+$/.test(path) || path.split('/').some(part => !part || part === '.' || part === '..')) {
    return null;
  }
  return { namespace, path };
}

function modelKey(library, id, version) {
  const item = parseItemId(id);
  if (!item) return undefined;
  return new library.AssetKey(item.namespace, item.path, 'models', 'item', 'assets', '.json',
    'https://assets.mcasset.cloud/' + version);
}

function detach(object) {
  object?.removeFromScene();
  object?.dispose();
}

function itemProperties(context, path, references) {
  const properties = { ...context.properties };
  const component = name => context.components?.['minecraft:' + name] ?? context.components?.[name];
  const material = parseItemId(component('trim')?.material);
  if (material) properties['minecraft:trim_material'] ??= material.namespace + ':' + material.path;
  if (path === 'elytra' && Number.isFinite(component('damage'))) {
    // Vanilla's Broken property uses ItemStack.nextDamageWillBreak().
    const maximum = component('max_damage') ?? 432;
    properties['minecraft:broken'] ??= !component('unbreakable') && maximum > 0 && component('damage') >= maximum - 1;
  }
  if (references['minecraft:bundle/selected_item']) properties['minecraft:bundle/has_selected_item'] ??= true;
  return properties;
}

function itemComponents(context) {
  const components = { ...context.components };
  const key = 'minecraft:enchantment_glint_override';
  const override = components[key] ?? components.enchantment_glint_override;
  if (typeof override === 'boolean' || override === 0 || override === 1) {
    delete components.enchantment_glint_override;
    components[key] = Boolean(override);
  } else if (context.glint || context.removed?.includes(key)) {
    // Booleans in the item codec can be written as SNBT byte tags, and MineRender
    // merges default stack components. Preserve an explicit removal of default glint.
    components[key] = Boolean(context.glint);
  }
  return components;
}

/**
 * Draws a live vanilla preview into its own canvas. The caller can supply a
 * separate image fallback, show it while render() is pending, and keep it
 * visible if render() returns false.
 */
export function createVanillaRenderer(container) {
  let engine;
  let canvas;
  let object;
  let pending = Promise.resolve();
  let request = 0;
  let disposed = false;
  let unavailable = false;
  let versionInUse;

  function hideCanvas() {
    if (canvas) canvas.hidden = true;
    engine?.stop();
    detach(object);
    object = undefined;
  }

  function hide() {
    ++request;
    hideCanvas();
  }

  function dispose() {
    if (disposed) return;
    disposed = true;
    hide();
    void pending.then(() => engine?.dispose());
  }

  function createEngine(library) {
    // One WebGL context is retained for the preview across item/version edits.
    const renderer = new library.Renderer({
      camera: { type: 'orthographic', position: [8, -8, 48], lookingAt: [8, -8, 0] },
      composer: { enabled: false },
      controls: { enabled: false },
      render: { antialias: false, pixelRatio: 4, autoResize: false, fpsLimit: 30 },
    });
    const previewCanvas = renderer.renderer.domElement;
    previewCanvas.className = 'vanilla-preview-canvas';
    previewCanvas.setAttribute('role', 'img');
    previewCanvas.hidden = true;
    previewCanvas.addEventListener('webglcontextlost', () => {
      unavailable = true;
      hide();
      container.dispatchEvent(new Event('vanilla-preview-unavailable'));
    });
    renderer.appendTo(container);
    renderer.resize(slotSize, slotSize);
    previewCanvas.style.width = '100%';
    previewCanvas.style.height = '100%';
    previewCanvas.style.imageRendering = 'pixelated';
    canvas = previewCanvas;
    return renderer;
  }

  function render(context) {
    const id = parseItemId(context?.itemId);
    const ticket = ++request;
    hideCanvas();
    if (disposed || unavailable || !versions.has(context?.version) || id?.namespace !== 'minecraft' || id.path === 'air') {
      return Promise.resolve(false);
    }

    // MineRender has a shared version selector, so finish a loading operation
    // before starting requests for another version.
    const work = pending.then(async () => {
      if (ticket !== request || disposed) return false;
      let next;
      try {
        const library = await loadMineRender();
        if (ticket !== request || disposed) return false;
        if (!engine) {
          try {
            engine = createEngine(library);
          } catch {
            unavailable = true;
            return false;
          }
        }
        if (versionInUse !== context.version) {
          library.AssetLoader.setVersion(context.version);
          versionInUse = context.version;
        }
        const key = modelKey(library, context.itemId, context.version);
        const itemReferences = {};
        for (const [name, item] of Object.entries(context.itemReferences || {})) {
          const reference = modelKey(library, item, context.version);
          if (reference) itemReferences[name] = reference;
        }
        const itemContext = {
          components: itemComponents(context),
          count: context.count,
          itemReferences,
          properties: itemProperties(context, id.path, itemReferences),
        };
        const display = context.displayContext || 'gui';
        if (display === 'gui') {
          engine.camera.position.set(8, -8, 48);
          engine.camera.lookAt(8, -8, 0);
          next = await engine.scene.addGui([{ item: key, context: itemContext, decorations: context.decorations !== false }]);
        } else {
          engine.camera.position.set(0, 0, 48);
          engine.camera.lookAt(0, 0, 0);
          const model = await library.Models.getMerged(key, { ...itemContext, displayContext: display });
          if (!model || ticket !== request || disposed) return false;
          next = await engine.scene.addModel(model, {
            instanceMeshes: false,
            ...(display === 'none' ? {} : { displayPosition: display }),
          });
        }
        if (ticket !== request || disposed || unavailable) {
          detach(next);
          return false;
        }
        object = next;
        canvas.setAttribute('aria-label', id.path + ' · Minecraft ' + context.version);
        canvas.hidden = false;
        engine.renderOnce();
        engine.start();
        return true;
      } catch {
        if (next !== object) detach(next);
        if (ticket === request) hideCanvas();
        return false;
      }
    });
    pending = work;
    return work;
  }

  return { render, hide, dispose };
}

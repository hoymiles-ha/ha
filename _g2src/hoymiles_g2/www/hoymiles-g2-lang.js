/**
 * The language switch of the micro-inverter dashboards.
 *
 * A second `<select>` in the Home Assistant toolbar, next to - and deliberately
 * *separate from* - the region switch in `hoymiles-g2-region.js`.
 *
 * Why a duplicate of the storage package's `hoymiles-lang.js`: that file is only
 * injected when a *storage* entry is set up, so on an installation that runs
 * micro inverters alone the toolbar got the region dropdown and nothing else,
 * which reads as one combined "language & time zone" control.  The two settings
 * also mean genuinely different things - the language is a per-browser reading
 * preference, the region is a per-device fact stored in the config entry - so
 * they should never share a widget.
 *
 * When the storage package *is* present its switch is reused instead of adding a
 * second identical control, and this module simply steps aside.
 *
 * The choice is not stored here: `window.HoymilesG2I18n` owns the
 * `localStorage` key and the `hoymiles-language` event, so this file only builds
 * the control and calls into that module.  See `hoymiles-g2-i18n.js`.
 */

(() => {
  const SELECT_CLASS = "hm-g2-lang-switch";
  /* The storage package's switch.  Present means the reader already has a
     language control, and two of them would just be confusing. */
  const FOREIGN_SELECT_CLASS = "hm-lang-switch";
  const STYLE_ID = "hm-g2-lang-switch-style";
  const LANG_EVENT = "hoymiles-language";
  const CARD_TYPE_PREFIX = "custom:hoymiles-";
  const CARD_TAG_PREFIX = "hoymiles-";

  /** The i18n module, or `null` while it has not been evaluated yet. */
  function i18n() {
    const api = window.HoymilesG2I18n;
    return api && typeof api.setLang === "function" ? api : null;
  }

  /** Current language, resolved exactly the way the cards resolve it. */
  function currentLang(hass) {
    const api = i18n();
    if (api && typeof api.lang === "function") {
      try {
        return api.lang(hass, null) || "en";
      } catch (err) {
        /* fall through to the storage default */
      }
    }
    return "en";
  }

  /** The `<select>`. Labels are the language's own name, so they never translate. */
  function buildSelect(hass) {
    const select = document.createElement("select");
    select.className = SELECT_CLASS;
    select.setAttribute("aria-label", "Language");
    select.title = "Language / 语言 / Sprache";

    const api = i18n();
    const choices = (api && api.LANG_CHOICES) || [["en", "English"]];
    for (const [code, label] of choices) {
      const option = document.createElement("option");
      option.value = code;
      option.textContent = label;
      select.append(option);
    }
    select.value = currentLang(hass);

    select.addEventListener("change", () => {
      const module = i18n();
      if (module) module.setLang(select.value);
    });

    /* A change made elsewhere - the storage switch, another tab, the console -
       has to move this control too.  The listener detaches itself once the
       element is gone, so re-renders cannot leak one per view. */
    const onLang = (event) => {
      if (!select.isConnected) {
        window.removeEventListener(LANG_EVENT, onLang);
        return;
      }
      const next = (event && event.detail) || currentLang(hass);
      if (next && select.value !== next) select.value = next;
    };
    window.addEventListener(LANG_EVENT, onLang);

    return select;
  }

  /** The styles live in the toolbar's shadow root, scoped to our class. */
  function ensureStyle(shadow) {
    if (shadow.getElementById(STYLE_ID)) return;
    const style = document.createElement("style");
    style.id = STYLE_ID;
    style.textContent = `
      .${SELECT_CLASS} {
        font: inherit;
        font-size: 13px;
        line-height: 1.2;
        margin-inline: 2px;
        padding: 3px 2px;
        max-width: 104px;
        border: none;
        border-radius: 8px;
        background: transparent;
        color: var(--app-header-text-color, var(--primary-text-color));
        cursor: pointer;
      }
      .${SELECT_CLASS}:hover {
        background: var(--secondary-background-color, rgba(0, 0, 0, 0.06));
      }
      .${SELECT_CLASS}:focus-visible {
        outline: 2px solid var(--primary-color);
        outline-offset: 1px;
      }
    `;
    shadow.append(style);
  }

  /** Return true if a Lovelace view or card config tree contains a Hoymiles card. */
  function configHasHoymilesCard(node, seen) {
    if (!node || typeof node !== "object") return false;
    if (seen.has(node)) return false;
    seen.add(node);
    if (Array.isArray(node)) {
      return node.some((item) => configHasHoymilesCard(item, seen));
    }
    if (
      typeof node.type === "string"
      && node.type.toLowerCase().startsWith(CARD_TYPE_PREFIX)
    ) {
      return true;
    }
    for (const value of Object.values(node)) {
      if (value && typeof value === "object" && configHasHoymilesCard(value, seen)) {
        return true;
      }
    }
    return false;
  }

  /** Fallback DOM scan for strategy/dynamic views whose cards are not in raw config. */
  function domHasHoymilesCard(root) {
    if (!root) return false;
    const stack = [root];
    while (stack.length) {
      const node = stack.pop();
      if (!node) continue;
      if (
        typeof node.localName === "string"
        && node.localName.startsWith(CARD_TAG_PREFIX)
      ) {
        return true;
      }
      if (node.shadowRoot) stack.push(node.shadowRoot);
      if (node.children) {
        for (let i = 0; i < node.children.length; i += 1) {
          stack.push(node.children[i]);
        }
      }
    }
    return false;
  }

  /** Resolve the active Lovelace view config from `hui-root`, or `null` if unknown. */
  function activeViewConfig(hui, viewEl) {
    if (viewEl && viewEl.config && typeof viewEl.config === "object") {
      return viewEl.config;
    }
    const views = hui && hui.lovelace && hui.lovelace.config && hui.lovelace.config.views;
    if (!Array.isArray(views) || !views.length) return null;
    const rawPath = (hui.route && hui.route.path) || "";
    const slug = rawPath.replace(/^\/+/, "").split("/")[0];
    if (!slug) return views[0];
    const byPath = views.find((v) => v && String(v.path) === slug);
    if (byPath) return byPath;
    if (/^\d+$/.test(slug)) {
      const idx = Number(slug);
      if (idx >= 0 && idx < views.length) return views[idx];
    }
    return null;
  }

  /**
   * Check whether the currently displayed Lovelace view uses any Hoymiles card.
   * Returns `null` while the view has not mounted yet so `retry()` keeps waiting.
   */
  function viewUsesHoymiles(hui, shadow) {
    const container = shadow.querySelector("#view");
    const viewEl = shadow.querySelector("hui-view")
      || (container && container.firstElementChild);
    const cfg = activeViewConfig(hui, viewEl);
    if (!viewEl && !cfg) return null;
    if (cfg && configHasHoymilesCard(cfg, new WeakSet())) return true;
    if (domHasHoymilesCard(viewEl || container)) return true;
    return false;
  }

  /** The row of toolbar buttons, or `null` while no Lovelace view is showing. */
  function findActionItems() {
    const app = document.querySelector("home-assistant");
    const main = app && app.shadowRoot && app.shadowRoot.querySelector("home-assistant-main");
    const panel = main && main.shadowRoot
      && main.shadowRoot.querySelector("ha-panel-lovelace");
    const hui = panel && panel.shadowRoot && panel.shadowRoot.querySelector("hui-root");
    const shadow = hui && hui.shadowRoot;
    if (!shadow) return null;
    const items = shadow.querySelector(".header .toolbar .action-items");
    return items ? { hui, shadow, items, hass: app.hass } : null;
  }

  /** Sync the toolbar switch with the active view. Idempotent: safe to call often. */
  function place() {
    const found = findActionItems();
    if (!found || !found.hass) return false;
    hookViewRoot(found.shadow);

    const own = found.items.querySelector(`.${SELECT_CLASS}`);
    const needed = viewUsesHoymiles(found.hui, found.shadow);
    if (needed === null) return false;
    if (!needed) {
      if (own) own.remove();
      return true;
    }

    ensureStyle(found.shadow);

    const foreign = found.items.querySelector(`.${FOREIGN_SELECT_CLASS}`);

    /* The storage package's own language control takes precedence, because it
       is the one the user's other dashboards already show.  Two switches appear
       when both scripts are loaded and ours won the race: on a cold load this
       one can run before the other has inserted its <select>, so the guard
       below sees nothing and prepends; afterwards `own` is truthy and used to
       return early, leaving the duplicate in place for ever.  So when both are
       present ours steps aside.  Nothing is lost: both controls read and write
       the same `localStorage["hoymiles.language"]` and announce on the same
       `hoymiles-language` event, so the surviving one is the same setting. */
    if (own) {
      if (foreign) own.remove();
      return true;
    }
    if (foreign) return true;

    /* Left edge, which is where the language switch belongs: the region switch
       inserts itself to the right of whichever language control it finds. */
    found.items.prepend(buildSelect(found.hass));
    return true;
  }

  const hooked = new WeakSet();
  let queued = false;
  let retryTimer = 0;

  /** Coalesce a burst of mutations into one placement per frame. */
  function schedule() {
    if (queued) return;
    queued = true;
    requestAnimationFrame(() => {
      queued = false;
      place();
    });
  }

  /** Watch one shadow root. Re-observing the same root is a no-op. */
  function hook(root) {
    if (!root || hooked.has(root)) return;
    hooked.add(root);
    new MutationObserver(schedule).observe(root, { childList: true, subtree: true });
  }

  function hookViewRoot(huiShadow) {
    if (!huiShadow) return;
    const container = huiShadow.querySelector("#view");
    const viewEl = huiShadow.querySelector("hui-view")
      || (container && container.firstElementChild);
    hook(viewEl && viewEl.shadowRoot);
    const layoutEl = viewEl && viewEl.shadowRoot && viewEl.shadowRoot.firstElementChild;
    hook(layoutEl && layoutEl.shadowRoot);
  }

  function hookKnownRoots() {
    const app = document.querySelector("home-assistant");
    hook(app && app.shadowRoot);
    const main = app && app.shadowRoot && app.shadowRoot.querySelector("home-assistant-main");
    hook(main && main.shadowRoot);
    const panel = main && main.shadowRoot
      && main.shadowRoot.querySelector("ha-panel-lovelace");
    hook(panel && panel.shadowRoot);
    const hui = panel && panel.shadowRoot && panel.shadowRoot.querySelector("hui-root");
    hook(hui && hui.shadowRoot);
    hookViewRoot(hui && hui.shadowRoot);
  }

  /**
   * Place the switch, retrying while the frontend is still starting up.
   *
   * Loaded from `index.html`, before Home Assistant has built its interface: the
   * element chain does not exist yet on a cold load, and the delay is not fixed.
   */
  function retry() {
    if (retryTimer) return; // a run is already in flight
    let tries = 0;
    const step = () => {
      retryTimer = 0;
      if (place()) return;
      tries += 1;
      if (tries >= 240) return; // give up after a minute; navigations re-arm
      retryTimer = setTimeout(step, 250);
    };
    step();
  }

  function boot() {
    /* The i18n module defines the choice list; if it has not been evaluated
       yet, wait for it rather than defaulting to English only. */
    hookKnownRoots();
    retry();

    window.addEventListener("location-changed", () => {
      hookKnownRoots();
      retry();
    });
    window.addEventListener("popstate", () => {
      hookKnownRoots();
      retry();
    });
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", boot, { once: true });
  } else {
    boot();
  }
})();

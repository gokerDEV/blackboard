import { ELEMENT_CSS } from './styles.generated.js';

let cachedSheet: CSSStyleSheet | null = null;

/**
 * Applies the `<black-board>` stylesheet to a ShadowRoot with Constructable
 * Stylesheets and a `<style>` fallback.
 */
export function applyElementStyles(root: ShadowRoot): void {
  try {
    if (
      typeof CSSStyleSheet !== 'undefined' &&
      'replaceSync' in CSSStyleSheet.prototype &&
      'adoptedStyleSheets' in root
    ) {
      if (!cachedSheet) {
        cachedSheet = new CSSStyleSheet();
        cachedSheet.replaceSync(ELEMENT_CSS);
      }
      root.adoptedStyleSheets = [cachedSheet];
      return;
    }
  } catch {
    // Fallback below
  }
  const style = document.createElement('style');
  style.textContent = ELEMENT_CSS;
  root.appendChild(style);
}

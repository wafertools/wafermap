// A detached popup is a bare document with no host page above it. `--wmap-font-family` defaults to
// `inherit`, so an unset token left the popup's text in the browser's default serif. The tokens copied
// across now carry the typeface the host's own element resolves to.
import test from 'node:test';
import assert from 'node:assert/strict';
import { JSDOM } from 'jsdom';

import { copyWmapThemeTokens } from '../dist/packages/canvas-adapter/toolbar.js';

const make = (hostCss) => {
  const dom = new JSDOM(`<!doctype html><html><head><style>${hostCss}</style></head><body><div id="host"></div></body></html>`, { url: 'http://localhost/' });
  globalThis.getComputedStyle = (el) => dom.window.getComputedStyle(el);
  const popup = new JSDOM('<!doctype html><html><body></body></html>', { url: 'about:blank' });
  return { host: dom.window.document.getElementById('host'), dest: popup.window.document.documentElement };
};

test('an unset --wmap-font-family passes on the typeface the host element resolves to', () => {
  const { host, dest } = make('body { font-family: "Inter", sans-serif; }');
  copyWmapThemeTokens(host, dest);
  assert.match(dest.style.getPropertyValue('--wmap-font-family'), /Inter/);
});

test('a --wmap-font-family the host sets is copied as it is', () => {
  const { host, dest } = make('#host { --wmap-font-family: "IBM Plex Sans", sans-serif; font-family: Georgia, serif; }');
  copyWmapThemeTokens(host, dest);
  assert.match(dest.style.getPropertyValue('--wmap-font-family'), /IBM Plex Sans/);
});

// SPDX-License-Identifier: MIT
/**
 * @file Tiny polyfills for the Safari/iOS 15.0 floor.
 *
 * Imported first by src/main.js so they are installed before Three.js and the
 * game modules run. Each one is only added when the browser lacks it, so
 * modern browsers are unaffected.
 *
 * - Array/String/TypedArray.prototype.at: Safari 15.4+
 * - Object.hasOwn: Safari 15.4+
 */

function defineAt(proto) {
  if (!proto || typeof proto.at === 'function') return;
  Object.defineProperty(proto, 'at', {
    configurable: true,
    writable: true,
    value: function at(index) {
      const length = this.length >>> 0;
      let i = Math.trunc(index) || 0;
      if (i < 0) i += length;
      return i < 0 || i >= length ? undefined : this[i];
    },
  });
}

defineAt(Array.prototype);
defineAt(String.prototype);
defineAt(Object.getPrototypeOf(Int8Array.prototype));

if (typeof Object.hasOwn !== 'function') {
  Object.defineProperty(Object, 'hasOwn', {
    configurable: true,
    writable: true,
    value: (object, key) => Object.prototype.hasOwnProperty.call(object, key),
  });
}

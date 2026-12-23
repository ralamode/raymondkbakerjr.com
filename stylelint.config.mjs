/**
 * Lints the `<style>` blocks, which is where all of this site's CSS lives.
 *
 * @type {import('stylelint').Config}
 */
export default {
  extends: ['stylelint-config-standard'],
  overrides: [{ files: ['**/*.astro'], customSyntax: 'postcss-html' }],
  rules: {
    'declaration-no-important': true,
    // `(width >= 68rem)` drops browsers that the rest of the stylesheet still supports.
    'media-feature-range-notation': 'prefix',
    // Order is chosen for reading. The rule cannot tell that two selectors never match together,
    // and the career path's states are exclusive by design.
    'no-descending-specificity': null,
    // Chromium needed the prefix for masks until version 120.
    'property-no-vendor-prefix': [true, { ignoreProperties: ['-webkit-mask'] }],
    'selector-pseudo-class-no-unknown': [true, { ignorePseudoClasses: ['global'] }],
  },
};

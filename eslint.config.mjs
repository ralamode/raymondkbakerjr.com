import js from '@eslint/js';
import astro from 'eslint-plugin-astro';
import playwright from 'eslint-plugin-playwright';
import { defineConfig } from 'eslint/config';
import globals from 'globals';
import tseslint from 'typescript-eslint';

/**
 * Lints everything that is code: the scripts and configs, the browser tests, and the frontmatter
 * and markup of every `.astro` file. Styles are linted by Stylelint and layout by Prettier, so no
 * rule here is about formatting.
 *
 * The presets are the strict ones. Where a rule is loosened, the reason is next to it.
 */
export default defineConfig([
  { ignores: ['dist/**', '.astro/**', '.vercel/**'] },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },

  js.configs.recommended,
  {
    languageOptions: { globals: globals.nodeBuiltin },
    rules: {
      complexity: 'error',
      curly: ['error', 'multi-line'],
      eqeqeq: 'error',
      'max-depth': 'error',
      'no-duplicate-imports': 'error',
      'no-else-return': 'error',
      'no-implicit-coercion': 'error',
      'no-shadow': 'error',
      'no-unused-vars': ['error', { argsIgnorePattern: '^_' }],
      'no-var': 'error',
      'prefer-const': 'error',
      'prefer-template': 'error',
    },
  },

  {
    files: ['**/*.ts'],
    extends: [tseslint.configs.strictTypeChecked, tseslint.configs.stylisticTypeChecked],
    languageOptions: { parserOptions: { projectService: true } },
    rules: {
      // A number in a template prints as itself. The rule is for objects and undefined.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
    },
  },

  // `astro check` covers types in these files, so they get the rules that need no type information.
  astro.configs.recommended,
  astro.configs['jsx-a11y-strict'],
  {
    files: ['**/*.astro'],
    languageOptions: { parserOptions: { parser: tseslint.parser } },
    rules: {
      'astro/no-set-html-directive': 'error',
      'astro/no-unused-css-selector': 'error',
    },
  },

  {
    files: ['e2e/**/*.ts'],
    extends: [playwright.configs['flat/recommended']],
    rules: {
      // In a test, a missing element should throw and fail it, which is what `!` does.
      '@typescript-eslint/no-non-null-assertion': 'off',
      'playwright/expect-expect': [
        'error',
        { assertFunctionNames: ['expectNoHorizontalOverflow'] },
      ],
    },
  },
]);

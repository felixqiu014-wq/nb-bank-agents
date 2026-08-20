import js from '@eslint/js';
import vue from 'eslint-plugin-vue';
import globals from 'globals';
import tseslint from 'typescript-eslint';

const commonGlobals = { ...globals.browser, ...globals.es2022, ...globals.node };

export default tseslint.config(
  {
    ignores: [
      'dist/**',
      'node_modules/**',
      'public/vendor/**',
      'old/**',
      'src/legacy/**',
      'src/pages/**'
    ]
  },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  ...vue.configs['flat/essential'],
  {
    files: ['**/*.vue'],
    languageOptions: {
      globals: commonGlobals,
      parserOptions: {
        parser: tseslint.parser,
        ecmaVersion: 'latest',
        sourceType: 'module'
      }
    },
    rules: {
      'no-undef': 'off',
      'no-irregular-whitespace': 'off',
      'no-control-regex': 'off',
      'no-empty': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { args: 'none', ignoreRestSiblings: true }],
      'vue/no-ref-as-operand': 'off',
      'vue/multi-word-component-names': 'off',
      'vue/no-v-html': 'error',
      'vue/max-attributes-per-line': 'off',
      'vue/singleline-html-element-content-newline': 'off',
      'vue/multiline-html-element-content-newline': 'off',
      'vue/html-self-closing': 'off',
      'vue/attributes-order': 'off'
    }
  },
  {
    files: ['**/*.ts'],
    languageOptions: {
      globals: commonGlobals
    },
    rules: {
      'no-undef': 'off',
      'no-irregular-whitespace': 'off',
      'no-control-regex': 'off',
      'no-empty': 'off',
      'no-unused-vars': 'off',
      '@typescript-eslint/no-unused-vars': ['warn', { args: 'none', ignoreRestSiblings: true }]
    }
  },
  {
    files: ['**/*.{js,mjs}'],
    languageOptions: {
      globals: commonGlobals
    },
    rules: {
      'no-undef': 'off',
      'no-irregular-whitespace': 'off',
      'no-control-regex': 'off',
      'no-empty': 'off',
      'no-unused-vars': 'off'
    }
  }
);

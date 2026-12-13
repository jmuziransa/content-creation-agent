// web-only ESLint flat config (the repo-root config lints the API/CLI and
// pulls TypeScript plugins this package doesn't install)
import pluginJs from "@eslint/js";
import pluginReactHooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
  {
    ignores: ["node_modules", ".next", "src/components/ui/**"],
  },
  pluginJs.configs.recommended,
  {
    files: ["**/*.{js,jsx}"],
    languageOptions: {
      globals: { ...globals.browser, ...globals.node },
      parserOptions: { ecmaVersion: "latest", sourceType: "module", ecmaFeatures: { jsx: true } },
    },
    plugins: { "react-hooks": pluginReactHooks },
    rules: {
      "react-hooks/rules-of-hooks": "error",
      "no-unused-vars": ["warn", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],
    },
  },
  {
    // the Base44 export's mock-data file ships verbatim: its unused loop
    // variables belong to the seed shape the studio UI was designed against.
    // Later entries win in flat config, so this override lands last.
    files: ["**/lib/studio/data.js"],
    rules: { "no-unused-vars": "off" },
  },
];

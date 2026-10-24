// @ts-check
import js from "@eslint/js";
import prettier from "eslint-config-prettier";
import simpleImportSort from "eslint-plugin-simple-import-sort";
import globals from "globals";
import tseslint from "typescript-eslint";

/**
 * Architecture rules are enforced here, not just documented
 * (see docs/architecture.md → "Dependency rules").
 */
const CLIMBING_IMPORT = {
  group: ["../../**"],
  message: "Use `@/shared/...` or `@/modules/<name>` instead of climbing directories.",
};
const DEEP_MODULE_IMPORT = {
  group: ["@/modules/*/**"],
  message: "Import another module only through its public index: `@/modules/<name>`.",
};

export default tseslint.config(
  { ignores: ["dist/**", "coverage/**", "node_modules/**"] },

  js.configs.recommended,
  ...tseslint.configs.recommendedTypeChecked,
  {
    languageOptions: {
      globals: globals.node,
      parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname },
    },
    plugins: { "simple-import-sort": simpleImportSort },
    rules: {
      // ── Correctness ──────────────────────────────────────────────────────
      eqeqeq: ["error", "always"],
      "no-console": "error",
      "@typescript-eslint/no-floating-promises": "error",
      "@typescript-eslint/no-misused-promises": ["error", { checksVoidReturn: { arguments: false } }],
      "@typescript-eslint/switch-exhaustiveness-check": "error",
      "@typescript-eslint/no-unused-vars": ["error", { argsIgnorePattern: "^_", varsIgnorePattern: "^_" }],

      // ── Consistency ──────────────────────────────────────────────────────
      "@typescript-eslint/consistent-type-imports": ["error", { fixStyle: "inline-type-imports" }],
      "@typescript-eslint/consistent-type-definitions": ["error", "interface"],
      "simple-import-sort/imports": "error",
      "simple-import-sort/exports": "error",
      "prefer-const": "error",
      "object-shorthand": "error",

      // ── Architecture: modules are black boxes ────────────────────────────
      "no-restricted-imports": ["error", { patterns: [DEEP_MODULE_IMPORT] }],
    },
  },

  // shared/ is the foundation: it must never depend on features or HTTP composition.
  {
    files: ["src/shared/**/*.ts", "src/mail/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            {
              group: ["@/modules/**", "@/http/**"],
              message: "shared/ and mail/ must not depend on modules/ or http/ (callers pass plain data).",
            },
          ],
        },
      ],
    },
  },

  // Inside a module, reach other modules/shared via `@/…`, never `../../`.
  {
    files: ["src/modules/**/*.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            DEEP_MODULE_IMPORT,
            {
              group: ["../../**"],
              message: "Use `@/shared/...` or `@/modules/<name>` instead of climbing directories.",
            },
          ],
        },
      ],
    },
  },

  // Layer rules: controllers talk HTTP ↔ services; services know nothing about HTTP.
  {
    files: ["src/**/*.controller.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          patterns: [
            DEEP_MODULE_IMPORT,
            CLIMBING_IMPORT,
            {
              group: ["**/*.model", "mongoose"],
              message: "Controllers call services, never models/mongoose.",
            },
          ],
        },
      ],
    },
  },
  {
    files: ["src/**/*.service.ts", "src/**/*.repository.ts", "src/**/*.model.ts"],
    rules: {
      "no-restricted-imports": [
        "error",
        {
          paths: [
            { name: "express", message: "Services/repositories/models must be transport-agnostic." },
            { name: "express-fileupload", message: "Use IncomingFile from @/shared/infra/media-storage." },
          ],
          patterns: [DEEP_MODULE_IMPORT, CLIMBING_IMPORT],
        },
      ],
    },
  },

  // Data-level tooling (migrations, seeds) and tests may use models directly.
  {
    files: ["src/database/**/*.ts", "tests/**/*.ts"],
    rules: { "no-restricted-imports": "off" },
  },

  // Operational entry points may print to the terminal.
  {
    files: ["src/cli/**/*.ts", "src/database/**/*.ts", "src/config/env.ts"],
    rules: { "no-console": "off" },
  },

  // Tests: relaxed typing around supertest responses and fixtures.
  {
    files: ["tests/**/*.ts", "vitest.config.mts"],
    rules: {
      "@typescript-eslint/no-unsafe-assignment": "off",
      "@typescript-eslint/no-unsafe-member-access": "off",
      "@typescript-eslint/no-unsafe-argument": "off",
      "@typescript-eslint/no-unsafe-call": "off",
      "@typescript-eslint/no-unsafe-return": "off",
      "@typescript-eslint/no-non-null-assertion": "off",
    },
  },

  {
    files: ["eslint.config.mjs"],
    ...tseslint.configs.disableTypeChecked,
  },

  prettier,

  // Re-enabled after eslint-config-prettier (compatible with Prettier in this mode).
  { rules: { curly: ["error", "multi-line"] } },
);

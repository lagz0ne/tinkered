/** A lint rule's setting, as oxlint takes it. */
type Setting = "error" | "warn" | "off" | readonly ["error", ...unknown[]];
type Rules = Readonly<Record<string, Setting>>;

export declare namespace Preset {
  /** Rules for one place of an app, by the files they are for. */
  type Part = { files: readonly string[]; rules: Rules };
  /** Rules an app leaves out, by glob, then by rule, each with its reason (`tinker.json`, `lint`). */
  type Except = Readonly<Record<string, Readonly<Record<string, string>>>>;
}

const none = { assertionStyle: "never" };

const every = {
  considerDefaultExhaustiveForUnions: false,
  allowDefaultCaseForExhaustiveSwitch: false,
};

const restricted = (object: string, property: string, message: string) => ({
  object,
  property,
  message,
});

/**
 * The rules `tinker check` runs in every app, whatever the app's own config says. A rule is here
 * only when what it finds is wrong code, so an app has nothing to choose: style stays the app's.
 */
export const preset: readonly Preset.Part[] = [
  {
    files: ["**/*.{ts,tsx,mts}"],
    rules: {
      // An answer nobody waits for: its failure is lost.
      "typescript/no-floating-promises": "error",
      "typescript/await-thenable": "error",
      "typescript/ban-ts-comment": ["error", { "ts-expect-error": "allow-with-description" }],
      "typescript/no-for-in-array": "error",
      "typescript/restrict-plus-operands": "error",
      // `_` says that a name is unused on purpose.
      "eslint/no-unused-vars": [
        "error",
        { argsIgnorePattern: "^_", varsIgnorePattern: "^_", caughtErrorsIgnorePattern: "^_" },
      ],
      "eslint/no-self-compare": "error",
      "eslint/no-constant-binary-expression": "error",
      "eslint/array-callback-return": "error",
      "import/no-cycle": "error",
      "tinker/cell-write": "error",
    },
  },
  {
    // The app's own code. Generated files hold casts of their own.
    files: ["src/**/*.{ts,tsx}"],
    rules: {
      "typescript/switch-exhaustiveness-check": ["error", every],
      "typescript/consistent-type-assertions": ["error", none],
      "typescript/no-non-null-assertion": "error",
      "typescript/no-explicit-any": "error",
      // An `any` a library gives goes on with no `any` in the app's text.
      "typescript/no-unsafe-assignment": "error",
      "typescript/no-unsafe-member-access": "error",
      "typescript/no-unsafe-call": "error",
      "typescript/no-unsafe-return": "error",
      "typescript/no-unsafe-argument": "error",
      "typescript/no-misused-promises": "error",
      "typescript/only-throw-error": [
        "error",
        // TanStack Router's redirect and not-found are thrown by its design.
        {
          allow: [
            {
              from: "package",
              name: ["Redirect", "NotFoundError"],
              package: "@tanstack/router-core",
            },
          ],
        },
      ],
      "oxc/no-accumulating-spread": "error",
      "react/jsx-key": "error",
      "react/rules-of-hooks": "error",
      // Outside input comes in at the command (the seam rule).
      "node/no-process-env": "error",
    },
  },
  {
    files: ["src/**/*.server.ts"],
    rules: {
      // An operation has `clock` and `ids`; a test can hold them, and not these.
      "eslint/no-restricted-properties": [
        "error",
        restricted(
          "Date",
          "now",
          "Take `clock` from the operation: `clock.currentTimeMillis()`. If the code also waits, wait with `clock.sleep`, or a still test clock never ends the wait.",
        ),
        restricted(
          "Math",
          "random",
          "Take the random value as a dependency, so a test can give it.",
        ),
      ],
    },
  },
  {
    files: ["tests/**/*.{ts,tsx}"],
    rules: {
      // The second argument is Vitest's message for a failure.
      "vitest/valid-expect": ["error", { maxArgs: 2 }],
      "vitest/no-conditional-expect": "error",
      "vitest/no-focused-tests": "error",
      "vitest/no-disabled-tests": "error",
      "vitest/no-restricted-vi-methods": [
        "error",
        {
          mock: "Give the test's own value by a tag or a capsule.",
          doMock: "Give the test's own value by a tag or a capsule.",
        },
      ],
      "tinker/one-outcome": "error",
    },
  },
];

const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);

/** What the preset gives a rule after its level: a level alone would drop it, and the rule sleeps. */
const optionsOf = (rule: string): readonly unknown[] =>
  preset.flatMap(({ rules }) => (rules[rule] ? [listOf(rules[rule]).slice(1)] : [])).at(-1) ?? [];

/**
 * The overrides that go after the app's own, so no line of the app's config takes a rule away.
 * An exception is a warning: the check asks that it is needed.
 */
export const presetOverrides = (except: Preset.Except) => [
  ...preset,
  ...Object.entries(except).map(([glob, rules]) => ({
    files: [glob],
    rules: Object.fromEntries(
      Object.keys(rules).map((rule) => [rule, ["warn", ...optionsOf(rule)]]),
    ),
  })),
];

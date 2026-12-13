import js from "@eslint/js";
import tseslint from "typescript-eslint";

export default tseslint.config(
  { ignores: ["**/dist/**", "**/node_modules/**", "docs/**", "evidence/**"] },
  js.configs.recommended,
  ...tseslint.configs.recommended,
  {
    // Determinism guard for the authoritative simulation (07 §4, ADR-0002).
    files: ["packages/sim/src/**/*.ts"],
    ignores: ["packages/sim/src/fixed.ts"],
    rules: {
      "no-restricted-globals": ["error", "Date", "performance", "window", "document", "crypto", "setTimeout", "setInterval", "requestAnimationFrame"],
      "no-restricted-properties": [
        "error",
        ...["random", "sqrt", "sin", "cos", "tan", "atan2", "pow", "hypot", "exp", "log", "round", "floor", "ceil", "trunc", "fround"].map((property) => ({
          object: "Math",
          property,
          message: "Sim must be integer-only and deterministic; use helpers in fixed.ts.",
        })),
      ],
      "no-restricted-syntax": [
        "error",
        { selector: "BinaryExpression[operator='/']", message: "Use floorDiv() from fixed.ts; raw division yields floats." },
        { selector: "AssignmentExpression[operator='/=']", message: "Use floorDiv() from fixed.ts." },
        { selector: "Literal[raw=/^\\d*\\.\\d+$/]", message: "No float literals in the sim." },
        { selector: "BinaryExpression[operator='**']", message: "No exponent operator in the sim." },
      ],
    },
  },
);

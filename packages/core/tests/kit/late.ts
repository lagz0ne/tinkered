import type { Data } from "@/main";

/**
 * A schema that stands in for one that loads later (#120). It refuses every value, naming
 * itself, until `fill` hands it the real schema; then it answers as that schema does. `fill`
 * takes only a schema of the stand-in's type, so the compiler checks the tie.
 */
export const late = <T>(label: string) => {
  let real: Data.Schema<T> | undefined;
  const standIn: Data.Schema<T> = {
    "~standard": {
      version: 1,
      vendor: "late",
      validate: (value) =>
        real
          ? real["~standard"].validate(value)
          : { issues: [{ message: `${label}: not loaded` }] },
    },
  };
  const fill = (schema: Data.Schema<T>) => {
    real = schema;
  };

  return Object.assign(standIn, { fill });
};

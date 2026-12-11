import { types, type CustomTypesConfig } from "pg";

function safeInt8(value: string): number | string {
  const number = Number(value);
  return Number.isSafeInteger(number) ? number : value;
}

// Better Auth stores rate-limit timestamps as bigint and adds milliseconds to
// them. pg's default string result makes that addition concatenate instead.
// Scope this override to our pool and retain exact strings for larger integers.
export const studioPgTypes: CustomTypesConfig = {
  getTypeParser(oid, format = "text") {
    return oid === types.builtins.INT8 && format === "text"
      ? safeInt8
      : types.getTypeParser(oid, format);
  },
};

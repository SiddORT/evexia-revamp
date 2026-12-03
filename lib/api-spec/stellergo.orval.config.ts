// Narrow offline generation. Does not start services or run a validation wrapper.
import { defineConfig } from "orval";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const contract = JSON.parse(fs.readFileSync(path.join(__dirname, "openapi.yaml"), "utf8"));
const paths = Object.fromEntries(Object.entries(contract.paths).filter(([route]) =>
  route === "/v1/admin/stellergo" || route.startsWith("/v1/admin/stellergo/")));
const schemas: Record<string, unknown> = {};
function collect(value: unknown) {
  if (Array.isArray(value)) return value.forEach(collect);
  if (!value || typeof value !== "object") return;
  const record = value as Record<string, unknown>;
  if (typeof record.$ref === "string" && record.$ref.startsWith("#/components/schemas/")) {
    const name = record.$ref.split("/").pop()!;
    if (!(name in schemas)) { schemas[name] = contract.components.schemas[name]; collect(schemas[name]); }
  }
  Object.values(record).forEach(collect);
}
collect(paths);
// All accepted photo variants are raw binary, not a Blob/object multipart union.
const input = { target: { openapi: contract.openapi, info: { ...contract.info, title: "Stellergo" },
  paths, components: { schemas, securitySchemes: contract.components.securitySchemes } } };
export default defineConfig({
  stellergoClient: { input, output: {
    target: path.join(root, "lib/api-client-react/src/stellergo-generated/templates.ts"),
    schemas: path.join(root, "lib/api-client-react/src/stellergo-generated/types"),
    client: "fetch", baseUrl: "/api", clean: false, prettier: false,
    override: { fetch: { includeHttpResponseReturnType: false },
      mutator: { path: path.join(root, "lib/api-client-react/src/custom-fetch.ts"), name: "customFetch" } },
  } },
  stellergoZod: { input, hooks: {
    afterAllFilesWrite: `node ${path.join(root, "scripts/finalize-stellergo-contract.mjs")}`,
  }, output: {
    target: path.join(root, "lib/api-zod/src/stellergo-generated/templates.ts"),
    client: "zod", clean: false, prettier: false, override: { zod: { version: 3 } },
  } },
});

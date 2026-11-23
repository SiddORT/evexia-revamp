// Narrow offline generation only. Deliberately does not invoke check wrappers.
import { defineConfig } from "orval";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const contract = JSON.parse(fs.readFileSync(path.join(__dirname, "openapi.yaml"), "utf8"));
const routes = [
  "/v1/admin/immunotherapy-extract-settings/categories",
  "/v1/admin/immunotherapy-extract-settings/bulk/snapshot",
  "/v1/admin/immunotherapy-extract-settings/bulk/save",
];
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
routes.forEach((route) => collect(contract.paths[route]));
const input = { target: {
  openapi: contract.openapi, info: { ...contract.info, title: "ExtractBulk" },
  servers: contract.servers,
  paths: Object.fromEntries(routes.map((route) => [route, contract.paths[route]])),
  components: { schemas },
} };
export default defineConfig({
  extractBulkClient: { input, output: {
    target: path.join(root, "lib/api-client-react/src/extract-bulk-generated/bulk.ts"),
    client: "react-query", mode: "split", baseUrl: "/api", clean: true, prettier: false,
    override: {
      fetch: { includeHttpResponseReturnType: false },
      mutator: { path: path.join(root, "lib/api-client-react/src/custom-fetch.ts"), name: "customFetch" },
    },
  } },
  extractBulkZod: { input, output: {
    target: path.join(root, "lib/api-zod/src/extract-bulk-generated/bulk.ts"),
    client: "zod", mode: "split", clean: true, prettier: false,
    override: { zod: { version: 3 } },
  } },
});

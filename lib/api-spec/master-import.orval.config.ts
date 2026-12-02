// Offline source generation only: no application imports, startup or checks.
import { defineConfig } from "orval";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const contract = JSON.parse(fs.readFileSync(path.join(__dirname, "openapi.yaml"), "utf8"));
const masters = new Set(["zones", "storage-locations", "courier-partners", "product-categories",
  "headquarters", "designations", "languages", "mrs", "doctors", "patients", "vendors",
  "allergens", "products", "sales-targets", "opening-balances", "pricing-rules"]);
const paths = Object.fromEntries(Object.entries(contract.paths).filter(([route]) => {
  const master = route.split("/")[3];
  return masters.has(master) && (route.includes("/import/") ||
    (master === "products" && route.includes("reconcil")));
}).map(([route, value]) => {
  const copy = structuredClone(value) as any;
  if (copy.post?.requestBody?.content?.["multipart/form-data"]) {
    delete copy.post.requestBody.content["application/octet-stream"];
  }
  return [route, copy];
}));
const input = { target: { ...contract, paths } };
const out = path.join(root, "generated-artifacts/master-import-codegen");
export default defineConfig({
  client: { input, output: {
    target: path.join(out, "api.ts"), client: "react-query", mode: "split",
    baseUrl: "/api", clean: true, prettier: false,
    override: { fetch: { includeHttpResponseReturnType: false } },
  } },
  validators: { input, output: {
    target: path.join(out, "zod/api.ts"), schemas: { path: path.join(out, "zod/types"), type: "typescript" },
    client: "zod", mode: "split", clean: true, prettier: false, indexFiles: false,
    override: { zod: { version: 3, coerce: {
      query: ["boolean", "number", "string"], param: ["boolean", "number", "string"],
      body: ["bigint", "date"], response: ["bigint", "date"],
    } }, useDates: true, useBigInt: true },
  } },
});

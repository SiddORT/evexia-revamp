// Narrow offline generation only: no application imports or validation wrappers.
import { defineConfig } from "orval";
import fs from "node:fs";
import path from "node:path";

const root = path.resolve(__dirname, "../..");
const contract = JSON.parse(fs.readFileSync(path.join(__dirname, "openapi.yaml"), "utf8"));
const routes = ["export", "sample", "import/review", "import/commit", "import/recover"]
  .map((suffix) => `/v1/admin/pricing-rules/combinations/${suffix}`);
const schemas = Object.fromEntries(Object.entries(contract.components.schemas)
  .filter(([name]) => name.startsWith("PricingTransfer")));
const paths = Object.fromEntries(routes.map((route) => [route, structuredClone(contract.paths[route])]));
// Preserve both server formats; generate the browser's supported multipart
// representation, not Orval's invalid Blob/object union serialization.
for (const route of Object.values(paths) as any[]) {
  if (route.post?.requestBody?.content?.["multipart/form-data"]) {
    delete route.post.requestBody.content["application/octet-stream"];
  }
}
const input = { target: { openapi: contract.openapi, info: { ...contract.info, title: "PricingTransferApi" },
  paths, components: { schemas, securitySchemes: contract.components.securitySchemes } } };
export default defineConfig({
  pricingTransferClient: { input, output: {
    target: path.join(root, "lib/api-client-react/src/pricing-transfer-generated/transfer.ts"),
    client: "react-query", mode: "split", baseUrl: "/api", clean: true, prettier: false,
    override: { fetch: { includeHttpResponseReturnType: false },
      operations: {
        exportExactPricingRules: { requestOptions: { responseType: "blob" } },
        downloadPricingRulesSample: { requestOptions: { responseType: "blob" } },
      },
      mutator: { path: path.join(root, "lib/api-client-react/src/custom-fetch.ts"), name: "customFetch" } },
  } },
  pricingTransferZod: { input, output: {
    target: path.join(root, "lib/api-zod/src/pricing-transfer-generated/transfer.ts"),
    client: "zod", mode: "split", clean: true, prettier: false, override: { zod: { version: 3 } },
  } },
});

// Offline generation into ignored staging; no build or verification commands.
import base from "./orval.config";
import path from "node:path";
const stage = path.resolve(__dirname, "../../generated-artifacts/box-label-codegen");
export default {
  react: {
    ...base["api-client-react"],
    output: { ...base["api-client-react"].output, workspace: `${stage}/react`,
      target: "api.ts", clean: false, prettier: false },
  },
  zod: {
    ...base.zod,
    output: { ...base.zod.output, workspace: `${stage}/zod`,
      target: "api.ts", schemas: { path: "types", type: "typescript" },
      clean: false, prettier: false },
  },
};

// Offline staging only: no checks, runtime startup or schema activation.
import base from "./orval.config";
import path from "node:path";
const stage = path.resolve(__dirname, "../../generated-artifacts/finished-codegen");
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

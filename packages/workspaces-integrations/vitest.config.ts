import { defineConfig } from "vitest/config";

// Own config so the dashboard's root vitest.config.ts is not picked up.
export default defineConfig({ test: { environment: "node", include: ["test/**/*.test.ts"] } });

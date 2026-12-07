import { bindings, defineConfig, defineWorker } from "cf/config";

export default defineConfig({
  worker: defineWorker({
    name: "exam-prep-hub",
    entrypoint: "vinext/server/fetch-handler",
    compatibilityDate: "2026-12-07",
    compatibilityFlags: ["nodejs_compat"],
    observability: {
      enabled: true,
      logs: { enabled: true },
      traces: { enabled: true },
    },
    assets: {
      htmlHandling: "none",
      notFoundHandling: "none",
      runWorkerFirst: ["/*", "!/_next/static/*", "!/*/_next/static/*"],
    },
    env: {
      ASSETS: bindings.assets(),
      DB: bindings.d1({
        id: "ccfb179f-b789-4744-aecf-78bf95b13e83",
        name: "exam-prep-db",
      }),
    },
  }),
});

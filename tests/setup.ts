import { vi } from "vitest";

// Env must be set before any src module is imported (config/env.ts parses on import).
Object.assign(process.env, {
  NODE_ENV: "test",
  MONGO_URI: "mongodb://placeholder", // replaced per file by the in-memory server
  MONGO_DB_NAME: "portfolio_test",
  PORTFOLIO_URL: "http://localhost:5173",
  DASHBOARD_URL: "http://localhost:5174",
  CLOUDINARY_CLOUD_NAME: "test",
  CLOUDINARY_API_KEY: "test",
  CLOUDINARY_API_SECRET: "test",
  JWT_SECRET_KEY: "test-secret-test-secret-test-secret-123456",
  SMTP_MAIL: "test@example.com",
  SMTP_PASSWORD: "test",
});
delete process.env.LEGACY_PUBLIC_TENANT_ID;

// External services are never called from tests.
vi.mock("../src/services/media.service", async (importOriginal) => {
  const actual = await importOriginal<typeof import("../src/services/media.service")>();
  let n = 0;
  return {
    ...actual,
    mediaService: {
      upload: vi.fn(async (_file: unknown, target: { tenantId: string; kind: string }) => {
        const public_id = `${actual.tenantFolder(target.tenantId, target.kind as never)}/fake-${++n}`;
        return { public_id, url: `https://cdn.test/${public_id}` };
      }),
      remove: vi.fn(async () => undefined),
      withUpload: actual.mediaService.withUpload,
    },
  };
});

vi.mock("../src/services/mail.service", () => ({
  mailService: { send: vi.fn(async () => undefined) },
}));

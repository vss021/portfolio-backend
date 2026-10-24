import { vi } from "vitest";

import type * as MediaStorageModule from "@/shared/infra/media-storage";

// Env must be set before any src module is imported (config/env.ts parses on import).
Object.assign(process.env, {
  NODE_ENV: "test",
  MONGO_URI: "mongodb://placeholder", // each test file connects to its own in-memory server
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
vi.mock("@/shared/infra/media-storage", async (importOriginal) => {
  const actual = await importOriginal<typeof MediaStorageModule>();
  let n = 0;
  const mediaStorage = {
    upload: vi.fn(
      async (
        _file: unknown,
        target: { tenantId: string; kind: Parameters<typeof actual.tenantFolder>[1] },
      ) => {
        const public_id = `${actual.tenantFolder(target.tenantId, target.kind)}/fake-${++n}`;
        return Promise.resolve({ public_id, url: `https://cdn.test/${public_id}` });
      },
    ),
    remove: vi.fn(async (_publicId?: string | null, _tenantId?: string) => Promise.resolve()),
    withUpload: async <R>(
      tenantId: string,
      upload: () => Promise<{ public_id: string; url: string }>,
      persist: (m: { public_id: string; url: string }) => Promise<R>,
    ) => {
      const media = await upload();
      try {
        return await persist(media);
      } catch (err) {
        await mediaStorage.remove(media.public_id, tenantId);
        throw err;
      }
    },
  };
  return { ...actual, mediaStorage };
});

vi.mock("@/shared/infra/mailer", () => ({
  mailer: { send: vi.fn(async () => Promise.resolve()) },
}));

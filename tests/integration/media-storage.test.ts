import { v2 as cloudinary } from "cloudinary";
import { afterEach, describe, expect, it, vi } from "vitest";

import type * as MediaStorageModule from "@/shared/infra/media-storage";

// tests/setup.ts mocks the module globally; this file exercises the real adapter.
const load = async () =>
  (await vi.importActual<typeof MediaStorageModule>("@/shared/infra/media-storage")).mediaStorage;

afterEach(() => vi.restoreAllMocks());

describe("media storage adapter", () => {
  it("turns a provider rejection (plain object) into a 502 STORAGE_UNAVAILABLE ApiError", async () => {
    const mediaStorage = await load();
    vi.spyOn(cloudinary.uploader, "upload").mockRejectedValueOnce({
      error: { message: "Invalid cloud_name", http_code: 401 },
    });

    await expect(
      mediaStorage.upload({ tempFilePath: "unused" } as never, { tenantId: "t1", kind: "skills" }),
    ).rejects.toMatchObject({ code: "STORAGE_UNAVAILABLE", statusCode: 502 });
  });

  it("still returns the stored file on success", async () => {
    const mediaStorage = await load();
    vi.spyOn(cloudinary.uploader, "upload").mockResolvedValueOnce({
      public_id: "tenants/t1/skills/abc",
      secure_url: "https://res.cloudinary.com/x/abc.svg",
    } as never);

    await expect(
      mediaStorage.upload({ tempFilePath: "unused" } as never, { tenantId: "t1", kind: "skills" }),
    ).resolves.toEqual({ public_id: "tenants/t1/skills/abc", url: "https://res.cloudinary.com/x/abc.svg" });
  });
});

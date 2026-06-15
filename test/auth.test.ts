import { describe, expect, it } from "vitest"
import { createSession, userKey, verifySession } from "../src/auth/crypto"

describe("FieldArt authentication", () => {
  it("derives stable, distinct user identities", async () => {
    expect(await userKey("issuer", "subject")).toBe(await userKey("issuer", "subject"))
    expect(await userKey("issuer", "subject")).not.toBe(await userKey("issuer", "other"))
  })

  it("signs and verifies sessions", async () => {
    const token = await createSession("test-secret-at-least-32-bytes-long", "user-1")
    expect(await verifySession("test-secret-at-least-32-bytes-long", token)).toBe("user-1")
    expect(await verifySession("wrong-secret-at-least-32-bytes-long", token)).toBeUndefined()
  })
})

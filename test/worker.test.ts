import { exports } from "cloudflare:workers"
import { describe, expect, it } from "vitest"

describe("FieldArt Worker", () => {
  it("responds to health checks", async () => {
    const response = await exports.default.fetch("http://fieldart.test/health")
    expect(await response.json()).toEqual({ ok: true })
  })

  it("runs an OpenCode V2 prompt inside a user Durable Object", async () => {
    const response = await exports.default.fetch("http://fieldart.test/api/opencode/prompt", {
      method: "POST",
      headers: {
        "content-type": "application/json",
        "x-fieldart-user": crypto.randomUUID(),
      },
      body: JSON.stringify({ text: "Say hello" }),
    })

    expect(response.status).toBe(200)
    const result = await response.json<{
      sessionID: string
      eventTypes: string[]
      messages: Array<{ type: string; content?: Array<{ type: string; text?: string }> }>
    }>()
    expect(result.sessionID).toMatch(/^ses_/)
    expect(result.eventTypes).toContain("session.next.prompt.admitted")
    expect(result.eventTypes).toContain("session.next.step.ended")
    expect(result.messages).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ type: "user" }),
        expect.objectContaining({
          type: "assistant",
          content: expect.arrayContaining([
            expect.objectContaining({ type: "text", text: "Hello from OpenCode in workerd!" }),
          ]),
        }),
      ]),
    )
  })
})

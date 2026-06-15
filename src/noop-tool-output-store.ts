import { Effect, Layer } from "effect"
import { ToolOutputStore } from "@opencode-ai/core/tool-output-store"

export const NoopToolOutputStore = Layer.succeed(
  ToolOutputStore.Service,
  ToolOutputStore.Service.of({
    limits: () => Effect.succeed({ maxLines: Number.MAX_SAFE_INTEGER, maxBytes: Number.MAX_SAFE_INTEGER }),
    bound: (input) => Effect.succeed({ output: input.output, outputPaths: [] }),
    cleanup: () => Effect.void,
  }),
)

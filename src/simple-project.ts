import { Effect, Layer } from "effect"
import { Project } from "@opencode-ai/core/project"
import { AbsolutePath } from "@opencode-ai/core/schema"

export const workspaceDirectory = AbsolutePath.make("/workspace")

export const SimpleProject = Layer.succeed(
  Project.Service,
  Project.Service.of({
    directories: () => Effect.succeed([{ directory: workspaceDirectory, type: "main" as const }]),
    resolve: (directory) =>
      Effect.succeed({
        id: Project.ID.global,
        directory,
      }),
    commit: () => Effect.void,
  }),
)

import { Effect, Layer, ManagedRuntime, Stream } from "effect"
import { Auth, LLMClient, Model } from "@opencode-ai/llm"
import { RequestExecutor } from "@opencode-ai/llm/route"
import * as OpenAIResponses from "@opencode-ai/llm/protocols/openai-responses"
import { FetchHttpClient } from "effect/unstable/http"
import { EventV2 } from "@opencode-ai/core/event"
import { PermissionV2 } from "@opencode-ai/core/permission"
import { SessionV2 } from "@opencode-ai/core/session"
import { Location } from "@opencode-ai/core/location"
import { Prompt } from "@opencode-ai/core/session/prompt"
import { SessionProjector } from "@opencode-ai/core/session/projector"
import { SessionExecution } from "@opencode-ai/core/session/execution"
import { SessionRunCoordinator } from "@opencode-ai/core/session/run-coordinator"
import * as SessionRunnerLLM from "@opencode-ai/core/session/runner/llm"
import { SessionRunnerModel } from "@opencode-ai/core/session/runner/model"
import { SessionStore } from "@opencode-ai/core/session/store"
import { AgentV2 } from "@opencode-ai/core/agent"
import { Config } from "@opencode-ai/core/config"
import { ToolRegistry } from "@opencode-ai/core/tool/registry"
import { ApplicationTools } from "@opencode-ai/core/tool/application-tools"
import { SystemContextRegistry } from "@opencode-ai/core/system-context/registry"
import { SystemContext } from "@opencode-ai/core/system-context"
import { SkillGuidance } from "@opencode-ai/core/skill/guidance"
import { ReferenceGuidance } from "@opencode-ai/core/reference/guidance"
import { NoopToolOutputStore } from "./noop-tool-output-store"
import { SimpleProject, workspaceDirectory } from "./simple-project"
import * as OpenCodeDatabase from "./database/opencode-database"
import { ChatGPTCredentialManager } from "./auth/chatgpt-credential"
import { ChatGPTCloudflareCookies } from "./auth/chatgpt-cloudflare-cookies"

const client = (storage: DurableObjectStorage) => {
  const cookies = new ChatGPTCloudflareCookies(storage)
  const cookieFetch = Object.assign(
    async (input: Parameters<typeof fetch>[0], init?: Parameters<typeof fetch>[1]) => {
      const url = input instanceof Request ? input.url : input.toString()
      return url.startsWith("https://chatgpt.com/") ? cookies.fetch(url, init) : fetch(input, init)
    },
    { preconnect: fetch.preconnect },
  ) satisfies typeof fetch
  const executor = RequestExecutor.defaultLayer.pipe(
    Layer.provide(Layer.succeed(FetchHttpClient.Fetch, cookieFetch)),
  )
  return LLMClient.layer.pipe(Layer.provide(executor))
}

const permission = Layer.succeed(
  PermissionV2.Service,
  PermissionV2.Service.of({
    assert: () => Effect.die("unused"),
    ask: () => Effect.die("unused"),
    reply: () => Effect.die("unused"),
    get: () => Effect.die("unused"),
    forSession: () => Effect.die("unused"),
    list: () => Effect.die("unused"),
  }),
)

export const layer = (storage: DurableObjectStorage, secret: string) => {
  const database = OpenCodeDatabase.layer(storage)
  const events = EventV2.layer.pipe(Layer.provide(database))
  const projector = SessionProjector.layer.pipe(Layer.provide(events), Layer.provide(database))
  const store = SessionStore.layer.pipe(Layer.provide(database))
  const registry = ToolRegistry.layer.pipe(
    Layer.provide(permission),
    Layer.provide(ApplicationTools.layer),
    Layer.provide(NoopToolOutputStore),
  )
  const credentials = new ChatGPTCredentialManager(storage, secret)
  const modelResolver = SessionRunnerModel.layerWith((session) =>
    Effect.promise(async () => {
      const credential = await credentials.current()
      const auth = Auth.bearer(credential.access).andThen(Auth.headers({
        ...(credential.accountID ? { "ChatGPT-Account-Id": credential.accountID } : {}),
        originator: "codex_cli_rs",
        "User-Agent": "codex_cli_rs/0.138.0 (Mac OS 15; arm64)",
        "session-id": session.id,
      }))
      return Model.make({
        id: "gpt-5.5",
        provider: "openai",
        route: OpenAIResponses.route.with({
          endpoint: { baseURL: "https://chatgpt.com/backend-api/codex" },
          auth,
          limits: { context: 400_000, output: 128_000 },
          providerOptions: {
            openai: {
              store: false,
              reasoningEffort: "medium",
              reasoningSummary: "auto",
              include: ["reasoning.encrypted_content"],
              textVerbosity: "low",
            },
          },
        }),
      })
    }),
  )
  const skillGuidance = Layer.succeed(
    SkillGuidance.Service,
    SkillGuidance.Service.of({ load: () => Effect.succeed(SystemContext.empty) }),
  )
  const referenceGuidance = Layer.succeed(
    ReferenceGuidance.Service,
    ReferenceGuidance.Service.of({ load: () => Effect.succeed(SystemContext.empty) }),
  )
  const location = Location.layer({ directory: workspaceDirectory }).pipe(Layer.provide(SimpleProject))
  const config = Layer.succeed(Config.Service, Config.Service.of({ entries: () => Effect.succeed([]) }))
  const runner = SessionRunnerLLM.layer.pipe(
    Layer.provide(database),
    Layer.provide(store),
    Layer.provide(events),
    Layer.provide(client(storage)),
    Layer.provide(registry),
    Layer.provide(modelResolver),
    Layer.provide(SystemContextRegistry.layer),
    Layer.provide(location),
    Layer.provide(AgentV2.layer),
    Layer.provide(skillGuidance),
    Layer.provide(referenceGuidance),
    Layer.provide(config),
  )
  const coordinator = SessionRunCoordinator.layer.pipe(Layer.provide(runner))
  const execution = Layer.effect(
    SessionExecution.Service,
    SessionRunCoordinator.Service.pipe(
      Effect.map((value) =>
        SessionExecution.Service.of({ resume: value.run, wake: value.wake, interrupt: value.interrupt }),
      ),
    ),
  ).pipe(Layer.provide(coordinator))
  const sessions = SessionV2.layer.pipe(
    Layer.provide(events),
    Layer.provide(database),
    Layer.provide(store),
    Layer.provide(SimpleProject),
    Layer.provide(execution),
  )
  return Layer.mergeAll(sessions, projector, events, database)
}

export type Runtime = ManagedRuntime.ManagedRuntime<SessionV2.Service, never>
export const make = (storage: DurableObjectStorage, secret: string): Runtime =>
  ManagedRuntime.make(layer(storage, secret) as any) as Runtime

export const runPrompt = (text: string) =>
  Effect.gen(function* () {
    const sessions = yield* SessionV2.Service
    const session = yield* sessions.create({ location: { directory: workspaceDirectory } })
    yield* sessions.prompt({ sessionID: session.id, prompt: Prompt.fromUserMessage({ text }), resume: false })
    yield* sessions.resume(session.id)
    const events = Array.from(
      yield* sessions.events({ sessionID: session.id }).pipe(
        Stream.takeUntil((item) => item.event.type === "session.next.step.ended"),
        Stream.runCollect,
      ),
    )
    return { session, events, messages: yield* sessions.messages({ sessionID: session.id, order: "asc" }) }
  })

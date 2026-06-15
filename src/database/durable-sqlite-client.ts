import * as Context from "effect/Context"
import * as Effect from "effect/Effect"
import * as Exit from "effect/Exit"
import * as Layer from "effect/Layer"
import * as Stream from "effect/Stream"
import * as Reactivity from "effect/unstable/reactivity/Reactivity"
import * as Client from "effect/unstable/sql/SqlClient"
import type { Connection } from "effect/unstable/sql/SqlConnection"
import { classifySqliteError, SqlError } from "effect/unstable/sql/SqlError"
import * as Statement from "effect/unstable/sql/Statement"

const sqlError = (cause: unknown) =>
  new SqlError({
    reason: classifySqliteError(cause, {
      message: "Failed to execute Durable Object SQLite statement",
      operation: "execute",
    }),
  })

const normalize = (value: unknown): ArrayBuffer | string | number | null => {
  if (value === null || typeof value === "string" || typeof value === "number" || value instanceof ArrayBuffer) {
    return value
  }
  if (typeof value === "boolean") return value ? 1 : 0
  if (ArrayBuffer.isView(value)) {
    return value.buffer.slice(value.byteOffset, value.byteOffset + value.byteLength) as ArrayBuffer
  }
  throw new TypeError(`Unsupported SQLite binding: ${typeof value}`)
}

export const layer = (storage: DurableObjectStorage) => {
  const make = Effect.gen(function* () {
    const run = (query: string, params: ReadonlyArray<unknown> = []) =>
      Effect.try({
        try: () => storage.sql.exec(query, ...params.map(normalize)).toArray(),
        catch: sqlError,
      })
    const values = (query: string, params: ReadonlyArray<unknown> = []) =>
      Effect.try({
        try: () => Array.from(storage.sql.exec(query, ...params.map(normalize)).raw()),
        catch: sqlError,
      })
    const connection: Connection = {
      execute(query, params, transformRows) {
        return transformRows ? Effect.map(run(query, params), transformRows) : run(query, params)
      },
      executeRaw: run,
      executeValues: values,
      executeUnprepared(query, params, transformRows) {
        return this.execute(query, params, transformRows)
      },
      executeStream(query, params, transformRows) {
        return Stream.unwrap(this.execute(query, params, transformRows).pipe(Effect.map(Stream.fromIterable)))
      },
    }
    return yield* Client.make({
      acquirer: Effect.succeed(connection),
      compiler: Statement.makeCompilerSqlite(),
      transactionAcquirer: Effect.succeed(connection),
      spanAttributes: [["db.system.name", "sqlite"]],
    })
  })
  return Layer.effect(Client.SqlClient, make).pipe(Layer.provide(Reactivity.layer))
}

export const runTransaction = <A, E, R>(
  storage: DurableObjectStorage,
  effect: Effect.Effect<A, E, R>,
): Effect.Effect<A, E | SqlError, R> =>
  Effect.withFiber((fiber) =>
    Effect.try({
      try: () => {
        const rollback = Symbol("rollback")
        let result: Exit.Exit<A, E> | undefined
        try {
          storage.transactionSync(() => {
            result = Effect.runSyncExit(
              Effect.provideContext(effect, fiber.context as Context.Context<R>) as Effect.Effect<A, E>,
            )
            if (Exit.isFailure(result)) throw rollback
          })
        } catch (cause) {
          if (cause !== rollback) throw cause
        }
        if (!result) throw new Error("Durable Object transaction produced no result")
        return result
      },
      catch: sqlError,
    }).pipe(Effect.flatMap((exit) => exit)),
  ) as Effect.Effect<A, E | SqlError, R>

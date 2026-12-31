---
name: elixir-phoenix-best-practices
description: Elixir and Phoenix best practices. Use when reading or editing any .ex, .exs, or .heex file.
paths: ["**/*.ex", "**/*.exs", "**/*.heex"]
disable-model-invocation: true
---

# Elixir and Phoenix best practices

Apply the **type-system-discipline** and **boundary-discipline** principle skills first. The rules below turn them into Elixir, OTP, Ecto, and Phoenix practice.

| Rule | Summary |
|------|---------|
| Tagged variants | Model variants as tagged tuples (`{:ok, value}`, `{:error, reason}`), atoms from a closed set, or structs matched by module. Not a map of booleans and optional keys that lets contradictory states exist. Related booleans become one atom field, or an `Ecto.Enum`. |
| Semantic structs | When two values share a primitive type but mean different things, give each its own struct, built by one constructor that validates. Match `%UserId{}` downstream. `@opaque` hides the representation when the struct is not enough. |
| Constructive modeling | Build the shape so the illegal value can't be written. `[head \| tail]` in the function head for non-empty, a list of `{a, b}` tuples for pairs, `start` plus `duration` for a range. Not a runtime check every caller repeats. |
| Simplest total signature | Keep a plain list while every operation on it stays total. Strengthen the input, or return `nil` or `{:error, reason}`, only where the loose type forces a `!` call, a `nil` that callers forget, or a "should never happen" raise. |
| Pattern match, don't assert | Function heads first, then `case`, then `with` for a chain of tagged results. Read required map keys with `map.key` or a pattern, never `map[:key]`, which returns `nil` for a missing key. |
| Exhaustiveness | Leave out the catch-all clause on a closed set of variants, so a new variant fails loudly with `FunctionClauseError` or `CaseClauseError`. A `_ ->` clause hides it. |
| Parse at the boundary | External data (params, JSON, config, env, CLI args, socket payloads) is parsed once where it enters, into a struct or domain value. Ecto changesets are the parse layer for form and API input. `cast/4` is for external data. `change/2` and `put_change/3` are for internal, trusted data. Inside, trust the struct. |
| One schema owns the shape | When an Ecto schema, protobuf, or OpenAPI spec owns a shape, build on it (`%User{}`, `User.t()`) instead of a parallel map or struct that drifts. |
| Expected errors are values | Return `{:error, reason}` with a reason callers branch on. Raise for bugs. Rescue only exceptions from external code, and name the exception types (`rescue e in [Jason.DecodeError]`). Never `rescue _ ->`. |
| Assertive matches | Match the cases you know (`{:error, :not_found}`) instead of `_ -> :error`. In LiveView, match `{:error, %Ecto.Changeset{}}` explicitly so form errors still render. |
| No dynamic atoms | Never `String.to_atom/1` on external input. Map known strings to atoms explicitly. If you use `String.to_existing_atom/2` (Elixir 1.21+) or `String.to_existing_atom/1`, restrict the result to the expected values and handle `ArgumentError`, because an existing atom may still be invalid for this field. |
| Keyword or struct options | Pass options as a keyword list, and several related values as a struct or map, so call sites read without counting positions. |
| Processes need a runtime reason | Start a process for state, concurrency, or isolation, never to organize code. Supervise every long-lived process. Keep messages small, because sending them usually copies their contents; large binaries are shared by reference within the same node. |
| Contexts own their data | Business logic lives in context functions. Controllers and LiveViews translate HTTP and events and stay thin. Never pass the socket into business logic. A context does not query another context's schema through `Repo`. |
| Database rules | Pin values in queries (`^value`). Never use `:float` for money. Back uniqueness and foreign keys with database constraints, not only changeset validations. Preload collections instead of querying in a loop. |
| LiveView lifecycle | On an initial page load, `mount/3` runs twice, so load data with `assign_async` or guard with `connected?/1`. Subscribe to PubSub only when `connected?/1`. Use streams for large lists. Authorize in every `handle_event`. |
| Jobs are idempotent | Oban jobs store IDs with string keys, never structs, and are safe to run twice. |
| Real tests | ExUnit with `async: true` unless the test touches global state. Use the SQL sandbox for database tests. Mock only external boundaries, through a behaviour (Mox). Wait with `assert_receive`, never `Process.sleep/1`. |
| Checks | Run `mix format --check-formatted`, `mix compile --warnings-as-errors`, `mix credo` when the project uses it, and `mix test`. On Elixir 1.20+, the compiler type-checks every module and fails a warnings-as-errors build when it can prove a type violation. The type system is gradual: it doesn't catch every type error, and it doesn't enforce user-written `@spec` declarations. Run `mix dialyzer` when the project configures it. |
| Structured telemetry | Use `Logger` with metadata, or `:telemetry` events, with enough context to debug from an id. No `IO.inspect/1` or `dbg/1` in shipped code. |

Examples: `references/patterns.md`.

Adapted from Oliver Kriska's [claude-elixir-phoenix](https://github.com/oliver-kriska/claude-elixir-phoenix) (MIT, Copyright (c) 2025-2026 Oliver Kriska). See `LICENSE-claude-elixir-phoenix`.

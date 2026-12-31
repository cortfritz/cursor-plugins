---
name: principle-type-system-discipline
description: "Apply when designing types, structs, or data shapes, reviewing a function signature, or writing code in any language. Make illegal states unrepresentable, give semantic primitives their own type, parse external data at boundaries, exhaust variants, derive from authoritative schemas."
disable-model-invocation: true
---

# Type System Discipline

In Claude Code, read [the Claude Code adapter](../../docs/harness/claude-code.md) once per session before you follow this skill. It maps the Cursor names in pstack skills to Claude Code.

Make the type checker, the compiler, or the shape of the data itself reject impossible states, mismatched primitives, and unhandled variants.

- **Give semantic primitives their own type.** If two arguments share a primitive type but mean different things, give each its own type, such as a distinct struct. Validate once at creation.
- **External data is untyped until parsed.** JSON, RPC payloads, CLI args, config, environment variables, and database rows go through a parse function at the boundary that returns the typed model. Where that parse happens, and why nothing re-validates after it, is the **boundary-discipline** principle skill.
- **Exhaust variants.** Handle every variant of a closed set explicitly, and leave out the catch-all, so an unhandled variant raises instead of falling through. In Elixir, the compiler doesn't guarantee this check; add a test that covers every variant, for example by iterating over `Ecto.Enum.values/2`.
- **Derive types from authoritative schemas.** When a schema file owns a shape, derive the type from it instead of hand-rolling a parallel one.

For Elixir, Phoenix, and Ecto syntax, see the **elixir-phoenix-best-practices** skill.

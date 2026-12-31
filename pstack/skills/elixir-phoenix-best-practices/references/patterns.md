# Elixir and Phoenix patterns

Code examples for the rules in `SKILL.md`. The underlying principles are language-agnostic. See the **type-system-discipline** and **boundary-discipline** principle skills.

Adapted from Oliver Kriska's [claude-elixir-phoenix](https://github.com/oliver-kriska/claude-elixir-phoenix) (MIT, Copyright (c) 2025-2026 Oliver Kriska). See `../LICENSE-claude-elixir-phoenix`.

## Tagged variants

Model variants with a tag, so impossible combinations can't be represented.

```elixir
# Don't. Boolean plus optional fields lets contradictory states exist.
%{loading: true, diff: nil, error: nil}

# Do. Only valid states exist.
:loading
{:ready, diff}
{:error, reason}
```

Related booleans become one atom:

```elixir
# Don't
%{is_admin: true, is_editor: false, is_viewer: false}

# Do
%{role: :admin}
# In a schema: field :role, Ecto.Enum, values: [:admin, :editor, :viewer]
```

When each variant carries different fields, use one struct per variant and match on the module (`%Circle{}`, `%Rect{}`).

## Semantic structs

Give a primitive that means something specific its own struct. Validate once in the constructor. Downstream code matches the struct.

```elixir
defmodule AgentId do
  @enforce_keys [:value]
  defstruct [:value]

  @type t :: %__MODULE__{value: String.t()}

  @uuid ~r/\A[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}\z/

  @spec parse(term()) :: {:ok, t()} | {:error, :invalid_agent_id}
  def parse(input) when is_binary(input) do
    if Regex.match?(@uuid, input),
      do: {:ok, %__MODULE__{value: input}},
      else: {:error, :invalid_agent_id}
  end

  def parse(_input), do: {:error, :invalid_agent_id}
end

def focus_agent(%AgentId{} = id) do
  # input is trusted
end
```

Don't build the struct literally outside its constructor. Declare `@opaque t :: %__MODULE__{...}` if other modules shouldn't depend on its fields.

## Constructive modeling

Build the shape from parts that are all legal instead of restricting a loose shape with runtime checks.

Non-empty, by matching the head and tail:

```elixir
# Don't: a list plus a check every caller must repeat
def pick_winner(entries) do
  if entries == [], do: raise("no entries")
  Enum.random(entries)
end

# Do: an empty list doesn't match
def pick_winner([_ | _] = entries), do: Enum.random(entries)
```

Pairs, as a list of two-tuples, `[{a, b}]`. A flat list of odd length can't be read as pairs without a leftover.

A time range, as start plus duration:

```elixir
# Don't: a comment holds the invariant
defmodule TimeRange do
  # start <= end
  defstruct [:start, :end]
end

# Do: one stored duration; the constructor rejects a negative one
defmodule TimeRange do
  @enforce_keys [:start, :duration]
  defstruct [:start, :duration]
end
```

Build ranges through one constructor that rejects negative durations, and derive the end when needed. Keep `duration` a plain `Duration` or integer. Give it its own struct only if a raw number could be passed where a duration is expected, not by reflex.

## Simplest total signature

Don't strengthen everything. Keep a plain list when every operation on it is total:

```elixir
# [] sums to 0, fine
def sum(xs), do: Enum.sum(xs)
```

Strengthen when the loose type forces a lie at a use site. The tells are a `!` call, a `nil` nobody handles, and a "should never happen" raise:

```elixir
# Don't: raises on an empty list, far from the caller
def newest_session(sessions), do: hd(sessions)

# Do: the empty list doesn't match, and the caller sees it in the head
def newest_session([newest | _older]), do: newest
```

Returning `nil` or `{:error, :no_sessions}` is the other total signature, when an empty list is a legitimate input.

## Pattern match, don't assert

```elixir
def process(%{status: :active} = user), do: activate(user)
def process(%{status: :inactive} = user), do: deactivate(user)

# with for a chain of tagged results
with {:ok, user} <- get_user(id),
     {:ok, order} <- create_order(user) do
  {:ok, order}
end
```

Use `with` for two or more steps. For one step, `case` is clearer. Normalize errors in helpers instead of writing a long `else` block.

Required keys:

```elixir
# Don't: nil when :email is missing, and the bug shows up later
email = user[:email]

# Do: raises KeyError at the mistake, or match the key
email = user.email
def deliver(%{email: email}), do: ...
```

Use `map[:key]` only for keys that are truly optional.

## Exhaustiveness

```elixir
# Don't: a new status silently falls through
case order.status do
  :draft -> edit(order)
  :paid -> ship(order)
  _ -> :noop
end

# Do: a new status raises CaseClauseError in tests
case order.status do
  :draft -> edit(order)
  :paid -> ship(order)
  :cancelled -> :noop
end
```

On Elixir 1.20+, `mix compile` warns when it can prove a clause can never match, and `mix compile --warnings-as-errors` fails the build on that warning. It doesn't warn when a `case` or function omits a variant declared only in a `@type`, so add tests that cover every variant.

## Parse at the boundary

Ecto changesets are the parse layer for form and API input. `cast/4` ignores keys you didn't list when building the changeset's `changes`, and it checks types. The original params remain in `changeset.params`; don't read them as trusted data. Add `validate_required/3` for required fields, then save the changeset or apply its changes to get the parsed value.

```elixir
defmodule MyApp.Accounts.User do
  use Ecto.Schema
  import Ecto.Changeset

  schema "users" do
    field :email, :string
    field :role, Ecto.Enum, values: [:admin, :member], default: :member
  end

  def registration_changeset(user, attrs) do
    user
    |> cast(attrs, [:email])
    |> validate_required([:email])
    |> validate_format(:email, ~r/@/)
    |> unique_constraint(:email)
  end
end

# Boundary: params in, struct or changeset errors out
case Accounts.register_user(params) do
  {:ok, %User{} = user} -> {:ok, user}
  {:error, %Ecto.Changeset{} = changeset} -> {:error, changeset}
end
```

Use `cast/4` for external data. Use `change/2` or `put_change/3` for internal, trusted data such as timestamps and computed fields.

For input that isn't persisted, `Ecto.Changeset.cast({%{}, types}, params, Map.keys(types))` converts and checks types without a schema. Add `validate_required/3` and any other validations, then check `valid?` and call `Ecto.Changeset.apply_action/2`. For config and CLI args, parse into a struct or keyword list once at startup or at the task entry point.

Don't re-validate deep in call chains. See the **boundary-discipline** principle skill.

## One schema owns the shape

```elixir
# Don't: a parallel shape that drifts when the schema changes
def render_user(%{id: id, email: email}), do: ...

# Do: build on the schema and its type
@spec render_user(User.t()) :: map()
def render_user(%User{} = user), do: %{id: user.id, email: user.email}
```

The same holds for generated protobuf or OpenAPI modules. Match and reference their structs instead of copying fields.

## Expected errors are values

```elixir
def divide(_a, 0), do: {:error, :division_by_zero}
def divide(a, b), do: {:ok, a / b}
```

Rescue only exceptions raised by external code, and name the types:

```elixir
# Don't: swallows KeyError, UndefinedFunctionError, and every other bug
def parse(body) do
  Jason.decode!(body)
rescue
  _ -> %{}
end

# Do
def parse(body) do
  {:ok, Jason.decode!(body)}
rescue
  e in Jason.DecodeError -> {:error, e}
end
```

When you re-raise, use `reraise e, __STACKTRACE__` so the original stack trace survives.

## No dynamic atoms

```elixir
# Don't: atoms are never garbage collected
status = String.to_atom(params["status"])

# Do: map the known values
defp status("draft"), do: {:ok, :draft}
defp status("paid"), do: {:ok, :paid}
defp status(_other), do: {:error, :unknown_status}
```

## Processes need a runtime reason

```elixir
# Don't: a process used as a namespace
def add(a, b), do: GenServer.call(__MODULE__, {:add, a, b})

# Do
def add(a, b), do: a + b
```

Start long-lived processes from a supervision tree, not with a bare `GenServer.start_link/3` in application code. Extract the small value before sending or spawning, because closures capture the variables they reference and usually copy those terms:

```elixir
ip = conn.remote_ip
Task.Supervisor.start_child(MyApp.TaskSupervisor, fn -> log_ip(ip) end)
```

## Contexts and LiveView

```elixir
# Don't: business logic and queries in the LiveView
def handle_event("save", %{"post" => params}, socket) do
  Repo.insert(Post.changeset(%Post{}, params))
  {:noreply, socket}
end

# Do: the LiveView translates the event, the context owns the data
def handle_event("save", %{"post" => params}, socket) do
  case Blog.create_post(socket.assigns.current_scope, params) do
    {:ok, post} ->
      {:noreply, stream_insert(socket, :posts, post)}

    {:error, %Ecto.Changeset{} = changeset} ->
      {:noreply, assign(socket, form: to_form(changeset))}

    {:error, :unauthorized} ->
      {:noreply, put_flash(socket, :error, "Not allowed")}
  end
end
```

On an initial page load, `mount/3` runs once for the static render and again when the socket connects:

```elixir
def mount(%{"id" => id}, _session, socket) do
  if connected?(socket), do: Blog.subscribe(id)
  {:ok, assign_async(socket, :post, fn -> {:ok, %{post: Blog.get_post!(id)}} end)}
end
```

Extract assigns before the `assign_async` closure, because the closure copies every variable it references.

## Database rules

```elixir
# Don't: interpolation into a query
# Repo.query!("SELECT * FROM users WHERE name = '" <> name <> "'")

# Do: pin values
from(u in User, where: u.name == ^name)

# Don't
field :amount, :float

# Do, with :decimal as an alternative
field :amount_cents, :integer
```

A validation that reads the database before inserting, such as `unsafe_validate_unique/3`, races with concurrent inserts. Declare the unique index in the migration and add `unique_constraint/3` to the changeset, so the database rejects the duplicate and the changeset reports it.

## Jobs are idempotent

```elixir
defmodule MyApp.Workers.ReceiptWorker do
  use Oban.Worker, queue: :default, max_attempts: 5, unique: [period: 300, keys: [:order_id]]

  @impl Oban.Worker
  def perform(%Oban.Job{args: %{"order_id" => order_id}}) do
    case Orders.deliver_receipt(order_id) do
      {:ok, _receipt} -> :ok
      {:error, :not_found} -> {:cancel, "order not found"}
      {:error, reason} -> {:error, reason}
    end
  end
end
```

Args come back from JSON with string keys. Store IDs, not structs or large content.

## Real tests

```elixir
defmodule MyApp.OrdersTest do
  use MyApp.DataCase, async: true

  test "placing an order stores it as pending" do
    assert {:ok, %Order{status: :pending}} = Orders.place_order(build(:order_attrs))
  end
end
```

- Use `async: true` unless the test changes global state such as `Application.put_env/3`.
- Mock external services through a behaviour with Mox, and call `setup :verify_on_exit!`. Don't mock the database, internal modules, or the standard library.
- Wait for asynchronous work with `assert_receive message, 1_000`, not `Process.sleep/1`.
- In LiveView tests, call `render_async/1` after an `assign_async` load.

---
title: SQLite connections
description: How the extension opens SQLite connections, and how to use the connection factory in core/sql.py.
sidebar:
  label: SQLite connections
  order: 1
---

:::caution[Beta]
This module is in beta and still under development. Its features may change before release.
:::

Every feature that stores records in the extension's [database](/sacr/versions/7.5.0/extension/development/database/) opens its connections through one connection factory, the `SQLite` class in `core/sql.py`. Most feature code never uses the factory directly: it opens a session with `db_session()` and passes the connection to its table set.

`core/` never imports `bpy`, so the factory and any code built on it can run and be tested in plain Python, outside Blender.

## How the factory works

A `SQLite` object stores a set of connection options and opens new connections with them. It holds no open connection itself. Each connection it opens is independent, and code that opens one must close it.

The database path is passed when the factory is created, so linters and IDEs warn about a missing database before the code runs. Every other option starts at the same default as Python's `sqlite3.connect` and has a setter to change it.

| Option              | Setter                    | Default                              | What it controls                                                                                                  |
|---------------------|---------------------------|--------------------------------------|-------------------------------------------------------------------------------------------------------------------|
| `database`          | none (constructor)        | none (required)                      | The database file to open, or `":memory:"` for a temporary in-memory database.                                    |
| `timeout`           | `set_timeout()`           | `5.0`                                | Seconds to wait for a locked database before raising an error.                                                    |
| `detect_types`      | `set_detect_types()`      | `0`                                  | Type detection flags, such as `sqlite3.PARSE_DECLTYPES` or `sqlite3.PARSE_COLNAMES`.                              |
| `isolation_level`   | `set_isolation_level()`   | `"DEFERRED"`                         | When a transaction locks the database: `"DEFERRED"`, `"IMMEDIATE"`, `"EXCLUSIVE"`, or `None`.                     |
| `check_same_thread` | `set_check_same_thread()` | `True`                               | Whether only the thread that opened a connection may use it.                                                      |
| `factory`           | `set_factory()`           | `sqlite3.Connection`                 | The connection class to create.                                                                                   |
| `cached_statements` | `set_cached_statements()` | `128`                                | How many compiled statements each connection keeps cached.                                                        |
| `uri`               | `set_uri()`               | `False`                              | Whether `database` is read as a `file:` URI, which allows options such as `?mode=ro`.                             |
| `autocommit`        | `set_autocommit()`        | `sqlite3.LEGACY_TRANSACTION_CONTROL` | How transactions are handled. See [Transactions](#transactions).                                                  |

Each setter returns the factory, so setters can be chained:

```python
from core.sql import SQLite

db = SQLite(path).set_timeout(10.0)
```

## Opening connections

The factory has two ways to open a connection.

### `session()`: for most code

`session()` opens a connection for the length of a `with` block and closes it when the block ends:

```python
with db.session() as conn:
    conn.execute("INSERT INTO example (name) VALUES (?)", ("Steve",))
```

- If the block finishes normally, the transaction is committed.
- If the block raises an error, the transaction is rolled back and the error is raised again.
- In both cases, the connection is closed.

Prefer `session()` unless you need to control when the connection closes.

### `connect()`: when you manage the connection yourself

`connect()` returns a new open connection. You are responsible for committing and closing it:

```python
conn = db.connect()
try:
    rows = conn.execute("SELECT name FROM example").fetchall()
finally:
    conn.close()
```

Using a connection from `connect()` directly in a `with` block commits or rolls back, but does **not** close it. Use `session()` instead, or wrap it in `contextlib.closing`.

## Running queries

`session()` and `connect()` return a standard `sqlite3.Connection`, so everything in Python's [`sqlite3` documentation](https://docs.python.org/3/library/sqlite3.html#connection-objects) applies. The methods you will use most:

- `conn.execute(sql, params)` runs one statement and returns a cursor, so `conn.execute(...).fetchone()` and `.fetchall()` cover most reads.
- `conn.executemany(sql, rows)` runs one statement for each item in `rows`.
- `conn.executescript(script)` runs several statements at once, such as a schema.

:::caution
`executescript()` commits any open transaction before it runs, so a later error cannot roll back earlier work in the same `session()`. To create tables inside a session, run each statement with `execute()`, as `apply_schema()` in `core/databases/schema.py` does.
:::

Always pass values as parameters (`?` placeholders), never by building the SQL string yourself. Parameters protect against SQL injection and handle quoting for you. Table and column names cannot be parameters, so only use names that come from your own code.

## Transactions

The `autocommit` option chooses between two transaction modes.

- **`sqlite3.LEGACY_TRANSACTION_CONTROL` (the default):** Python opens a transaction before each statement that changes data, and `isolation_level` decides how strongly that transaction locks the database. `session()` commits or rolls it back when the block ends.
- **`False`:** A transaction is always open. `commit()` and `rollback()` end it and immediately start a new one. `isolation_level` is ignored.
- **`True`:** Every statement is saved as soon as it runs. `isolation_level` is ignored, and `session()` cannot roll back changes when its block fails.

Keep the default unless you have a specific reason to change it.

## Threads

With `check_same_thread` at its default of `True`, a connection can only be used by the thread that opened it. Open a new connection in each thread rather than sharing one. Factories hold no connections, so one factory can be shared between threads safely.

## Using it from Blender

Code in `core/` must not look up Blender paths itself. `preferences/access.py` resolves the database path in the extension's user storage and builds the factory, so operators never need to:

| Function          | Returns                                                                                   |
|-------------------|-------------------------------------------------------------------------------------------|
| `database_path()` | The path of `sakura.sqlite3` in the extension's storage folder, creating the folder if needed. |
| `database()`      | A new `SQLite` factory for that path.                                                     |
| `db_session()`    | A session on that database, the same as `database().session()`.                           |

Most operators only need `db_session()`:

```python
from ...preferences.access import db_session

with db_session() as conn:
    conn.execute("INSERT INTO example (name) VALUES (?)", ("Steve",))
```

When an operator needs different options, call `database()` and use its setters. Each call returns a new factory, so changing its options does not affect any other code:

```python
from ...preferences.access import database

with database().set_timeout(10.0).session() as conn:
    ...
```

The database file is created the first time a connection opens it; registering the extension does not create it. The operator then applies the result to Blender and reports any error with `self.report({"ERROR"}, message)`.

## Testing

Because the factory does not use `bpy`, database code can be tested in plain Python. Use `":memory:"` to get a fresh, empty database for each test:

```python
from core.sql import SQLite

def test_insert():
    db = SQLite(":memory:")
    with db.session() as conn:
        conn.execute("CREATE TABLE example (name TEXT)")
        conn.execute("INSERT INTO example VALUES (?)", ("Steve",))
        assert conn.execute("SELECT name FROM example").fetchone() == ("Steve",)
```

An in-memory database exists only while its connection is open. Each `session()` opens a new connection, so a second session gets a new, empty database. When a test needs data to last across sessions, use a temporary file instead, such as one from pytest's `tmp_path`.

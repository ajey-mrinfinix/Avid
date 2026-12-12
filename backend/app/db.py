import sqlite3
from collections.abc import Iterator
from contextlib import contextmanager
from pathlib import Path

from .schemas import normalize_word


class Dictionary:
    def __init__(self, path: Path) -> None:
        self.path = path

    @contextmanager
    def connection(self) -> Iterator[sqlite3.Connection]:
        connection = sqlite3.connect(self.path)
        try:
            with connection:
                yield connection
        finally:
            connection.close()

    def initialize(self) -> None:
        self.path.parent.mkdir(parents=True, exist_ok=True)
        with self.connection() as connection:
            connection.execute("PRAGMA journal_mode=WAL")
            connection.execute(
                "CREATE TABLE IF NOT EXISTS dictionary "
                "(normalized TEXT PRIMARY KEY, word TEXT NOT NULL)"
            )
            connection.execute("CREATE TABLE IF NOT EXISTS dictionary_names (name TEXT PRIMARY KEY)")

    def spelling_exceptions(self) -> tuple[set[str], set[str]]:
        with self.connection() as connection:
            words = {word for (word,) in connection.execute("SELECT normalized FROM dictionary")}
            names = {name for (name,) in connection.execute("SELECT name FROM dictionary_names")}
        return words, names

    def words(self) -> list[str]:
        with self.connection() as connection:
            rows = connection.execute("SELECT word FROM dictionary ORDER BY normalized")
            return [word for (word,) in rows]

    def add(self, word: str) -> None:
        with self.connection() as connection:
            connection.execute(
                "INSERT INTO dictionary (normalized, word) VALUES (?, ?) "
                "ON CONFLICT(normalized) DO NOTHING",
                (normalize_word(word), word),
            )

    def remove(self, word: str) -> None:
        with self.connection() as connection:
            connection.execute("DELETE FROM dictionary WHERE normalized = ?", (normalize_word(word),))

    def names(self) -> list[str]:
        with self.connection() as connection:
            rows = connection.execute("SELECT name FROM dictionary_names ORDER BY name")
            return [name for (name,) in rows]

    def add_name(self, name: str) -> None:
        with self.connection() as connection:
            connection.execute("INSERT OR IGNORE INTO dictionary_names (name) VALUES (?)", (name,))

    def remove_name(self, name: str) -> None:
        with self.connection() as connection:
            connection.execute("DELETE FROM dictionary_names WHERE name = ?", (name,))

    def ready(self) -> bool:
        try:
            with self.connection() as connection:
                connection.execute("SELECT 1 FROM dictionary LIMIT 1").fetchone()
        except sqlite3.Error:
            return False
        return True

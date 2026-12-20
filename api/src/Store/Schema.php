<?php

declare(strict_types=1);

/**
 * Schema-Anlage und -Umbau der Datenbank.
 *
 * Alte Datenbanken ohne `owner` werden einmalig umgebaut; jede Migration ist
 * idempotent, damit ein Neustart beliebig oft moeglich ist.
 */
trait StoreSchema
{
    private function migrate(): void
    {
        $this->db->exec(
            'CREATE TABLE IF NOT EXISTS meta (
                key TEXT PRIMARY KEY,
                value TEXT NOT NULL
            )'
        );
        $this->db->exec(
            "CREATE TABLE IF NOT EXISTS rows (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                owner TEXT NOT NULL DEFAULT 'admin',
                kind TEXT NOT NULL CHECK (kind IN ('ltb', 'donaldDuck', 'panzerknacker')),
                number INTEGER NOT NULL CHECK (number > 0),
                contained_in TEXT,
                created_at TEXT NOT NULL
            )"
        );
        $this->ensureColumn('rows', 'owner');
        $this->db->exec(
            'CREATE INDEX IF NOT EXISTS rows_owner_kind_number
             ON rows (owner, kind, number)'
        );

        $this->migrateSeriesTables();
        $this->migrateIsbnTable();

        $this->db->exec(
            'CREATE TABLE IF NOT EXISTS users (
                username TEXT PRIMARY KEY,
                created_at TEXT NOT NULL
            )'
        );
        $this->migrateSsoOnlyAuth();
        $this->migrateSsoIdentity();
    }

    /**
     * Stabile IdP-Identitaet: die Authentik-UID bleibt neben dem
     * Benutzernamen gespeichert. Wird ein Benutzer im IdP umbenannt, findet
     * die API die Sammlung ueber die UID weiter.
     */
    private function migrateSsoIdentity(): void
    {
        if (!$this->columnExists('users', 'external_sub')) {
            $this->db->exec('ALTER TABLE users ADD COLUMN external_sub TEXT');
        }

        // Partieller Index: mehrere Benutzer ohne UID bleiben erlaubt.
        $this->db->exec(
            'CREATE UNIQUE INDEX IF NOT EXISTS users_external_sub
             ON users (external_sub) WHERE external_sub IS NOT NULL'
        );
    }

    /**
     * Entfernt den alten passwortbasierten Login: Passwort-Hashes, Sessions
     * und Login-Fehlversuche werden gelöscht. Die Benutzernamen bleiben,
     * damit die Sammlungszeilen ihrer owner-Zuordnung treu bleiben.
     */
    private function migrateSsoOnlyAuth(): void
    {
        $this->db->exec('DROP TABLE IF EXISTS sessions');
        $this->db->exec('DROP TABLE IF EXISTS login_failures');

        if (!$this->columnExists('users', 'password_hash')) {
            return;
        }

        $this->db->beginTransaction();

        try {
            $this->db->exec('ALTER TABLE users RENAME TO users_legacy');
            $this->db->exec(
                'CREATE TABLE users (
                    username TEXT PRIMARY KEY,
                    created_at TEXT NOT NULL
                )'
            );
            $this->db->exec(
                'INSERT OR IGNORE INTO users (username, created_at)
                 SELECT username, created_at FROM users_legacy'
            );
            $this->db->exec('DROP TABLE users_legacy');
            $this->db->commit();
        } catch (Throwable $error) {
            $this->db->rollBack();

            throw $error;
        }
    }

    private function ensureColumn(string $table, string $column): void
    {
        if ($this->columnExists($table, $column)) {
            return;
        }

        $this->db->exec(
            "ALTER TABLE {$table} ADD COLUMN {$column} TEXT NOT NULL DEFAULT 'admin'"
        );
    }

    private function columnExists(string $table, string $column): bool
    {
        foreach ($this->db->query("PRAGMA table_info({$table})")->fetchAll() as $info) {
            if (($info['name'] ?? null) === $column) {
                return true;
            }
        }

        return false;
    }

    /**
     * Reihen gehoeren dem Benutzer. Alte Datenbanken hatten den Namen als
     * Primaerschluessel; sie werden einmalig auf (owner, name) umgebaut.
     */
    private function migrateSeriesTables(): void
    {
        $seriesExists = $this->tableExists('series');

        if ($seriesExists && !$this->columnExists('series', 'owner')) {
            $this->db->beginTransaction();

            try {
                $this->db->exec('ALTER TABLE series RENAME TO series_legacy');
                $this->db->exec(
                    'CREATE TABLE series (
                        owner TEXT NOT NULL,
                        name TEXT NOT NULL,
                        position INTEGER NOT NULL,
                        PRIMARY KEY (owner, name)
                    )'
                );
                $this->db->exec(
                    "INSERT INTO series (owner, name, position)
                     SELECT 'admin', name, position FROM series_legacy"
                );
                $this->db->exec('DROP TABLE series_legacy');
                $this->db->commit();
            } catch (Throwable $error) {
                $this->db->rollBack();

                throw $error;
            }
        } else {
            $this->db->exec(
                'CREATE TABLE IF NOT EXISTS series (
                    owner TEXT NOT NULL,
                    name TEXT NOT NULL,
                    position INTEGER NOT NULL,
                    PRIMARY KEY (owner, name)
                )'
            );
        }

        $numbersExist = $this->tableExists('series_numbers');

        if ($numbersExist && !$this->columnExists('series_numbers', 'owner')) {
            $this->db->beginTransaction();

            try {
                $this->db->exec('ALTER TABLE series_numbers RENAME TO series_numbers_legacy');
                $this->db->exec(
                    'CREATE TABLE series_numbers (
                        id INTEGER PRIMARY KEY AUTOINCREMENT,
                        owner TEXT NOT NULL,
                        series TEXT NOT NULL,
                        number INTEGER NOT NULL CHECK (number > 0),
                        UNIQUE (owner, series, number)
                    )'
                );
                $this->db->exec(
                    "INSERT INTO series_numbers (owner, series, number)
                     SELECT 'admin', series, number FROM series_numbers_legacy"
                );
                $this->db->exec('DROP TABLE series_numbers_legacy');
                $this->db->commit();
            } catch (Throwable $error) {
                $this->db->rollBack();

                throw $error;
            }
        } else {
            $this->db->exec(
                'CREATE TABLE IF NOT EXISTS series_numbers (
                    id INTEGER PRIMARY KEY AUTOINCREMENT,
                    owner TEXT NOT NULL,
                    series TEXT NOT NULL,
                    number INTEGER NOT NULL CHECK (number > 0),
                    UNIQUE (owner, series, number)
                )'
            );
        }
    }

    private function migrateIsbnTable(): void
    {
        if ($this->tableExists('isbn_map') && !$this->columnExists('isbn_map', 'owner')) {
            $this->db->beginTransaction();

            try {
                $this->db->exec('ALTER TABLE isbn_map RENAME TO isbn_map_legacy');
                $this->db->exec(
                    'CREATE TABLE isbn_map (
                        owner TEXT NOT NULL,
                        isbn TEXT NOT NULL,
                        number INTEGER NOT NULL CHECK (number > 0),
                        created_at TEXT NOT NULL,
                        PRIMARY KEY (owner, isbn)
                    )'
                );
                $this->db->exec(
                    "INSERT INTO isbn_map (owner, isbn, number, created_at)
                     SELECT 'admin', isbn, number, created_at FROM isbn_map_legacy"
                );
                $this->db->exec('DROP TABLE isbn_map_legacy');
                $this->db->commit();
            } catch (Throwable $error) {
                $this->db->rollBack();

                throw $error;
            }
        } else {
            $this->db->exec(
                'CREATE TABLE IF NOT EXISTS isbn_map (
                    owner TEXT NOT NULL,
                    isbn TEXT NOT NULL,
                    number INTEGER NOT NULL CHECK (number > 0),
                    created_at TEXT NOT NULL,
                    PRIMARY KEY (owner, isbn)
                )'
            );
        }
    }

    private function tableExists(string $table): bool
    {
        $statement = $this->db->prepare(
            "SELECT name FROM sqlite_master WHERE type = 'table' AND name = ?"
        );
        $statement->execute([$table]);

        return $statement->fetchColumn() !== false;
    }
}

<?php

declare(strict_types=1);

/**
 * Benutzer aus der SSO-Identität.
 *
 * Es gibt keine Passwörter und keine Sessions mehr: Authentik
 * authentifiziert, diese Tabelle hält nur noch den lokalen Benutzernamen für
 * die Autorisierung (owner der Sammlungszeilen).
 */
trait StoreUsers
{
    public function createUser(string $username): bool
    {
        $statement = $this->db->prepare(
            'INSERT OR IGNORE INTO users (username, created_at) VALUES (?, ?)'
        );
        $statement->execute([$username, gmdate('c')]);

        return $statement->rowCount() > 0;
    }

    /** @return array{username: string}|null */
    public function findUser(string $username): ?array
    {
        $statement = $this->db->prepare('SELECT username FROM users WHERE username = ?');
        $statement->execute([$username]);
        $user = $statement->fetch();

        return $user === false ? null : ['username' => (string) $user['username']];
    }

    /** @return list<string> */
    public function users(): array
    {
        return array_map(
            'strval',
            $this->db->query('SELECT username FROM users ORDER BY username')
                ->fetchAll(PDO::FETCH_COLUMN)
        );
    }

    /**
     * Übersicht der lokalen owner für die Admin-Ansicht: Bestand wird per
     * Subquery gezählt, damit jede Zeile der users-Tabelle genau ein Ergebnis
     * bekommt (auch Benutzer ohne Daten).
     *
     * `ltbRows` zählt die LTB-Zeilen (kind = 'ltb'), `series` die
     * Sonderserien und `isbnMappings` die gelernten ISBN-Zuordnungen.
     *
     * @return list<array{
     *     username: string,
     *     createdAt: string,
     *     ltbRows: int,
     *     series: int,
     *     isbnMappings: int
     * }>
     */
    public function userOverview(): array
    {
        $statement = $this->db->query(
            "SELECT u.username, u.created_at,
                (SELECT COUNT(*) FROM rows r
                 WHERE r.owner = u.username AND r.kind = 'ltb') AS ltb_rows,
                (SELECT COUNT(*) FROM series s WHERE s.owner = u.username) AS series,
                (SELECT COUNT(*) FROM isbn_map m WHERE m.owner = u.username) AS isbn_mappings
             FROM users u
             ORDER BY u.username"
        );

        return array_map(
            static fn (array $row): array => [
                'username' => (string) $row['username'],
                'createdAt' => (string) $row['created_at'],
                'ltbRows' => (int) $row['ltb_rows'],
                'series' => (int) $row['series'],
                'isbnMappings' => (int) $row['isbn_mappings'],
            ],
            $statement->fetchAll()
        );
    }

    /**
     * Liefert den lokalen Benutzer zu einer per SSO bestätigten Identität und
     * legt ihn beim ersten SSO-Request an.
     *
     * Die Authentifizierung kommt vom IdP; die Autorisierung (owner der
     * Zeilen) bleibt lokal.
     */
    public function ensureSsoUser(string $username): string
    {
        if ($this->findUser($username) === null) {
            $this->createUser($username);
        }

        if ($this->findUser($username) === null) {
            throw new RuntimeException('SSO-Benutzer konnte nicht angelegt werden.');
        }

        return $username;
    }

    public function deleteUser(string $username): bool
    {
        $statement = $this->db->prepare('DELETE FROM users WHERE username = ?');
        $statement->execute([$username]);

        return $statement->rowCount() > 0;
    }
}

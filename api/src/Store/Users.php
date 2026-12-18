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

#!/usr/bin/env php
<?php

declare(strict_types=1);

/**
 * Benutzerverwaltung der LTB-API.
 *
 *   php api/bin/user.php list
 *   php api/bin/user.php add <name>
 *   php api/bin/user.php delete <name>
 *
 * Passwörter gibt es nicht mehr: die Anmeldung läuft ausschließlich über
 * Authentik, `add` legt nur den lokalen owner-Namen an.
 */

require __DIR__ . '/../src/Validation.php';
require __DIR__ . '/../src/Store.php';

$databasePath = getenv('LTB_DB') ?: '/data/ltb.sqlite';
$seedPath = getenv('LTB_SEED') ?: '/srv/seed/collection.json';
$store = new Store($databasePath, $seedPath);
$command = $argv[1] ?? 'list';

try {
    switch ($command) {
        case 'list':
            foreach ($store->users() as $user) {
                echo $user . PHP_EOL;
            }

            break;

        case 'add':
            $username = validate_username($argv[2] ?? '');

            if (!$store->createUser($username)) {
                fwrite(STDERR, "Benutzer {$username} existiert bereits.\n");
                exit(1);
            }

            echo "Benutzer {$username} angelegt.\n";
            break;

        case 'delete':
            $username = validate_username($argv[2] ?? '');

            if (!$store->deleteUser($username)) {
                fwrite(STDERR, "Benutzer {$username} nicht gefunden.\n");
                exit(1);
            }

            echo "Benutzer {$username} geloescht (Sammlungsdaten bleiben erhalten).\n";
            break;

        default:
            fwrite(STDERR, "Unbekannter Befehl: {$command}\n");
            exit(2);
    }
} catch (ValidationError $error) {
    fwrite(STDERR, $error->getMessage() . "\n");
    exit(1);
}

<?php

declare(strict_types=1);

echo "Mehrere Benutzer\n";
$zoe = sso_server('zoe', '10.0.0.2');

$zoeCollection = $api->dispatch('GET', '/api/collection', $zoe, '', 0);
check('neuer Benutzer startet mit leerer Sammlung', count($zoeCollection['payload']['ltb']) === 0);
check('neuer Benutzer sieht keine Sonderserien', count($zoeCollection['payload']['specials']) === 0);

// Eine Nummer waehlen, die im Admin-Seed garantiert nicht vorkommt: der Test
// darf nicht davon abhaengen, welche Nummern der Seed zufaellig enthaelt.
$adminCollection = $api->dispatch('GET', '/api/collection', $admin, '', 0);
$freeNumber = 90000;
while (count(array_filter(
    $adminCollection['payload']['ltb'],
    static fn (array $row): bool => $row['number'] === $freeNumber
)) > 0) {
    $freeNumber++;
}
$zoeRow = json_encode(['items' => [['number' => $freeNumber, 'containedIn' => 'Zoe']]]);
$response = $api->dispatch('POST', '/api/ltb', $zoe, $zoeRow, strlen($zoeRow));
check('zweiter Benutzer kann anlegen', $response['status'] === 201);
$adminCollection = $api->dispatch('GET', '/api/collection', $admin, '', 0);
check(
    'Zeile des zweiten Benutzers bleibt aus der Admin-Sammlung',
    count(array_filter(
        $adminCollection['payload']['ltb'],
        static fn (array $row): bool => $row['number'] === $freeNumber
    )) === 0
);
$zoeCollection = $api->dispatch('GET', '/api/collection', $zoe, '', 0);
check('zweiter Benutzer sieht die eigene Zeile', count($zoeCollection['payload']['ltb']) === 1);

$foreignPatch = json_encode([
    'number' => $freeNumber,
    'occurrence' => 0,
    'containedIn' => 'Fremd',
]);
$response = $api->dispatch('PATCH', '/api/ltb', $admin, $foreignPatch, strlen($foreignPatch));
check('Admin kann fremde Zeile nicht aendern', $response['status'] === 404);
$foreignDelete = json_encode(['number' => $freeNumber, 'occurrence' => 0]);
$response = $api->dispatch('DELETE', '/api/ltb', $admin, $foreignDelete, strlen($foreignDelete));
check('Admin kann fremde Zeile nicht loeschen', $response['status'] === 404);
$zoeCollection = $api->dispatch('GET', '/api/collection', $zoe, '', 0);
check('fremde Schreibversuche lassen Zoes Zeile unveraendert',
    count($zoeCollection['payload']['ltb']) === 1
        && $zoeCollection['payload']['ltb'][0]['containedIn'] === 'Zoe');

$zoeSeries = '{"name":"Zoe-Reihe","numbers":[1]}';
$response = $api->dispatch('POST', '/api/series', $zoe, $zoeSeries, strlen($zoeSeries));
check('zweiter Benutzer kann eine Reihe anlegen', $response['status'] === 201);
check('Admin sieht die Reihe nicht', $store->findSeries('admin', 'Zoe-Reihe') === null);
check('Zoe sieht die Reihe', $store->findSeries('zoe', 'Zoe-Reihe') === 'Zoe-Reihe');

$zoeIsbn = json_encode(['isbn' => '9783770402205', 'number' => $freeNumber]);
$response = $api->dispatch('PUT', '/api/isbn', $zoe, $zoeIsbn, strlen($zoeIsbn));
check('ISBN-Zuordnung ist pro Benutzer', $response['status'] === 200
    && !isset($store->isbnMappings('admin')['9783770402205'])
    && ($store->isbnMappings('zoe')['9783770402205'] ?? null) === $freeNumber);

echo "Benutzerverwaltung\n";

// Ohne LTB_ADMIN_USERS ist niemand Admin; die CLI bleibt der Notausgang.
$response = $api->dispatch('GET', '/api/users', $admin, '', 0);
check('ohne Admin-Konfiguration ist die Benutzerliste 403', $response['status'] === 403);

putenv('LTB_ADMIN_USERS=admin');

try {
    $response = $api->dispatch('GET', '/api/me', $admin, '', 0);
    check('/api/me meldet das Admin-Recht', ($response['payload']['admin'] ?? null) === true);
    $response = $api->dispatch('GET', '/api/auth/check', $admin, '', 0);
    check('/api/auth/check meldet das Admin-Recht', ($response['payload']['admin'] ?? null) === true);
    $response = $api->dispatch('GET', '/api/collection', $admin, '', 0);
    check(
        'Sammlung nennt das Admin-Recht im meta',
        ($response['payload']['meta']['admin'] ?? null) === true
            && ($response['payload']['meta']['user'] ?? null) === 'admin'
    );
    $response = $api->dispatch('GET', '/api/collection', $zoe, '', 0);
    check(
        'Sammlung nennt Nicht-Admins kein Admin-Recht',
        ($response['payload']['meta']['admin'] ?? null) === false
    );

    $response = $api->dispatch('GET', '/api/users', $zoe, '', 0);
    check('Nicht-Admin bekommt 403', $response['status'] === 403);

    $response = $api->dispatch('GET', '/api/users', $admin, '', 0);
    check('Admin listet die Benutzer', $response['status'] === 200);
    $byName = [];

    foreach ($response['payload']['users'] ?? [] as $entry) {
        $byName[$entry['username']] = $entry;
    }

    check('Liste enthaelt admin und zoe', isset($byName['admin'], $byName['zoe']));
    check('Admin ist als Admin markiert', ($byName['admin']['admin'] ?? null) === true);
    check('Zoe ist nicht Admin', ($byName['zoe']['admin'] ?? null) === false);
    check(
        'Bestand von Zoe wird gezaehlt',
        ($byName['zoe']['rows'] ?? null) === 1
            && ($byName['zoe']['series'] ?? null) === 1
            && ($byName['zoe']['isbnMappings'] ?? null) === 1
    );

    // rows zaehlt alle Sammlungsarten: der Seed von admin enthaelt neben LTB
    // auch Donald-Duck- und Panzerknacker-Zeilen.
    $overviewCollection = $api->dispatch('GET', '/api/collection', $admin, '', 0);
    $adminRowKinds = count($overviewCollection['payload']['ltb'])
        + count($overviewCollection['payload']['donaldDuck'])
        + count($overviewCollection['payload']['panzerknacker']);
    check(
        'Zeilen zaehlen LTB, Donald Duck und Panzerknacker',
        count($overviewCollection['payload']['donaldDuck']) > 0
            && count($overviewCollection['payload']['panzerknacker']) > 0
            && ($byName['admin']['rows'] ?? null) === $adminRowKinds
    );
    check(
        'createdAt ist gesetzt',
        is_string($byName['admin']['createdAt'] ?? null)
            && $byName['admin']['createdAt'] !== ''
    );

    $createBody = json_encode(['username' => 'neuer']);
    $response = $api->dispatch('POST', '/api/users', $admin, $createBody, strlen($createBody));
    check('Admin legt einen Benutzer an', $response['status'] === 201);
    check('angelegter Benutzer steht in der users-Tabelle', $store->findUser('neuer') !== null);
    $response = $api->dispatch('POST', '/api/users', $admin, $createBody, strlen($createBody));
    check('doppelter Benutzer ist 409', $response['status'] === 409);

    $invalidBody = json_encode(['username' => 'Kein Name']);
    $response = $api->dispatch('POST', '/api/users', $admin, $invalidBody, strlen($invalidBody));
    check('ungueltiger Benutzername ist 422', $response['status'] === 422);

    $response = $api->dispatch('POST', '/api/users', $zoe, $createBody, strlen($createBody));
    check('Nicht-Admin kann keinen Benutzer anlegen', $response['status'] === 403);

    $foreignOrigin = $admin + ['HTTP_ORIGIN' => 'https://evil.test'];
    $response = $api->dispatch('POST', '/api/users', $foreignOrigin, $createBody, strlen($createBody));
    check('fremder Origin ist beim Anlegen 403', $response['status'] === 403);

    // Ein Benutzer mit eigenen Daten: Loeschen entfernt nur die users-Zeile,
    // der Bestand bleibt dem owner erhalten und kommt beim SSO-Login zurueck.
    $temp = sso_server('temporaer', '10.0.0.3');
    $tempRow = json_encode([
        'items' => [['number' => $freeNumber + 1, 'containedIn' => 'Temporaer']],
    ]);
    $response = $api->dispatch('POST', '/api/ltb', $temp, $tempRow, strlen($tempRow));
    check('temporaerer Benutzer legt eine Zeile an', $response['status'] === 201);

    $deleteBody = json_encode(['username' => 'temporaer']);
    $response = $api->dispatch('DELETE', '/api/users', $admin, $deleteBody, strlen($deleteBody));
    check('Admin loescht den Benutzer', $response['status'] === 200);
    check('users-Zeile ist weg', $store->findUser('temporaer') === null);
    check(
        'Sammlungsdaten bleiben erhalten',
        count(array_filter(
            $store->collection('temporaer')['ltb'],
            static fn (array $row): bool => $row['number'] === $freeNumber + 1
        )) === 1
    );

    $response = $api->dispatch('GET', '/api/collection', $temp, '', 0);
    check('naechster SSO-Login legt den Benutzer neu an', $store->findUser('temporaer') !== null);
    check(
        'die alten Daten sind wieder sichtbar',
        count(array_filter(
            $response['payload']['ltb'],
            static fn (array $row): bool => $row['number'] === $freeNumber + 1
        )) === 1
    );

    $unknownBody = json_encode(['username' => 'gibtsnicht']);
    $response = $api->dispatch('DELETE', '/api/users', $admin, $unknownBody, strlen($unknownBody));
    check('unbekannter Benutzer ist 404', $response['status'] === 404);

    $response = $api->dispatch('DELETE', '/api/users', $zoe, $deleteBody, strlen($deleteBody));
    check('Nicht-Admin kann keinen Benutzer loeschen', $response['status'] === 403);

    $foreignDelete = $admin + ['HTTP_ORIGIN' => 'https://evil.test'];
    $response = $api->dispatch('DELETE', '/api/users', $foreignDelete, $deleteBody, strlen($deleteBody));
    check('fremder Origin ist beim Loeschen 403', $response['status'] === 403);

    // Ein zweiter konfigurierter Admin darf von einem Admin geloescht werden.
    $admin2Body = json_encode(['username' => 'admin2']);
    $response = $api->dispatch('POST', '/api/users', $admin, $admin2Body, strlen($admin2Body));
    check('zweiter Admin wird angelegt', $response['status'] === 201);
    putenv('LTB_ADMIN_USERS=admin,admin2');
    $response = $api->dispatch('DELETE', '/api/users', $admin, $admin2Body, strlen($admin2Body));
    check('Admin loescht einen anderen Admin', $response['status'] === 200);
    check('geloeschter Admin ist weg', $store->findUser('admin2') === null);

    // Selbstloeschung: mit einem zweiten konfigurierten Admin.
    putenv('LTB_ADMIN_USERS=admin,zoe');
    $selfBody = json_encode(['username' => 'admin']);
    $response = $api->dispatch('DELETE', '/api/users', $admin, $selfBody, strlen($selfBody));
    check('eigenes Konto ist nicht loeschbar', $response['status'] === 409);
    check(
        '409 nennt den eigenen Account',
        str_contains((string) ($response['payload']['error'] ?? ''), 'eigene')
    );

    // Letzter konfigurierter Admin.
    putenv('LTB_ADMIN_USERS=admin');
    $response = $api->dispatch('DELETE', '/api/users', $admin, $selfBody, strlen($selfBody));
    check('letzter Admin ist nicht loeschbar', $response['status'] === 409);
    check(
        '409 nennt den letzten Admin',
        str_contains((string) ($response['payload']['error'] ?? ''), 'letzte')
    );
} finally {
    putenv('LTB_ADMIN_USERS');
}

$response = $api->dispatch('GET', '/api/users', $admin, '', 0);
check('nach dem Entfernen der Konfiguration wieder 403', $response['status'] === 403);

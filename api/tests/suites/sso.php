<?php

declare(strict_types=1);

echo "SSO-Header\n";

// Der Header zaehlt nur von einem konfigurierten Proxy (REMOTE_ADDR) und nur,
// wenn er eindeutig ist. Die Authentifizierung kommt vom IdP, die
// Autorisierung (owner) bleibt lokal.
$ssoHeader = ['HTTP_X_AUTHENTIK_USERNAME' => 'florian'];
$ssoServer = ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '172.28.0.5'] + $ssoHeader;

$response = $api->dispatch('GET', '/api/me', $ssoServer, '', 0);
check('Header ohne Trusted-Proxy ist 401', $response['status'] === 401);
check('ohne Trusted-Proxy wird kein Benutzer angelegt', $store->findUser('florian') === null);

putenv('LTB_SSO_TRUSTED_PROXY=172.28.0.0/24');

try {
    $untrusted = ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '10.1.2.3'] + $ssoHeader;
    $response = $api->dispatch('GET', '/api/me', $untrusted, '', 0);
    check('Header von fremder IP ist 401', $response['status'] === 401);
    check('fremde IP legt keinen Benutzer an', $store->findUser('florian') === null);

    $response = $api->dispatch('GET', '/api/me', $ssoServer, '', 0);
    check('Header vom Trusted-Proxy ist 200', $response['status'] === 200);
    check('Benutzer wird beim ersten Login angelegt', $store->findUser('florian') !== null);
    check('Antwort nennt den SSO-Benutzer', ($response['payload']['user'] ?? null) === 'florian');

    $response = $api->dispatch('GET', '/api/collection', $ssoServer, '', 0);
    check('SSO-Benutzer liest die eigene Sammlung', $response['status'] === 200);
    check(
        'Sammlung gehoert dem SSO-Benutzer',
        ($response['payload']['meta']['user'] ?? null) === 'florian'
    );

    $response = $api->dispatch('GET', '/api/me', $ssoServer, '', 0);
    check('zweiter Login ist 200', $response['status'] === 200);
    check(
        'Benutzer wird nicht doppelt angelegt',
        count(array_keys($store->users(), 'florian', true)) === 1
    );

    putenv('LTB_SSO_OWNER_MAP=florian=admin');
    $response = $api->dispatch('GET', '/api/me', $ssoServer, '', 0);
    check('owner-Zuordnung liefert den lokalen Benutzer', ($response['payload']['user'] ?? null) === 'admin');
    $response = $api->dispatch('GET', '/api/collection', $ssoServer, '', 0);
    check('owner-Zuordnung sieht die bestehende Sammlung', count($response['payload']['ltb']) > 0);
    putenv('LTB_SSO_OWNER_MAP');

    $duplicate = ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '172.28.0.5']
        + ['HTTP_X_AUTHENTIK_USERNAME' => 'florian, admin'];
    $response = $api->dispatch('GET', '/api/me', $duplicate, '', 0);
    check('mehrdeutiger Header ist 401', $response['status'] === 401);

    $invalid = ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '172.28.0.5']
        + ['HTTP_X_AUTHENTIK_USERNAME' => 'Florian Admin'];
    $response = $api->dispatch('GET', '/api/me', $invalid, '', 0);
    check('ungueltiger Benutzername ist 401 statt 422', $response['status'] === 401);

    $response = $api->dispatch(
        'GET',
        '/api/me',
        ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '172.28.0.5'],
        '',
        0
    );
    check('ohne Header ist 401', $response['status'] === 401);

    $lockedLogin = json_encode(
        ['username' => 'florian', 'password' => bin2hex(random_bytes(8))],
        JSON_THROW_ON_ERROR
    );
    $response = $api->dispatch(
        'POST',
        '/api/login',
        ['HTTP_HOST' => 'ltb.test', 'REMOTE_ADDR' => '172.28.0.5'] + $ssoHeader,
        $lockedLogin,
        strlen($lockedLogin)
    );
    check('SSO-Konto hat keinen Passwort-Login', $response['status'] === 404);
} finally {
    putenv('LTB_SSO_TRUSTED_PROXY');
}

$response = $api->dispatch('GET', '/api/me', $ssoServer, '', 0);
check('nach dem Entfernen der Konfiguration wieder 401', $response['status'] === 401);

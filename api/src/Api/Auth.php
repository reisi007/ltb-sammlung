<?php

declare(strict_types=1);

/**
 * Identität aus dem SSO-Header des vorgeschalteten Proxys.
 *
 * Es gibt keinen passwortbasierten Login und keine eigene Session mehr: die
 * Authentifizierung macht ausschließlich Authentik, die Autorisierung
 * (owner der Zeilen) bleibt lokal.
 */
trait ApiAuth
{
    /**
     * @param array<string, mixed> $server
     */
    private function currentUser(array $server): string
    {
        $user = $this->ssoUser($server);

        if ($user === null) {
            throw new ValidationError(401, 'Nicht angemeldet.');
        }

        return $user;
    }

    /**
     * Identität aus dem SSO-Header des vorgeschalteten Proxys.
     *
     * Der Header zählt nur, wenn die Anfrage direkt vom konfigurierten Proxy
     * kommt (`LTB_SSO_TRUSTED_PROXY`, exakte IP oder IPv4-CIDR, kommagetrennt
     * mehrere erlaubt). Ein Client kann ihn so nicht fälschen: Caddy strippt
     * eingehende X-Authentik-* Header, und ohne passende REMOTE_ADDR wird er
     * hier ignoriert. Mehrdeutige Header (mehrfach gesendet, von PHP mit
     * Komma verbunden) werden abgelehnt.
     *
     * @param array<string, mixed> $server
     */
    private function ssoUser(array $server): ?string
    {
        $trusted = trim((string) getenv('LTB_SSO_TRUSTED_PROXY'));

        if ($trusted === '') {
            return null;
        }

        $address = (string) ($server['REMOTE_ADDR'] ?? '');

        if (!self::addressMatches($address, $trusted)) {
            return null;
        }

        $raw = $server['HTTP_X_AUTHENTIK_USERNAME'] ?? null;

        if (!is_string($raw) || $raw === '') {
            return null;
        }

        if (str_contains($raw, ',')) {
            error_log('ltb-api: mehrdeutiger SSO-Header abgelehnt');

            return null;
        }

        try {
            $username = validate_username($raw);
        } catch (ValidationError $error) {
            error_log('ltb-api: ungueltiger SSO-Benutzername abgelehnt');

            return null;
        }

        return $this->store->ensureSsoUser($this->ssoOwner($username));
    }

    /**
     * Bildet einen IdP-Benutzernamen auf den lokalen owner ab.
     *
     * `LTB_SSO_OWNER_MAP=opencode=admin` erhält bestehende Sammlungen, wenn
     * der Authentik-Name anders heißt als der alte lokale Login. Ohne
     * Zuordnung bleibt der IdP-Name der owner.
     */
    private function ssoOwner(string $username): string
    {
        $map = trim((string) getenv('LTB_SSO_OWNER_MAP'));

        if ($map === '') {
            return $username;
        }

        foreach (explode(',', $map) as $pair) {
            $parts = explode('=', trim($pair), 2);

            if (count($parts) !== 2 || $parts[0] !== $username) {
                continue;
            }

            try {
                return validate_username($parts[1]);
            } catch (ValidationError $error) {
                error_log('ltb-api: ungueltige SSO-owner-Zuordnung abgelehnt');

                return $username;
            }
        }

        return $username;
    }

    private static function addressMatches(string $address, string $rules): bool
    {
        if ($address === '') {
            return false;
        }

        $packedAddress = @inet_pton($address);

        if ($packedAddress === false) {
            return false;
        }

        foreach (explode(',', $rules) as $rule) {
            $rule = trim($rule);

            if ($rule === '') {
                continue;
            }

            $parts = explode('/', $rule, 2);
            $packedSubnet = @inet_pton($parts[0]);

            if ($packedSubnet === false || strlen($packedSubnet) !== strlen($packedAddress)) {
                continue;
            }

            $bits = count($parts) === 2 ? (int) $parts[1] : strlen($packedSubnet) * 8;
            $maxBits = strlen($packedSubnet) * 8;

            if ($bits < 0 || $bits > $maxBits) {
                continue;
            }

            $wholeBytes = intdiv($bits, 8);
            $rest = $bits % 8;

            if (strncmp($packedAddress, $packedSubnet, $wholeBytes) !== 0) {
                continue;
            }

            if ($rest === 0) {
                return true;
            }

            $mask = 0xFF << (8 - $rest) & 0xFF;

            if ((ord($packedAddress[$wholeBytes]) & $mask)
                === (ord($packedSubnet[$wholeBytes]) & $mask)) {
                return true;
            }
        }

        return false;
    }
}

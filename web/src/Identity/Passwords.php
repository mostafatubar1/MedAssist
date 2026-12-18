<?php

declare(strict_types=1);

namespace App\Identity;

final class Passwords
{
    public static function hash(string $password): string
    {
        return password_hash($password, PASSWORD_ARGON2ID, [
            'memory_cost' => 65536,
            'time_cost' => 3,
            'threads' => 4,
        ]);
    }

    /** Returns [valid, replacementHash]. */
    public static function verify(string $password, string $encoded): array
    {
        if (str_starts_with($encoded, '$argon2')) {
            if (!password_verify($password, $encoded)) {
                return [false, null];
            }
            $cost = password_get_info($encoded)['options'];
            $stronger = ($cost['memory_cost'] ?? 0) > 65536 || ($cost['time_cost'] ?? 0) > 3
                || ($cost['threads'] ?? 0) > 4;
            $shouldUpgrade = !$stronger && password_needs_rehash($encoded, PASSWORD_ARGON2ID, [
                'memory_cost' => 65536, 'time_cost' => 3, 'threads' => 4,
            ]);
            return [true, $shouldUpgrade ? self::hash($password) : null];
        }
        $parts = explode('$', $encoded);
        if (count($parts) !== 4 || $parts[0] !== 'pbkdf2_sha256' || !ctype_digit($parts[1])) {
            return [false, null];
        }
        $iterations = (int) $parts[1];
        $salt = base64_decode($parts[2], true);
        $digest = base64_decode($parts[3], true);
        if (
            $iterations < 1 ||
            $iterations > 2000000 ||
            $salt === false ||
            strlen($salt) < 8 ||
            $digest === false ||
            strlen($digest) !== 32 || base64_encode($salt) !== $parts[2] || base64_encode($digest) !== $parts[3]
        ) {
            return [false, null];
        }
        $actual = hash_pbkdf2('sha256', $password, $salt, $iterations, 32, true);
        $valid = hash_equals($digest, $actual);
        return [$valid, $valid ? self::hash($password) : null];
    }
}

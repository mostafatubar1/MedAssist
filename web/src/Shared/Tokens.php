<?php

declare(strict_types=1);

namespace App\Shared;

use Doctrine\DBAL\Connection;
use Firebase\JWT\JWT;
use Firebase\JWT\Key;
use Symfony\Component\Security\Core\Exception\BadCredentialsException;
use Symfony\Component\Security\Http\AccessToken\AccessTokenHandlerInterface;
use Symfony\Component\Security\Http\Authenticator\Passport\Badge\UserBadge;

final readonly class Tokens implements AccessTokenHandlerInterface
{
    public function __construct(private Connection $db, private Clock $clock)
    {
    }

    private function secret(): string
    {
        $secret = Config::get('JWT_SECRET');
        if (strlen($secret) < 32) {
            throw new ApiError(503, 'Session authentication is unavailable.');
        }
        return $secret;
    }

    public function issue(string $id, string $role, int $version): string
    {
        $minutes = filter_var(Config::get('JWT_EXPIRE_MINUTES', '120'), FILTER_VALIDATE_INT, [
            'options' => ['min_range' => 1, 'max_range' => intdiv(PHP_INT_MAX - time(), 60)],
        ]);
        if ($minutes === false) {
            throw new ApiError(503, 'Session authentication is unavailable.');
        }
        $issued = $this->clock->now()->getTimestamp();
        return JWT::encode([
            'sub' => Codec::uuid($id), 'role' => $role, 'ver' => $version,
            'iat' => $issued, 'exp' => $issued + $minutes * 60,
        ], $this->secret(), 'HS256');
    }

    public function getUserBadgeFrom(string $accessToken): UserBadge
    {
        $secret = $this->secret();
        $now = $this->clock->now()->getTimestamp();
        try {
            $original = JWT::$timestamp;
            JWT::$timestamp = $now;
            try {
                $claims = JWT::decode($accessToken, new Key($secret, 'HS256'));
            } finally {
                JWT::$timestamp = $original;
            }
        } catch (\InvalidArgumentException|\UnexpectedValueException|\DomainException) {
            throw new BadCredentialsException('Invalid or expired token');
        }
        if (!isset($claims->sub, $claims->exp) || !is_string($claims->sub) || !Codec::validId($claims->sub)
            || !is_int($claims->exp) || $claims->exp <= $now
            || (property_exists($claims, 'iat') && (!is_int($claims->iat) || $claims->iat < 0 || $claims->iat > $now))
            || (property_exists($claims, 'nbf') && (!is_int($claims->nbf) || $claims->nbf > $now))
            || (property_exists($claims, 'ver') && (!is_int($claims->ver) || $claims->ver < 0))) {
            throw new BadCredentialsException('Invalid or expired token');
        }
        $id = Codec::uuid($claims->sub);
        return new UserBadge($id, function (string $id) use ($claims): Actor {
            $row = $this->db->fetchAssociative(
                'SELECT u.role, u.is_active, u.email_verified, u.auth_version, p.id AS patient_id
                 FROM users u LEFT JOIN patients p ON p.user_id = u.id WHERE u.id = ?',
                [Codec::dbId($id)]
            );
            if ($row === false || !(bool) $row['is_active'] || !(bool) $row['email_verified']
                || ($claims->ver ?? 0) !== (int) $row['auth_version']
                || !in_array($row['role'], ['patient', 'doctor', 'admin'], true)) {
                throw new BadCredentialsException('Session is no longer valid');
            }
            return new Actor($id, $row['role'], $row['role'] === 'patient' && $row['patient_id'] !== null
                ? Codec::uuid($row['patient_id']) : null);
        });
    }
}

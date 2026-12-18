<?php

declare(strict_types=1);

namespace App\Tests\Regression\Identity;

use App\Shared\Codec;
use App\Tests\ApiCase;
use Firebase\JWT\JWT;

final class IdentityRegressionTest extends ApiCase
{
    public function testMissingVersionOnlyWorksForVersionZeroAndRoleClaimIsIgnored(): void
    {
        $id = $this->fixtures['actors']['patient']['id'];
        $claims = ['sub' => $id, 'role' => 'admin', 'iat' => time(), 'exp' => time() + 120];
        $key = getenv('JWT_SECRET');
        $headers = ['HTTP_AUTHORIZATION' => 'Bearer '.JWT::encode($claims, $key, 'HS256')];
        $me = $this->requestJson('GET', '/api/auth/me', headers: $headers);
        self::assertSame(200, $me->getStatusCode());
        self::assertSame('patient', $this->json($me)['role']);
        self::assertSame(403, $this->requestJson('GET', '/api/admin/users', headers: $headers)->getStatusCode());
        $this->db->update('users', ['auth_version' => 1], ['id' => Codec::dbId($id)]);
        self::assertSame(401, $this->requestJson('GET', '/api/auth/me', headers: $headers)->getStatusCode());
        $claims['ver'] = '1';
        $headers = ['HTTP_AUTHORIZATION' => 'Bearer '.JWT::encode($claims, $key, 'HS256')];
        self::assertSame(401, $this->requestJson('GET', '/api/auth/me', headers: $headers)->getStatusCode());
    }

    public function testCannotSuspendLastAdminAndSuspensionRevokesSession(): void
    {
        $id = $this->fixtures['actors']['admin']['id'];
        $other = $this->fixtures['actors']['otherAdmin']['id'];
        $this->as('otherAdmin');
        self::assertSame(200, $this->requestJson('GET', '/api/auth/me')->getStatusCode());
        $this->as('admin');
        self::assertSame(204, $this->requestJson('PATCH', "/api/admin/users/$other/status", ['is_active' => false])->getStatusCode());
        self::assertSame(409, $this->requestJson('PATCH', "/api/admin/users/$id/status", ['is_active' => false])->getStatusCode());
        $this->as('otherAdmin');
        self::assertSame(401, $this->requestJson('GET', '/api/auth/me')->getStatusCode());
        self::assertSame(1, (int) $this->db->fetchOne("SELECT COUNT(*) FROM users WHERE role = 'admin' AND is_active = 1"));
        self::assertSame(1, (int) $this->db->fetchOne("SELECT COUNT(*) FROM audit_log_entries WHERE action = 'user.suspended'"));
    }

    public function testLegacyPbkdf2UpgradesOnlyAfterSuccessfulLogin(): void
    {
        $actor = $this->fixtures['actors']['patient'];
        $salt = 'synthetic-legacy-salt';
        $password = $this->fixtures['password'];
        $digest = hash_pbkdf2('sha256', $password, $salt, 20000, 32, true);
        $legacy = 'pbkdf2_sha256$20000$'.base64_encode($salt).'$'.base64_encode($digest);
        $key = ['user_id' => Codec::dbId($actor['id'])];
        $this->db->update('user_credentials', ['password_hash' => $legacy], $key);
        $response = $this->requestJson('POST', '/api/auth/login', ['email' => $actor['email'], 'password' => 'incorrect']);
        self::assertSame(401, $response->getStatusCode());
        self::assertSame($legacy, $this->db->fetchOne('SELECT password_hash FROM user_credentials WHERE user_id = ?', array_values($key)));
        $response = $this->requestJson('POST', '/api/auth/login', ['email' => $actor['email'], 'password' => $password]);
        self::assertSame(200, $response->getStatusCode());
        $hash = $this->db->fetchOne('SELECT password_hash FROM user_credentials WHERE user_id = ?', array_values($key));
        self::assertStringStartsWith('$argon2id$', $hash);
        self::assertTrue(password_verify($password, $hash));
    }
}

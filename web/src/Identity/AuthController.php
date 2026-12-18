<?php

declare(strict_types=1);

namespace App\Identity;

use App\Shared\Access;
use App\Shared\Actor;
use App\Shared\ApiError;
use App\Shared\Clock;
use App\Shared\Codec;
use App\Shared\Config;
use App\Shared\HttpInput;
use App\Shared\Settings;
use App\Shared\Tokens;
use App\Shared\Write;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Mime\Email;
use Symfony\Component\Mailer\Mailer;
use Symfony\Component\Mailer\Transport\Smtp\EsmtpTransport;
use Symfony\Component\Routing\Attribute\Route;

final readonly class AuthController
{
    public function __construct(
        private Connection $db,
        private Write $write,
        private Clock $clock,
        private Tokens $tokens,
        private Access $access,
        private Settings $settings,
    ) {}

    #[Route('/api/auth/registration', methods: ['GET'])]
    public function registration(): JsonResponse
    {
        return new JsonResponse(['registration_open' => $this->settings->read()['registration_open']]);
    }

    #[Route('/api/auth/signup', methods: ['POST'])]
    public function signup(Request $request): JsonResponse
    {
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['email', 'password', 'role', 'invite_token']);
        $email = $this->email($b['email'] ?? null);
        $password = $this->password($b['password'] ?? null);
        $role = $b['role'] ?? 'patient';
        $invite = $b['invite_token'] ?? null;
        if (!in_array($role, ['patient', 'doctor', 'admin'], true)) {
            HttpInput::invalid('role', 'enum', 'Input should be a valid role');
        }
        if ($invite !== null && (!is_string($invite) || strlen($invite) < 32 || strlen($invite) > 256)) {
            HttpInput::invalid('invite_token', 'string_too_short', 'Invalid invitation');
        }
        if ($invite === null && $role === 'admin') {
            throw new ApiError(403, 'Admin accounts require an invitation.');
        }
        if ($invite === null && !$this->settings->read()['registration_open']) {
            throw new ApiError(403, 'New account registration is closed.');
        }
        $passwordHash = Passwords::hash($password);
        $raw = null;
        $userId = null;
        $this->write->run(function (Connection $db) use (
            $email,
            $passwordHash,
            $role,
            $invite,
            &$raw,
            &$userId,
        ): void {
            if ($invite === null && !$this->settings->read()['registration_open']) {
                throw new ApiError(403, 'New account registration is closed.');
            }
            if ($db->fetchOne('SELECT 1 FROM users WHERE email = ?', [$email])) {
                throw new ApiError(409, 'Email already registered');
            }
            $inv = $invite === null ? null : $this->claim($db, $invite, 'invite');
            if (
                $inv !== null &&
                ($inv['recipient_email'] !== $email ||
                    !in_array($inv['role'], ['patient', 'doctor', 'admin'], true))
            ) {
                throw new ApiError(400, 'This invitation is invalid or has expired.');
            }
            $actualRole = $inv['role'] ?? $role;
            $userId = Codec::newId();
            $now = Codec::dbTime($this->clock->now());
            $db->insert('users', [
                'id' => Codec::dbId($userId),
                'email' => $email,
                'role' => $actualRole,
                'created_at' => $now,
                'email_verified' => $inv ? 1 : 0,
                'is_active' => 1,
                'auth_version' => 0,
            ]);
            $db->insert('user_credentials', [
                'user_id' => Codec::dbId($userId),
                'password_hash' => $passwordHash,
            ]);
            if ($actualRole === 'patient') {
                $pid = Codec::newId();
                $db->insert('patients', [
                    'id' => Codec::dbId($pid),
                    'user_id' => Codec::dbId($userId),
                    'profile' => '{}',
                    'created_at' => $now,
                ]);
                foreach (
                    ['Conversation history', 'Body map reports', 'Profile information', 'Consultation notes']
                    as $cat
                ) {
                    $db->insert('consent_settings', [
                        'id' => Codec::dbId(Codec::newId()),
                        'patient_id' => Codec::dbId($pid),
                        'data_category' => $cat,
                        'shared' => 0,
                    ]);
                }
            }
            if ($inv === null) {
                $raw = $this->issue($db, 'verify_email', $email, $userId, null, 86400);
            }
        });
        if ($raw !== null) {
            $this->deliver($email, 'verify_email', $raw);
            return new JsonResponse(
                ['message' => 'Check your email for a verification link.', 'status' => 'verification_required'],
                202,
            );
        }
        return $this->authResult($userId, 201);
    }

    #[Route('/api/auth/invitations', methods: ['POST'])]
    public function invitation(Request $request): JsonResponse
    {
        $actor = $this->access->requireRole('admin');
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['email', 'role']);
        $email = $this->email($b['email'] ?? null);
        $role = $b['role'] ?? null;
        if (!in_array($role, ['patient', 'doctor', 'admin'], true)) {
            HttpInput::invalid('role', 'enum', 'Input should be a valid role');
        }
        $raw = $this->write->run(function (Connection $db) use ($email, $role, $actor): string {
            if (!$db->fetchOne("SELECT 1 FROM users WHERE id = ? AND role = 'admin' AND is_active = 1 AND email_verified = 1", [
                Codec::dbId($actor->id),
            ])) {
                throw new ApiError(401, 'Session is no longer valid');
            }
            if ($db->fetchOne('SELECT 1 FROM users WHERE email = ?', [$email])) {
                throw new ApiError(409, 'An account with this email already exists.');
            }
            return $this->issue($db, 'invite', $email, null, $role, 86400);
        });
        $this->deliver($email, 'invite', $raw);
        return new JsonResponse(
            ['message' => 'Invitation email queued for delivery.', 'status' => 'invitation_sent'],
            202,
        );
    }

    #[Route('/api/auth/verify-email', methods: ['POST'])]
    public function verify(Request $request): JsonResponse
    {
        $b = $this->tokenBody($request);
        $this->write->run(function (Connection $db) use ($b): void {
            $row = $this->claim($db, $b['token'], 'verify_email');
            if (!$row['user_id']) {
                throw new ApiError(400, 'This link is invalid or has expired.');
            }
            $n = $db->executeStatement('UPDATE users SET email_verified=1 WHERE id=? AND is_active=1', [
                Codec::dbId(Codec::uuid($row['user_id'])),
            ]);
            if ($n !== 1) {
                throw new ApiError(400, 'This link is invalid or has expired.');
            }
        });
        return new JsonResponse(['message' => 'Email verified. You can now sign in.']);
    }

    #[Route('/api/auth/verification/resend', methods: ['POST'])]
    public function resend(Request $request): JsonResponse
    {
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['email']);
        $this->resendOrReset($this->email($b['email'] ?? null), 'verify_email');
        return new JsonResponse($this->accepted(), 202);
    }

    #[Route('/api/auth/password-reset/request', methods: ['POST'])]
    public function resetRequest(Request $request): JsonResponse
    {
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['email']);
        $this->resendOrReset($this->email($b['email'] ?? null), 'reset_password');
        return new JsonResponse($this->accepted(), 202);
    }

    #[Route('/api/auth/password-reset/confirm', methods: ['POST'])]
    public function resetConfirm(Request $request): JsonResponse
    {
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['token', 'new_password']);
        $token = $this->tokenValue($b['token'] ?? null);
        $password = $this->password($b['new_password'] ?? null);
        $this->write->run(function (Connection $db) use ($token, $password): void {
            $c = $this->claim($db, $token, 'reset_password');
            if (!$c['user_id']) {
                throw new ApiError(400, 'This link is invalid or has expired.');
            }
            $id = Codec::uuid($c['user_id']);
            $user = $db->fetchAssociative('SELECT is_active FROM users WHERE id=?', [Codec::dbId($id)]);
            if (
                !$user ||
                !(bool) $user['is_active'] ||
                !$db->fetchOne('SELECT 1 FROM user_credentials WHERE user_id=?', [Codec::dbId($id)])
            ) {
                throw new ApiError(400, 'This link is invalid or has expired.');
            }
            $db->update(
                'user_credentials',
                ['password_hash' => Passwords::hash($password)],
                ['user_id' => Codec::dbId($id)],
            );
            $db->executeStatement('UPDATE users SET auth_version=auth_version+1 WHERE id=?', [Codec::dbId($id)]);
            $db->executeStatement(
                'UPDATE auth_tokens SET consumed_at=? WHERE user_id=? AND purpose=? AND consumed_at IS NULL',
                [Codec::dbTime($this->clock->now()), Codec::dbId($id), 'reset_password'],
            );
        });
        return new JsonResponse(['message' => 'Password updated. Sign in with your new password.']);
    }

    #[Route('/api/auth/login', methods: ['POST'])]
    public function login(Request $request): JsonResponse
    {
        $b = HttpInput::body($request);
        HttpInput::keys($b, ['email', 'password']);
        $email = $this->loginEmail($b['email'] ?? null);
        $password = $b['password'] ?? null;
        if (!is_string($password)) {
            HttpInput::invalid('password', 'string_type', 'Input should be a valid string');
        }
        $u = $this->db->fetchAssociative(
            'SELECT u.*,c.password_hash FROM users u JOIN user_credentials c ON c.user_id=u.id WHERE u.email=?',
            [$email],
        );
        if ($u === false) {
            throw new ApiError(401, 'Invalid email or password');
        }
        [$valid, $replacement] = Passwords::verify($password, $u['password_hash']);
        if (!$valid) {
            throw new ApiError(401, 'Invalid email or password');
        }
        if (!(bool) $u['is_active']) {
            throw new ApiError(403, 'This account is unavailable.');
        }
        if (!(bool) $u['email_verified']) {
            throw new ApiError(403, 'Verify your email before signing in.');
        }
        $sessionVersion = (int) $u['auth_version'];
        $this->write->run(function (Connection $db) use ($u, $replacement, &$sessionVersion): void {
            $current = $db->fetchAssociative(
                'SELECT u.is_active,u.email_verified,u.auth_version,c.password_hash FROM users u JOIN user_credentials c ON c.user_id=u.id WHERE u.id=?',
                [$u['id']],
            );
            if (
                !$current ||
                !(bool) $current['is_active'] ||
                !(bool) $current['email_verified'] ||
                !hash_equals($u['password_hash'], $current['password_hash'])
            ) {
                throw new ApiError(401, 'Invalid email or password');
            }
            if (
                $replacement !== null &&
                $db->executeStatement(
                    'UPDATE user_credentials SET password_hash=? WHERE user_id=? AND password_hash=?',
                    [$replacement, $u['id'], $u['password_hash']],
                ) !== 1
            ) {
                throw new ApiError(401, 'Invalid email or password');
            }
            $sessionVersion = (int) $current['auth_version'];
        });
        return $this->authResult(Codec::uuid($u['id']), 200, $sessionVersion);
    }

    #[Route('/api/auth/me', methods: ['GET'])]
    public function me(): JsonResponse
    {
        return new JsonResponse($this->identity($this->access->requireRole()));
    }

    private function authResult(string $id, int $status = 200, ?int $version = null): JsonResponse
    {
        $r = $this->db->fetchAssociative('SELECT role,auth_version FROM users WHERE id=?', [Codec::dbId($id)]);
        if (!$r) {
            throw new ApiError(401, 'Invalid credentials');
        }
        return new JsonResponse(
            [
                'access_token' => $this->tokens->issue($id, $r['role'], $version ?? (int) $r['auth_version']),
                'token_type' => 'bearer',
                'user' => $this->identity(new Actor($id, $r['role'], $this->patientId($id))),
            ],
            $status,
        );
    }
    private function identity(Actor $a): array
    {
        $u = $this->db->fetchAssociative(
            'SELECT id,email,role,created_at FROM users WHERE id=? AND is_active=1 AND email_verified=1',
            [Codec::dbId($a->id)],
        );
        if (!$u) {
            throw new ApiError(401, 'Invalid identity');
        }
        $menu = $this->db->fetchAllAssociative(
            'SELECT id,parent_id,role,path,label,icon,position FROM menu_items WHERE role=? ORDER BY position,id',
            [$a->role],
        );
        return [
            'id' => $a->id,
            'email' => $u['email'],
            'role' => $a->role,
            'created_at' => Codec::utc($u['created_at']),
            'patient_id' => $a->patientId,
            'menu' => $menu,
        ];
    }
    private function patientId(string $id): ?string
    {
        $p = $this->db->fetchOne('SELECT id FROM patients WHERE user_id=?', [Codec::dbId($id)]);
        return $p === false ? null : Codec::uuid($p);
    }
    private function issue(
        Connection $db,
        string $purpose,
        string $email,
        ?string $userId,
        ?string $role,
        int $seconds,
        bool $throttle = false,
    ): string {
        $now = $this->clock->now();
        $cut = Codec::dbTime($now->modify('-60 seconds'));
        if (
            $throttle && $db->fetchOne(
                'SELECT 1 FROM auth_tokens WHERE purpose=? AND recipient_email=? AND consumed_at IS NULL AND created_at>? LIMIT 1',
                [$purpose, $email, $cut],
            )
        ) {
            return '';
        }
        $db->executeStatement(
            'UPDATE auth_tokens SET consumed_at=? WHERE purpose=? AND recipient_email=? AND consumed_at IS NULL',
            [Codec::dbTime($now), $purpose, $email],
        );
        $token = rtrim(strtr(base64_encode(random_bytes(36)), '+/', '-_'), '=');
        $db->insert('auth_tokens', [
            'id' => Codec::dbId(Codec::newId()),
            'user_id' => $userId ? Codec::dbId($userId) : null,
            'purpose' => $purpose,
            'recipient_email' => $email,
            'role' => $role,
            'token_hash' => hash('sha256', $token),
            'expires_at' => Codec::dbTime($now->modify("+$seconds seconds")),
            'created_at' => Codec::dbTime($now),
        ]);
        return $token;
    }
    private function claim(Connection $db, string $token, string $purpose): array
    {
        $row = $db->fetchAssociative(
            'SELECT * FROM auth_tokens WHERE token_hash=? AND purpose=? AND consumed_at IS NULL',
            [hash('sha256', $token), $purpose],
        );
        if (!$row || new \DateTimeImmutable($row['expires_at'], new \DateTimeZone('UTC')) <= $this->clock->now()) {
            throw new ApiError(400, 'This link is invalid or has expired.');
        }
        $n = $db->executeStatement(
            'UPDATE auth_tokens SET consumed_at=? WHERE id=? AND consumed_at IS NULL AND expires_at>?',
            [Codec::dbTime($this->clock->now()), $row['id'], Codec::dbTime($this->clock->now())],
        );
        if ($n !== 1) {
            throw new ApiError(400, 'This link is invalid or has expired.');
        }
        return $row;
    }
    private function resendOrReset(string $email, string $purpose): void
    {
        $token = $this->write->run(function (Connection $db) use ($email, $purpose): string {
            $row = $db->fetchAssociative(
                'SELECT id FROM users WHERE email=? AND is_active=1' .
                    ($purpose === 'verify_email' ? ' AND email_verified=0' : ''),
                [$email],
            );
            if (!$row) {
                return '';
            }
            return $this->issue(
                $db,
                $purpose,
                $email,
                Codec::uuid($row['id']),
                null,
                $purpose === 'verify_email' ? 86400 : 3600,
                throttle: true,
            );
        });
        if ($token !== '') {
            $this->deliver($email, $purpose, $token, false);
        }
    }
    private function deliver(string $to, string $purpose, string $token, bool $reportFailure = true): void
    {
        if ($token === '') {
            return;
        }
        try {
            $origin = $this->publicOrigin();
            $path =
                $purpose === 'verify_email'
                    ? '/verify-email?token='
                    : ($purpose === 'invite'
                        ? '/signup?invite='
                        : '/forgot-password?token=');
            $url = $origin . $path . rawurlencode($token);
            $subject = match ($purpose) {
                'verify_email' => 'Verify your MedAssist email',
                'invite' => 'You are invited to MedAssist',
                default => 'Reset your MedAssist password',
            };
            $body =
                "$subject. This link expires in " .
                ($purpose === 'reset_password' ? 'one hour' : '24 hours') .
                ":\n\n$url\n";
            if (Config::get('AUTH_EMAIL_MODE', 'local') === 'smtp') {
                $host = trim(Config::get('AUTH_SMTP_HOST'));
                if (
                    $host === '' ||
                    (filter_var($host, FILTER_VALIDATE_IP) === false &&
                        preg_match('/\A[a-zA-Z0-9.-]+\z/', $host) !== 1)
                ) {
                    throw new \RuntimeException('SMTP host is invalid');
                }
                $port = filter_var(Config::get('AUTH_SMTP_PORT', '587'), FILTER_VALIDATE_INT, [
                    'options' => ['min_range' => 1, 'max_range' => 65535],
                ]);
                if ($port === false) {
                    throw new \RuntimeException('SMTP port is invalid');
                }
                $startTls = in_array(
                    strtolower(Config::get('AUTH_SMTP_STARTTLS', 'true')),
                    ['1', 'true', 'yes', 'on'],
                    true,
                );
                $transport = new EsmtpTransport($host, $port, false)->setAutoTls($startTls)->setRequireTls($startTls);
                $username = Config::get('AUTH_SMTP_USERNAME');
                if ($username !== '') {
                    $transport->setUsername($username)->setPassword(Config::get('AUTH_SMTP_PASSWORD'));
                }
                new Mailer($transport)->send(
                    new Email()
                        ->from(Config::get('AUTH_SMTP_FROM', 'MedAssist <no-reply@localhost>'))
                        ->to($to)
                        ->subject($subject)
                        ->text($body),
                );
                return;
            }
            if (Config::get('AUTH_EMAIL_MODE', 'local') !== 'local') {
                throw new \RuntimeException('Invalid email mode');
            }
            $dir = Config::get('AUTH_MAILBOX_DIR', Config::root() . '/var/auth-mailbox');
            if (!is_dir($dir) && !@mkdir($dir, 0700, true) && !is_dir($dir)) {
                throw new \RuntimeException('Cannot create outbox');
            }
            @chmod($dir, 0700);
            $file = $dir . '/' . bin2hex(random_bytes(16)) . '.eml';
            $tmp = $dir . '/.pending-' . bin2hex(random_bytes(16));
            $old = umask(0077);
            try {
                $handle = fopen($tmp, 'x');
            } finally {
                umask($old);
            }
            if ($handle === false) {
                throw new \RuntimeException('Cannot create outbox message');
            }
            try {
                if (fwrite($handle, "To: $to\nSubject: $subject\n\n$body") === false || !fflush($handle)) {
                    throw new \RuntimeException('Cannot write outbox message');
                }
                if (function_exists('fsync')) {
                    fsync($handle);
                }
            } finally {
                fclose($handle);
            }
            if (!rename($tmp, $file)) {
                throw new \RuntimeException('Cannot publish outbox message');
            }
        } catch (\Throwable $e) {
            $this->write->run(function (Connection $db) use ($token): void {
                $db->executeStatement(
                    'UPDATE auth_tokens SET consumed_at=? WHERE token_hash=? AND consumed_at IS NULL',
                    [Codec::dbTime($this->clock->now()), hash('sha256', $token)],
                );
            });
            if ($reportFailure) {
                throw new ApiError(503, 'Email delivery is temporarily unavailable. Please try again.');
            }
        }
    }
    private function publicOrigin(): string
    {
        $origin = Config::get('AUTH_PUBLIC_ORIGIN', 'http://localhost:5173');
        $parts = parse_url($origin);
        $host = is_array($parts) ? strtolower($parts['host'] ?? '') : '';
        $local = in_array($host, ['localhost', '127.0.0.1', '[::1]'], true);
        if (
            !is_array($parts) ||
            !in_array($parts['scheme'] ?? '', $local ? ['http', 'https'] : ['https'], true) ||
            $host === '' ||
            preg_match('/\A[a-z0-9.\-:\[\]]+\z/i', $host) !== 1 ||
            (isset($parts['port']) && ($parts['port'] < 1 || $parts['port'] > 65535)) ||
            isset($parts['user']) ||
            isset($parts['pass']) ||
            isset($parts['query']) ||
            isset($parts['fragment']) ||
            (isset($parts['path']) && !in_array($parts['path'], ['', '/'], true))
        ) {
            throw new \RuntimeException('Public auth origin is invalid');
        }
        return rtrim($origin, '/');
    }
    private function email(mixed $v): string
    {
        if (!is_string($v)) {
            HttpInput::invalid('email', 'value_error', 'Enter a valid email address.');
        }
        $email = mb_strtolower(trim($v), 'UTF-8');
        if (mb_strlen($email, 'UTF-8') > 320
            || filter_var($email, FILTER_VALIDATE_EMAIL, FILTER_FLAG_EMAIL_UNICODE) === false
            || preg_match('/\.(?:test|invalid|localhost|local|onion|example)\z/i', $email)) {
            HttpInput::invalid('email', 'value_error', 'Enter a valid email address.');
        }
        return $email;
    }
    private function loginEmail(mixed $v): string
    {
        if (!is_string($v)) {
            HttpInput::invalid('email', 'string_type', 'Input should be a valid string');
        }
        return mb_strtolower(trim($v), 'UTF-8');
    }
    private function password(mixed $v): string
    {
        if (!is_string($v) || mb_strlen($v, 'UTF-8') < 8 || mb_strlen($v, 'UTF-8') > 1024) {
            HttpInput::invalid('password', 'string_too_short', 'Password must contain at least 8 characters');
        }
        return $v;
    }
    private function tokenValue(mixed $v): string
    {
        if (!is_string($v) || strlen($v) < 32 || strlen($v) > 256) {
            HttpInput::invalid('token', 'string_too_short', 'Invalid token');
        }
        return $v;
    }
    private function tokenBody(Request $r): array
    {
        $b = HttpInput::body($r);
        HttpInput::keys($b, ['token']);
        $b['token'] = $this->tokenValue($b['token'] ?? null);
        return $b;
    }
    private function accepted(): array
    {
        return ['message' => 'If the account is eligible, an email will be sent shortly.'];
    }
}

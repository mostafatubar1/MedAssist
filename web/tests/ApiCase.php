<?php

declare(strict_types=1);

namespace App\Tests;

use App\Kernel;
use App\Shared\Clock;
use App\Shared\Database;
use App\Shared\Tokens;
use App\System\Schema;
use Doctrine\DBAL\Connection;
use PHPUnit\Framework\TestCase;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;

abstract class ApiCase extends TestCase
{
    protected Connection $db;
    protected array $fixtures;
    protected string $directory;
    private array $environment = [];
    private ?string $bearer = null;

    protected function setUp(): void
    {
        $this->directory = sys_get_temp_dir().'/medassist-php-test-'.bin2hex(random_bytes(8));
        mkdir($this->directory, 0700);
        $this->fixtures = json_decode(file_get_contents(dirname(__DIR__, 2).'/tests/parity/scenarios/actors.json'), true, flags: JSON_THROW_ON_ERROR);
        $settings = [
            'DATABASE_URL' => 'sqlite:///'.$this->directory.'/test.db',
            'JWT_SECRET' => 'synthetic-migration-only-secret-no-production',
            'JWT_EXPIRE_MINUTES' => '120',
            'MEDASSIST_CACHE_DIR' => $this->directory.'/cache',
            'AUTH_EMAIL_MODE' => 'local',
            'AUTH_MAILBOX_DIR' => $this->directory.'/mailbox',
            'FHIR_BASE_URL' => '',
            'FHIR_PATIENT_MAP' => '{}',
            'FHIR_BEARER_TOKEN' => '',
            'AI_BASE_URL' => 'http://127.0.0.1:1',
            'AI_SERVICE_TOKEN' => 'synthetic-worker-test-secret-at-least-32-bytes',
        ];
        foreach ($settings as $key => $value) {
            $this->environment[$key] = getenv($key);
            putenv($key.'='.$value);
        }
        $this->resetFixture('default');
    }

    protected function resetFixture(string $scenario): void
    {
        if ($scenario !== 'default') {
            throw new \InvalidArgumentException('Unknown fixture scenario.');
        }
        if (isset($this->db)) {
            $path = (new Database())->path();
            $this->db->close();
            unlink($path);
        }
        $this->db = (new Database())->open(true);
        (new Schema())->migrate($this->db);
        $time = '2026-12-18 12:00:00.000000';
        $hash = password_hash($this->fixtures['password'], PASSWORD_ARGON2ID);
        foreach ($this->fixtures['actors'] as $actor) {
            $id = str_replace('-', '', $actor['id']);
            $this->db->insert('users', [
                'id' => $id, 'email' => $actor['email'], 'role' => $actor['role'], 'email_verified' => 1,
                'is_active' => 1, 'auth_version' => 0, 'created_at' => $time,
            ]);
            $this->db->insert('user_credentials', ['user_id' => $id, 'password_hash' => $hash]);
        }
        foreach (['patient' => 'doctor', 'otherPatient' => 'otherDoctor'] as $patient => $doctor) {
            $actor = $this->fixtures['actors'][$patient];
            $id = str_replace('-', '', $actor['patientId']);
            $this->db->insert('patients', [
                'id' => $id, 'user_id' => str_replace('-', '', $actor['id']),
                'doctor_id' => str_replace('-', '', $this->fixtures['actors'][$doctor]['id']),
                'profile' => '{"name":"Synthetic Patient"}', 'created_at' => $time,
            ]);
            foreach (['Conversation history', 'Body map reports', 'Profile information', 'Consultation notes'] as $category) {
                $this->db->insert('consent_settings', [
                    'id' => bin2hex(random_bytes(16)), 'patient_id' => $id, 'data_category' => $category, 'shared' => 1,
                ]);
            }
        }
        $question = str_replace('-', '', $this->fixtures['questionId']);
        $this->db->insert('questions', [
            'id' => $question, 'author_id' => str_replace('-', '', $this->fixtures['actors']['patient']['id']),
            'patient_id' => str_replace('-', '', $this->fixtures['actors']['patient']['patientId']),
            'doctor_id' => str_replace('-', '', $this->fixtures['actors']['doctor']['id']),
            'request_id' => bin2hex(random_bytes(16)), 'status' => 'answered', 'category' => 'Symptoms',
            'text' => 'What is a polygon?', 'created_at' => $time,
        ]);
        $this->db->insert('answers', [
            'id' => str_replace('-', '', $this->fixtures['answerId']), 'question_id' => $question,
            'text' => 'A polygon is a closed shape. [1]', 'sources' =>
            '[{"chunk_id":"fixture-polygon","title":"Synthetic geometry","url":"https://example.com/geometry","snippet":"A polygon is a closed shape."}]',
            'created_at' => $time,
        ]);
        $this->as('anonymous');
    }

    protected function as(string $fixture): void
    {
        if ($fixture === 'anonymous') {
            $this->bearer = null;
            return;
        }
        $actor = $this->fixtures['actors'][$fixture];
        $this->bearer = (new Tokens($this->db, new Clock()))->issue($actor['id'], $actor['role'], 0);
    }

    protected function requestJson(string $method, string $path, ?array $body = null, array $headers = []): Response
    {
        $server = $this->bearer === null ? [] : ['HTTP_AUTHORIZATION' => 'Bearer '.$this->bearer];
        $server += ['CONTENT_TYPE' => 'application/json'];
        $request = Request::create($path, $method, server: $headers + $server,
            content: $body === null ? null : json_encode((object) $body, JSON_THROW_ON_ERROR));
        $kernel = new Kernel('test', false);
        try {
            return $kernel->handle($request);
        } finally {
            $kernel->shutdown();
        }
    }

    protected function json(Response $response): array
    {
        return json_decode($response->getContent(), true, flags: JSON_THROW_ON_ERROR);
    }

    protected function tearDown(): void
    {
        if (isset($this->db)) {
            $this->db->close();
        }
        foreach ($this->environment as $key => $old) {
            putenv($old === false ? $key : $key.'='.$old);
        }
        if (isset($this->directory)) {
            $files = new \RecursiveIteratorIterator(new \RecursiveDirectoryIterator($this->directory, \FilesystemIterator::SKIP_DOTS),
                \RecursiveIteratorIterator::CHILD_FIRST);
            foreach ($files as $file) {
                $file->isDir() ? rmdir($file->getPathname()) : unlink($file->getPathname());
            }
            rmdir($this->directory);
        }
    }
}

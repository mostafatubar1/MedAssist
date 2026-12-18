<?php

declare(strict_types=1);

namespace App\Tests;

final class SystemTest extends ApiCase
{
    public function testProbesAndOpenApi(): void
    {
        self::assertSame(['status' => 'ok'], $this->json($this->requestJson('GET', '/health')));
        self::assertSame(['status' => 'ready'], $this->json($this->requestJson('GET', '/ready')));
        self::assertCount(42, $this->json($this->requestJson('GET', '/openapi.json'))['paths']);
    }

    public function testCorsRejectsUnknownOrigin(): void
    {
        $response = $this->requestJson('OPTIONS', '/api/auth/login', headers: [
            'HTTP_ORIGIN' => 'http://not-allowed.invalid', 'HTTP_ACCESS_CONTROL_REQUEST_METHOD' => 'POST',
        ]);
        self::assertSame(400, $response->getStatusCode());
        self::assertFalse($response->headers->has('Access-Control-Allow-Origin'));
    }
}

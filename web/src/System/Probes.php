<?php

declare(strict_types=1);

namespace App\System;

use App\Shared\ApiError;
use App\Shared\Config;
use App\Shared\Database;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;

final readonly class Probes
{
    public function __construct(private Database $database, private Schema $schema)
    {
    }

    #[Route('/health', methods: ['GET'])]
    public function health(): JsonResponse
    {
        return new JsonResponse(['status' => 'ok']);
    }

    #[Route('/ready', methods: ['GET'])]
    public function ready(): JsonResponse
    {
        try {
            $ready = $this->schema->ready($this->database->connect());
        } catch (\Throwable) {
            throw new ApiError(503, 'The database could not be reached.');
        }
        if (!$ready) {
            throw new ApiError(503, 'Apply the MedAssist database migrations.');
        }
        return new JsonResponse(['status' => 'ready']);
    }

    #[Route('/openapi.json', methods: ['GET'])]
    public function openapi(): JsonResponse
    {
        return JsonResponse::fromJsonString(file_get_contents(Config::root().'/contracts/public.openapi.json'));
    }
}

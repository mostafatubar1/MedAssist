<?php

declare(strict_types=1);

namespace App\Evaluation;

use App\Shared\{Access, AiClient, ApiError};
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\Routing\Attribute\Route;

final readonly class EvaluationController
{
    public function __construct(private Access $access, private AiClient $ai)
    {
    }

    #[Route('/api/eval/status', methods: ['GET'])]
    public function status(): JsonResponse
    {
        $this->access->requireRole('admin');
        try {
            return new JsonResponse($this->ai->evaluation());
        } catch (ApiError) {
            throw new ApiError(503, 'Reviewed evaluation summary is unavailable.');
        }
    }
}

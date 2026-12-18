<?php

declare(strict_types=1);

namespace App\BodyMap;

use App\Questions\Preflight;
use App\Shared\{Access, ApiError, HttpInput};
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

final readonly class BodyMapController
{
    public function __construct(private Access $access)
    {
    }

    #[Route('/api/body-map/pain-reports', methods: ['POST'])]
    public function report(Request $request): never
    {
        $this->access->requireRole('patient', 'doctor');
        $body = HttpInput::body($request);
        HttpInput::keys($body, ['patient_id', 'body_region', 'pain_type', 'severity', 'duration']);
        HttpInput::uuid($body['patient_id'] ?? null, 'patient_id', 'body');
        foreach (['body_region', 'pain_type', 'duration'] as $key) {
            Preflight::label($body[$key] ?? null, $key, 120);
        }
        $severity = $body['severity'] ?? null;
        if (!is_int($severity) || $severity < 1 || $severity > 10) {
            HttpInput::invalid('severity', 'value_error', 'Severity must be an integer from 1 to 10.');
        }
        throw new ApiError(501, 'Pain report delivery is unavailable.');
    }
}

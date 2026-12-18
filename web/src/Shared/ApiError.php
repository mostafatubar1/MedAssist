<?php

declare(strict_types=1);

namespace App\Shared;

final class ApiError extends \RuntimeException
{
    public function __construct(
        public readonly int $status,
        public readonly string|array $detail,
        public readonly array $headers = [],
    ) {
        parent::__construct(is_string($detail) ? $detail : 'Invalid request');
    }
}

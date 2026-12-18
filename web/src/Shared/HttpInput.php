<?php

declare(strict_types=1);

namespace App\Shared;

use Symfony\Component\HttpFoundation\Request;

final class HttpInput
{
    public static function body(Request $request): array
    {
        try {
            $decoded = json_decode($request->getContent(), false, 64, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw new ApiError(422, [['loc' => ['body'], 'type' => 'json_invalid', 'msg' => 'Invalid JSON.']]);
        }
        if (!$decoded instanceof \stdClass) {
            throw new ApiError(422, [['loc' => ['body'], 'type' => 'model_attributes_type', 'msg' => 'Expected a JSON object.']]);
        }
        return (array) $decoded;
    }

    public static function invalid(string $key, string $type, string $message): never
    {
        throw new ApiError(422, [['loc' => $key === '' ? ['body'] : ['body', $key], 'type' => $type, 'msg' => $message]]);
    }

    public static function keys(array $body, array $allowed): void
    {
        if (array_diff_key($body, array_flip($allowed))) {
            self::invalid('', 'extra_forbidden', 'Extra inputs are not permitted');
        }
    }

    public static function uuid(mixed $value, string $name, string $location = 'path'): string
    {
        if (!is_string($value) || !Codec::validId($value)) {
            throw new ApiError(422, [['loc' => [$location, $name], 'type' => 'uuid_parsing', 'msg' => 'Input should be a valid UUID']]);
        }
        return Codec::uuid($value);
    }
}

<?php

declare(strict_types=1);

namespace App\Shared;

final class Config
{
    public static function get(string $key, string $default = ''): string
    {
        $value = getenv($key);
        return $value === false ? $default : $value;
    }

    public static function root(): string
    {
        return dirname(__DIR__, 3);
    }
}

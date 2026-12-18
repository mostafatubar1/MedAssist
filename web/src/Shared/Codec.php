<?php

declare(strict_types=1);

namespace App\Shared;

final class Codec
{
    public static function validId(string $id): bool
    {
        return preg_match('/\A(?:[a-f0-9]{32}|[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12})\z/i', $id) === 1;
    }

    public static function dbId(string $id): string
    {
        if (!self::validId($id)) {
            throw new \InvalidArgumentException('Invalid UUID.');
        }
        return strtolower(str_replace('-', '', $id));
    }

    public static function uuid(string $id): string
    {
        $hex = self::dbId($id);
        return substr($hex, 0, 8).'-'.substr($hex, 8, 4).'-'.substr($hex, 12, 4).'-'
            .substr($hex, 16, 4).'-'.substr($hex, 20);
    }

    public static function newId(): string
    {
        $bytes = random_bytes(16);
        $bytes[6] = chr((ord($bytes[6]) & 0x0f) | 0x40);
        $bytes[8] = chr((ord($bytes[8]) & 0x3f) | 0x80);
        return self::uuid(bin2hex($bytes));
    }

    public static function dbTime(\DateTimeInterface $time): string
    {
        return \DateTimeImmutable::createFromInterface($time)
            ->setTimezone(new \DateTimeZone('UTC'))->format('Y-m-d H:i:s.u');
    }

    public static function utc(string $time): string
    {
        $utc = (new \DateTimeImmutable($time, new \DateTimeZone('UTC')))->setTimezone(new \DateTimeZone('UTC'));
        return $utc->format($utc->format('u') === '000000' ? 'Y-m-d\TH:i:s\Z' : 'Y-m-d\TH:i:s.u\Z');
    }
}

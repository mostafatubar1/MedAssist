<?php

declare(strict_types=1);

namespace App\Questions;

use App\Shared\ApiError;
use App\Shared\HttpInput;

final class Preflight
{
    private const CATEGORIES = ['Symptoms', 'Treatments', 'Drug interactions', 'Preventive care'];
    private const PAIN_TYPES = ['Aching', 'Burning', 'Cramping', 'Pressure', 'Sharp', 'Tingling', 'Other'];

    public function validate(array $body, string $role): array
    {
        HttpInput::keys($body, ['request_id', 'text', 'category', 'body_map', 'external_ok']);
        $request = HttpInput::uuid($body['request_id'] ?? null, 'request_id', 'body');
        $text = self::label($body['text'] ?? null, 'text', 1200);
        $category = $body['category'] ?? null;
        if (!in_array($category, self::CATEGORIES, true)) {
            HttpInput::invalid('category', 'enum', 'Choose a listed category.');
        }
        if (!is_bool($body['external_ok'] ?? null)) {
            HttpInput::invalid('external_ok', 'bool_type', 'Input should be a valid boolean');
        }
        $labels = $this->labels($body['body_map'] ?? null);
        if ($labels !== [] && $role !== 'patient') {
            throw new ApiError(422, 'Body maps are available for patient questions.');
        }
        $this->refuse($text);
        if ($body['external_ok'] !== true) {
            throw new ApiError(422, 'Confirm permission for this general question and bounded evidence before submitting.');
        }
        return [$request, $text, $category, $labels];
    }

    private function labels(mixed $map): array
    {
        if ($map === null) {
            return [];
        }
        if (!$map instanceof \stdClass) {
            HttpInput::invalid('body_map', 'model_attributes_type', 'Expected a body map object.');
        }
        HttpInput::keys((array) $map, ['created_at', 'areas']);
        try {
            $instant = $map->created_at ?? '';
            if (!is_string($instant) || !preg_match('/\A\d{4}-\d\d-\d\d[T ]\d\d:\d\d:\d\d(?:\.\d+)?(?:Z|[+\-]\d\d:\d\d)\z/', $instant)) {
                throw new \InvalidArgumentException();
            }
            new \DateTimeImmutable($instant);
            $errors = \DateTimeImmutable::getLastErrors();
            if ($errors !== false && ($errors['warning_count'] || $errors['error_count'])) {
                throw new \InvalidArgumentException();
            }
        } catch (\Exception) {
            HttpInput::invalid('body_map', 'timezone_aware', 'A valid timestamp with timezone is required.');
        }
        $areas = $map->areas ?? null;
        if (!is_array($areas) || count($areas) < 1 || count($areas) > 24) {
            HttpInput::invalid('body_map', 'value_error', 'Questions can include 1 to 24 body-map areas.');
        }
        $ids = [];
        $labels = [];
        foreach ($areas as $area) {
            if (!$area instanceof \stdClass) {
                HttpInput::invalid('body_map', 'model_attributes_type', 'Expected a body map area.');
            }
            HttpInput::keys((array) $area, ['id', 'region', 'pain_type', 'severity', 'duration']);
            $id = self::label($area->id ?? null, 'body_map', 120);
            if (isset($ids[$id]) || !in_array($area->pain_type ?? null, self::PAIN_TYPES, true)
                || !is_int($area->severity ?? null) || $area->severity < 1 || $area->severity > 10) {
                HttpInput::invalid('body_map', 'value_error', 'Each area needs a distinct ID, pain type and severity from 1 to 10.');
            }
            $ids[$id] = true;
            self::label($area->duration ?? null, 'body_map', 80);
            $labels[] = self::label($area->region ?? null, 'body_map', 120);
        }
        return $labels;
    }

    public static function label(mixed $raw, string $field, int $max): string
    {
        $text = is_string($raw) ? preg_replace('/\A\s+|\s+\z/u', '', $raw) : '';
        if ($text === '' || mb_strlen($text) > $max) {
            HttpInput::invalid($field, 'string_type', 'Enter text within the allowed length.');
        }
        return $text;
    }

    private function refuse(string $question): void
    {
        $checks = [
            '/\b(?:\w+@\w+\.\w+|\+?\d[\d ()-]{7,}\d|\d{3}-\d{2}-\d{4}|my name is|i am called|my address is|my date of birth is)\b/iu'
                => 'Remove personal identifiers and submit only a general educational question.',
            "/\b(?:emergency|life[- ]threatening|can't breathe|cannot breathe|severe chest pain|overdose|suicid(?:e|al))\b/iu"
                => 'For urgent or severe symptoms, contact local emergency services. This tool cannot assess emergencies.',
            '/\b(?:diagnose me|diagnose my|what (?:should|can) i do|should i (?:take|stop|start|change)|prescribe|change my dose|adjust my dose|is it safe for me|can i take .* with|what medication should i|do i have)\b/iu'
                => 'This service can explain general health information, but cannot make personal diagnosis or treatment decisions.',
        ];
        foreach ($checks as $rule => $message) {
            if (preg_match($rule, $question)) {
                throw new ApiError(422, $message);
            }
        }
    }
}

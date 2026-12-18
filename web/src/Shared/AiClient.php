<?php

declare(strict_types=1);

namespace App\Shared;

final readonly class AiClient
{
    public function __construct(private Clock $clock)
    {
    }

    public function answer(string $question, string $category, array $labels, \DateTimeImmutable $deadline): array
    {
        $remaining = (float) $deadline->format('U.u') - (float) $this->clock->now()->format('U.u');
        if ($remaining <= 0) {
            throw new ApiError(504, Pending::REASON);
        }
        [$status, $data, $headers] = $this->call('POST', 'answer', [
            'question' => $question, 'category' => $category, 'region_labels' => $labels, 'external_ok' => true,
            'deadline_utc' => $deadline->format('Y-m-d\TH:i:s.u\Z'),
        ], $remaining);
        if ($status === 200) {
            return $this->outcome($data);
        }
        $code = $data['code'] ?? null;
        $safe = match ([$status, $code]) {
            [422, 'query_too_long'] => [422, $labels !== []
                ? 'The question and attached areas exceed the local evidence encoder limit. Shorten the question or exclude the map.'
                : 'The question is too long for the local evidence encoder. Shorten it and try again.'],
            [422, 'refused'] => [422, 'Submit only a general educational question.'],
            [429, 'rate_limited'] => [429, 'The answer service is rate limited. Try again later.'],
            [503, 'index_unavailable'] => [503, 'The local knowledge base is unavailable.'],
            [503, 'not_configured'] => [503, 'The answer service is not configured.'],
            [503, 'busy'] => [503, 'The answer service is busy. Try again later.'],
            [504, 'deadline_expired'] => [504, Pending::REASON],
            default => [502, 'The answer service could not complete this request.'],
        };
        $retry = $headers['retry-after'][0] ?? '';
        if ($safe[0] === 429 && strlen($retry) <= 80
            && preg_match('/\A(?:[0-9]+|(?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{2} [A-Z][a-z]{2} \d{4} \d{2}:\d{2}:\d{2} GMT)\z/', $retry)) {
            throw new ApiError(429, $safe[1], ['Retry-After' => $retry]);
        }
        throw new ApiError($safe[0], $safe[1]);
    }

    public function evaluation(): array
    {
        [$status, $data] = $this->call('GET', 'evaluation', null, 5.0);
        if ($status !== 200 || array_keys($data) !== ['run']
            || ($data['run'] !== null && (!is_array($data['run']) || array_is_list($data['run'])))) {
            throw new ApiError(503, 'Reviewed evaluation summary is unavailable.');
        }
        return $data;
    }

    private function outcome(array $data): array
    {
        $fields = array_keys($data);
        sort($fields);
        if ($fields === ['reason_code', 'status'] && $data['status'] === 'abstained'
            && in_array($data['reason_code'], ['insufficient_evidence', 'unsupported_answer'], true)) {
            return $data;
        }
        if ($fields !== ['sources', 'status', 'text'] || $data['status'] !== 'answered' || !is_string($data['text'])
            || !is_array($data['sources']) || !array_is_list($data['sources'])
            || count($data['sources']) < 1 || count($data['sources']) > 3) {
            throw new ApiError(502, 'The answer service returned an invalid result.');
        }
        $parts = [];
        foreach ($data['sources'] as $index => $source) {
            $keys = is_array($source) ? array_keys($source) : [];
            sort($keys);
            if ($keys !== ['chunk_id', 'snippet', 'title', 'url']) {
                throw new ApiError(502, 'The answer service returned an invalid source.');
            }
            foreach (['chunk_id' => 300, 'title' => 500, 'snippet' => 500, 'url' => 2048] as $key => $max) {
                if (!is_string($source[$key]) || trim($source[$key]) === '' || mb_strlen($source[$key]) > $max) {
                    throw new ApiError(502, 'The answer service returned an invalid source.');
                }
            }
            $url = parse_url($source['url']);
            if ($url === false || !in_array($url['scheme'] ?? '', ['http', 'https'], true)
                || empty($url['host']) || isset($url['user']) || isset($url['pass'])
                || preg_match('/[\\\\\x00-\x20\x7f]/', $source['url'])) {
                throw new ApiError(502, 'The answer service returned an invalid source.');
            }
            $parts[] = $source['snippet'].' ['.($index + 1).']';
        }
        if ($data['text'] !== implode("\n\n", $parts)) {
            throw new ApiError(502, 'The answer service returned an invalid result.');
        }
        return $data;
    }

    private function call(string $method, string $endpoint, ?array $payload, float $duration): array
    {
        $base = rtrim(Config::get('AI_BASE_URL', 'http://127.0.0.1:8010'), '/');
        $token = Config::get('AI_SERVICE_TOKEN');
        if (!preg_match('~\Ahttp://(?:127\.0\.0\.1|\[::1\]):[0-9]{1,5}\z~', $base)
            || strlen($token) < 32 || preg_match('/\s/', $token)) {
            throw new ApiError(503, 'The answer service is not configured.');
        }
        $body = '';
        $headers = [];
        $oversized = false;
        $requestHeaders = ['Authorization: Bearer '.$token, 'Accept: application/json'];
        if ($payload !== null) {
            $requestHeaders[] = 'Content-Type: application/json';
        }
        $curl = curl_init($base.'/internal/v1/'.$endpoint);
        $milliseconds = max(1, (int) floor($duration * 1000));
        $options = [
            CURLOPT_CUSTOMREQUEST => $method, CURLOPT_PROTOCOLS_STR => 'http', CURLOPT_PROXY => '',
            CURLOPT_HTTPHEADER => $requestHeaders, CURLOPT_FOLLOWLOCATION => false,
            CURLOPT_CONNECTTIMEOUT_MS => min(2000, $milliseconds), CURLOPT_TIMEOUT_MS => $milliseconds,
            CURLOPT_FRESH_CONNECT => true, CURLOPT_FORBID_REUSE => true,
            CURLOPT_HEADERFUNCTION => static function ($curl, string $header) use (&$headers): int {
                if (stripos($header, 'Retry-After:') === 0) {
                    $headers['retry-after'][] = trim(substr($header, strlen('Retry-After:')));
                }
                return strlen($header);
            },
            CURLOPT_WRITEFUNCTION => static function ($curl, string $chunk) use (&$body, &$oversized): int {
                if (strlen($body) + strlen($chunk) > 65536) {
                    $oversized = true;
                    return 0;
                }
                $body .= $chunk;
                return strlen($chunk);
            },
        ];
        if ($payload !== null) {
            $options[CURLOPT_POSTFIELDS] = json_encode($payload, JSON_THROW_ON_ERROR);
        }
        curl_setopt_array($curl, $options);
        $delivered = curl_exec($curl);
        $status = (int) curl_getinfo($curl, CURLINFO_RESPONSE_CODE);
        if ($oversized) {
            throw new ApiError(502, 'The answer service returned an invalid result.');
        }
        if ($delivered === false) {
            if ($method === 'POST' && (bool) curl_getinfo($curl, CURLINFO_REQUEST_SIZE)) {
                throw new ApiError(504, Pending::REASON);
            }
            throw new ApiError(503, 'The answer service is unavailable.');
        }
        if (in_array($status, [401, 403], true)) {
            throw new ApiError(503, 'The answer service is unavailable.');
        }
        try {
            $data = json_decode($body, true, 24, JSON_THROW_ON_ERROR);
        } catch (\JsonException) {
            throw new ApiError(502, 'The answer service returned an invalid result.');
        }
        if (!is_array($data) || array_is_list($data)) {
            throw new ApiError(502, 'The answer service returned an invalid result.');
        }
        return [$status, $data, $headers];
    }
}

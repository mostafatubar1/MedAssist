<?php

declare(strict_types=1);

namespace App\Clinical;

use App\Shared\ApiError;
use App\Shared\Codec;
use App\Shared\Config;
use Symfony\Contracts\HttpClient\HttpClientInterface;

final readonly class FhirClient
{
    private const IDENTIFIER = 'urn:medassist:consultation-note';
    private const UNCERTAIN = 'FHIR delivery is unconfirmed. Check the chart or retry this same note.';

    public function __construct(private HttpClientInterface $http)
    {
    }

    private function base(): string
    {
        $base = rtrim(Config::get('FHIR_BASE_URL'), '/');
        $url = parse_url($base);
        $local = in_array($url['host'] ?? '', ['127.0.0.1', 'localhost', '[::1]'], true);
        $scheme = $url['scheme'] ?? '';
        if (!$url || empty($url['host']) || isset($url['user']) || isset($url['pass'])
            || isset($url['query']) || isset($url['fragment'])
            || ($scheme !== 'https' && !($scheme === 'http' && $local && Config::get('FHIR_BEARER_TOKEN') === ''))) {
            throw new ApiError(503, 'Configure a trusted HTTPS FHIR endpoint.');
        }
        return $base;
    }

    private function request(string $method, string $path, array $options = []): array
    {
        $headers = ['Accept' => 'application/fhir+json', 'Cache-Control' => 'no-cache'];
        if (($token = Config::get('FHIR_BEARER_TOKEN')) !== '') {
            $headers['Authorization'] = 'Bearer '.$token;
        }
        $options['headers'] = array_merge($headers, $options['headers'] ?? []);
        $options['max_redirects'] = 0;
        $options['timeout'] = 8;
        $options['max_duration'] = 8;
        $options['no_proxy'] = '127.0.0.1,localhost,::1';
        $url = $this->base().'/'.$path;
        try {
            $response = $this->http->request($method, $url, $options);
            $status = $response->getStatusCode();
            return $status >= 200 && $status < 300 ? $response->toArray(false) : throw new \RuntimeException();
        } catch (\Throwable) {
            throw new ApiError(502, $method === 'POST' ? self::UNCERTAIN : 'The linked FHIR chart or document could not be verified.');
        }
    }

    private function validId(mixed $id): bool
    {
        return is_string($id) && !in_array($id, ['.', '..'], true) && preg_match('/\A[A-Za-z0-9.-]{1,64}\z/', $id);
    }

    private function mappedChart(string $patient): ?string
    {
        $mapping = json_decode(Config::get('FHIR_PATIENT_MAP', '{}'), true);
        $id = is_array($mapping) ? ($mapping[$patient] ?? null) : null;
        return $this->validId($id) ? $id : null;
    }

    public function chart(string $patient): array
    {
        $id = $this->mappedChart($patient);
        if ($id === null || Config::get('FHIR_BASE_URL') === '') {
            throw new ApiError(503, 'No FHIR chart is configured for this patient.');
        }
        $record = $this->request('GET', 'Patient/'.rawurlencode($id));
        if (($record['resourceType'] ?? null) !== 'Patient' || ($record['id'] ?? null) !== $id
            || (array_key_exists('active', $record) && $record['active'] !== true)) {
            throw new ApiError(502, 'The FHIR endpoint returned an unexpected patient.');
        }
        return ['id' => $id];
    }

    public function configured(string $patient): bool
    {
        return Config::get('FHIR_BASE_URL') !== '' && $this->mappedChart($patient) !== null;
    }

    public function export(array $note, string $chart): string
    {
        $noteId = Codec::uuid($note['id']);
        $identifier = self::IDENTIFIER.'|'.$noteId;
        $created = $this->request('POST', 'DocumentReference', [
            'json' => [
                'resourceType' => 'DocumentReference', 'status' => 'current',
                'identifier' => [['system' => self::IDENTIFIER, 'value' => $noteId]],
                'subject' => ['reference' => 'Patient/'.$chart],
                'content' => [['attachment' => ['contentType' => 'text/plain; charset=utf-8',
                    'data' => base64_encode($note['text'])]]],
            ],
            'headers' => [
                'Content-Type' => 'application/fhir+json',
                'If-None-Exist' => 'identifier='.rawurlencode($identifier),
                'Prefer' => 'return=representation',
            ],
        ]);
        $id = $created['id'] ?? null;
        if (!$this->validId($id)) {
            throw new ApiError(502, self::UNCERTAIN);
        }
        $document = $this->request('GET', 'DocumentReference/'.rawurlencode($id));
        if (!$this->matches($document, $note, $chart, $id)) {
            throw new ApiError(502, 'The saved FHIR document could not be verified.');
        }
        return $id;
    }

    public function verifyExisting(array $note, string $chart): bool
    {
        $id = $note['ehr_document_id'] ?? null;
        if (!$this->validId($id)) {
            return false;
        }
        try {
            return $this->matches($this->request('GET', 'DocumentReference/'.rawurlencode($id)), $note, $chart, $id);
        } catch (ApiError) {
            return false;
        }
    }

    private function matches(array $document, array $note, string $chart, string $id): bool
    {
        $reference = 'Patient/'.$chart;
        if (($document['resourceType'] ?? null) !== 'DocumentReference' || ($document['id'] ?? null) !== $id
            || !in_array($document['subject']['reference'] ?? null, [$reference, $this->base().'/'.$reference], true)
            || !is_array($document['identifier'] ?? null) || !is_array($document['content'] ?? null)) {
            return false;
        }
        $noteId = Codec::uuid($note['id']);
        $identifierFound = false;
        foreach ($document['identifier'] as $identifier) {
            if (($identifier['system'] ?? null) === self::IDENTIFIER && ($identifier['value'] ?? null) === $noteId) {
                $identifierFound = true;
                break;
            }
        }
        if (!$identifierFound) {
            return false;
        }
        $attachment = base64_encode($note['text']);
        foreach ($document['content'] as $content) {
            if (($content['attachment']['data'] ?? null) === $attachment) {
                return true;
            }
        }
        return false;
    }
}

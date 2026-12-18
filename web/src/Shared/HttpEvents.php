<?php

declare(strict_types=1);

namespace App\Shared;

use Symfony\Component\EventDispatcher\Attribute\AsEventListener;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\HttpFoundation\Response;
use Symfony\Component\HttpKernel\Event\ExceptionEvent;
use Symfony\Component\HttpKernel\Event\RequestEvent;
use Symfony\Component\HttpKernel\Event\ResponseEvent;
use Symfony\Component\HttpKernel\Exception\HttpExceptionInterface;

final class HttpEvents
{
    private function origin(Request $request): ?string
    {
        $origin = $request->headers->get('Origin');
        $origins = Config::get('CORS_ORIGINS', 'http://localhost:5173,http://127.0.0.1:5173');
        return $origin !== null && in_array($origin, array_map('trim', explode(',', $origins)), true)
            ? $origin : null;
    }

    #[AsEventListener(priority: 48)]
    public function preflight(RequestEvent $event): void
    {
        $request = $event->getRequest();
        if (!$event->isMainRequest() || !$request->isMethod('OPTIONS')
            || !$request->headers->has('Origin') || !$request->headers->has('Access-Control-Request-Method')) {
            return;
        }
        $methods = ['DELETE', 'GET', 'HEAD', 'OPTIONS', 'PATCH', 'POST', 'PUT'];
        if ($this->origin($request) === null
            || !in_array($request->headers->get('Access-Control-Request-Method'), $methods, true)) {
            $event->setResponse(new JsonResponse(['detail' => 'Disallowed CORS request'], 400));
            return;
        }
        $event->setResponse(new Response('OK', 200, [
            'Access-Control-Allow-Methods' => implode(', ', $methods),
            'Access-Control-Allow-Headers' => $request->headers->get('Access-Control-Request-Headers', ''),
            'Access-Control-Max-Age' => '600',
        ]));
    }

    #[AsEventListener]
    public function response(ResponseEvent $event): void
    {
        $response = $event->getResponse();
        $response->headers->set('Cache-Control', 'no-store');
        $response->headers->set('X-Content-Type-Options', 'nosniff');
        $response->setVary('Origin', false);
        if ($origin = $this->origin($event->getRequest())) {
            $response->headers->set('Access-Control-Allow-Origin', $origin);
            $response->headers->set('Access-Control-Allow-Credentials', 'true');
            $response->headers->set('Access-Control-Expose-Headers', 'Retry-After');
        }
    }

    #[AsEventListener(priority: -8)]
    public function exception(ExceptionEvent $event): void
    {
        $error = $event->getThrowable();
        if ($error instanceof ApiError) {
            $event->setResponse(new JsonResponse(['detail' => $error->detail], $error->status, $error->headers));
            return;
        }
        $status = $error instanceof HttpExceptionInterface ? $error->getStatusCode() : 500;
        $detail = match ($status) {
            401 => 'Not authenticated',
            403 => 'Access denied',
            404 => 'Not Found',
            405 => 'Method Not Allowed',
            default => 'The service could not complete this request.',
        };
        $headers = $error instanceof HttpExceptionInterface ? $error->getHeaders() : [];
        $event->setResponse(new JsonResponse(['detail' => $detail], $status, $headers));
    }
}

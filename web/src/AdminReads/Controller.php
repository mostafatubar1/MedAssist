<?php

declare(strict_types=1);

namespace App\AdminReads;

use App\Shared\Access;
use App\Shared\ApiError;
use App\Shared\Clock;
use App\Shared\Codec;
use App\Shared\Pending;
use App\Shared\Settings;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

#[Route('/api/admin')]
final readonly class Controller
{
    public function __construct(
        private Access $access,
        private Connection $db,
        private Pending $pending,
        private Settings $settings,
        private Clock $clock,
    ) {
    }

    private function admin(): void
    {
        $this->access->requireRole('admin');
    }

    private function date(?string $value): ?string
    {
        return $value === null ? null : Codec::utc($value);
    }

    #[Route('/users', methods: ['GET'])]
    public function users(): JsonResponse
    {
        $this->admin();
        $rows = $this->db->fetchAllAssociative(
            'SELECT u.*, p.id patient_id, p.doctor_id FROM users u '
            .'LEFT JOIN patients p ON p.user_id = u.id ORDER BY u.email'
        );
        $users = array_map(fn (array $row): array => [
            'id' => Codec::uuid($row['id']),
            'email' => $row['email'],
            'role' => $row['role'],
            'is_active' => (bool) $row['is_active'],
            'email_verified' => (bool) $row['email_verified'],
            'display_name' => $row['display_name'],
            'archived_at' => $this->date($row['archived_at']),
            'patient_id' => $row['patient_id'] ? Codec::uuid($row['patient_id']) : null,
            'doctor_id' => $row['doctor_id'] ? Codec::uuid($row['doctor_id']) : null,
        ], $rows);

        return new JsonResponse($users);
    }

    #[Route('/settings', methods: ['GET'])]
    public function settings(): JsonResponse
    {
        $this->admin();

        return new JsonResponse($this->settings->read());
    }

    #[Route('/analytics', methods: ['GET'])]
    public function analytics(): JsonResponse
    {
        $this->admin();
        $this->pending->reconcile();

        $until = $this->clock->now();
        $since = $until->modify('-30 days');
        $from = Codec::dbTime($since);
        $to = Codec::dbTime($until);
        $window = ' FROM questions q WHERE q.created_at >= ? AND q.created_at <= ?';

        $questions = (int) $this->db->fetchOne('SELECT COUNT(*)'.$window, [$from, $to]);
        $submitters = (int) $this->db->fetchOne(
            'SELECT COUNT(DISTINCT author_id)'.$window,
            [$from, $to]
        );
        $answered = (int) $this->db->fetchOne(
            "SELECT COUNT(*){$window} AND status = 'answered'",
            [$from, $to]
        );

        $dailyRows = $this->db->fetchAllAssociative(
            "SELECT date(q.created_at) date, u.role, q.category, "
            ."COALESCE(q.status, 'unknown') status, COUNT(*) count "
            .'FROM questions q JOIN users u ON u.id = q.author_id '
            .'WHERE q.created_at >= ? AND q.created_at <= ? '
            .'GROUP BY date(q.created_at), u.role, q.category, q.status '
            .'ORDER BY date(q.created_at) DESC',
            [$from, $to]
        );
        $daily = array_map(static fn (array $row): array => [
            'date' => $row['date'],
            'role' => $row['role'],
            'category' => $row['category'] ?? 'General',
            'status' => $row['status'],
            'count' => (int) $row['count'],
        ], $dailyRows);

        [$helpful, $notHelpful, $accuracyConcerns] = $this->feedbackTotals($from, $to);
        [$concernsByCategory, $concernsBySource] = $this->concernBreakdown($from, $to);

        return new JsonResponse([
            'since' => $since->format('Y-m-d\\TH:i:s.u\\Z'),
            'until' => $until->format('Y-m-d\\TH:i:s.u\\Z'),
            'active_submitters' => $submitters,
            'questions' => $questions,
            'answered' => $answered,
            'helpful' => $helpful,
            'not_helpful' => $notHelpful,
            'accuracy_concerns' => $accuracyConcerns,
            'daily' => $daily,
            'concerns_by_category' => (object) $concernsByCategory,
            'concerns_by_source' => (object) array_slice($concernsBySource, 0, 10, true),
        ]);
    }

    private function feedbackTotals(string $from, string $to): array
    {
        $rows = $this->db->fetchAllAssociative(
            'SELECT f.rating, f.accuracy_concern, COUNT(*) count '
            .'FROM answer_feedback f JOIN answers a ON a.id = f.answer_id '
            .'JOIN questions q ON q.id = a.question_id '
            .'WHERE q.created_at >= ? AND q.created_at <= ? '
            .'GROUP BY f.rating, f.accuracy_concern',
            [$from, $to]
        );

        $helpful = 0;
        $notHelpful = 0;
        $concerns = 0;
        foreach ($rows as $row) {
            if ($row['rating'] === 'helpful') {
                $helpful += (int) $row['count'];
            }
            if ($row['rating'] === 'not-helpful') {
                $notHelpful += (int) $row['count'];
            }
            if ($row['accuracy_concern']) {
                $concerns += (int) $row['count'];
            }
        }

        return [$helpful, $notHelpful, $concerns];
    }

    private function concernBreakdown(string $from, string $to): array
    {
        $rows = $this->db->fetchAllAssociative(
            'SELECT q.category, a.sources FROM answer_feedback f '
            .'JOIN answers a ON a.id = f.answer_id '
            .'JOIN questions q ON q.id = a.question_id '
            .'WHERE f.accuracy_concern = 1 AND q.created_at >= ? AND q.created_at <= ?',
            [$from, $to]
        );

        $byCategory = [];
        $bySource = [];
        foreach ($rows as $row) {
            $category = $row['category'] ?: 'General';
            $byCategory[$category] = ($byCategory[$category] ?? 0) + 1;

            $titles = [];
            foreach (json_decode($row['sources'], true) ?: [] as $source) {
                if (isset($source['title']) && is_string($source['title'])) {
                    $titles[$source['title']] = true;
                }
            }
            foreach (array_keys($titles) as $title) {
                $bySource[$title] = ($bySource[$title] ?? 0) + 1;
            }
        }
        arsort($byCategory);
        arsort($bySource);

        return [$byCategory, $bySource];
    }

    #[Route('/reviews', methods: ['GET'])]
    public function reviews(Request $request): JsonResponse
    {
        $this->admin();
        $offset = $this->reviewOffset($request);
        $rows = $this->db->fetchAllAssociative(
            'SELECT f.*, a.id answer_id, a.question_id, a.created_at answer_created, a.sources, '
            .'q.category, t.status triage_status, t.feedback_version, t.updated_at triage_updated '
            .'FROM answer_feedback f JOIN answers a ON a.id = f.answer_id '
            .'JOIN questions q ON q.id = a.question_id '
            .'LEFT JOIN answer_triage t ON t.answer_id = a.id '
            .'ORDER BY f.accuracy_concern DESC, a.created_at DESC, a.id LIMIT 26 OFFSET ?',
            [$offset]
        );

        $items = array_map(fn (array $row): array => $this->reviewItem($row), array_slice($rows, 0, 25));

        return new JsonResponse(['items' => $items, 'has_more' => count($rows) > 25]);
    }

    private function reviewOffset(Request $request): int
    {
        $offset = $request->query->get('offset', '0');
        if (!is_string($offset) || !ctype_digit($offset)) {
            throw new ApiError(422, [[
                'loc' => ['query', 'offset'],
                'type' => 'int_parsing',
                'msg' => 'Input should be a valid integer',
            ]]);
        }
        if ((int) $offset < 0) {
            throw new ApiError(422, [[
                'loc' => ['query', 'offset'],
                'type' => 'greater_than_equal',
                'msg' => 'Input should be greater than or equal to 0',
            ]]);
        }

        return (int) $offset;
    }

    private function reviewItem(array $row): array
    {
        $sources = json_decode($row['sources'], true) ?: [];
        $triageIsCurrent = $row['triage_status'] !== null
            && $row['feedback_version'] === $row['version'];
        $titles = [];
        $passageIds = [];
        foreach ($sources as $source) {
            if (isset($source['title']) && is_string($source['title'])) {
                $titles[] = $source['title'];
            }
            if (isset($source['chunk_id']) && is_string($source['chunk_id'])) {
                $passageIds[$source['chunk_id']] = true;
            }
        }

        return [
            'answer_id' => Codec::uuid($row['answer_id']),
            'question_id' => Codec::uuid($row['question_id']),
            'category' => $row['category'],
            'created_at' => $this->date($row['answer_created']),
            'status' => $triageIsCurrent ? $row['triage_status'] : null,
            'version' => Codec::uuid($row['version']),
            'updated_at' => $triageIsCurrent ? $this->date($row['triage_updated']) : null,
            'rating' => $row['rating'],
            'accuracy_concern' => (bool) $row['accuracy_concern'],
            'sources' => $titles,
            'passage_ids' => array_keys($passageIds),
        ];
    }
}

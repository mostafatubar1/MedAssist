<?php

declare(strict_types=1);

namespace App\Community;

use App\Shared\Access;
use App\Shared\Actor;
use App\Shared\ApiError;
use App\Shared\Audit;
use App\Shared\Clock;
use App\Shared\Codec;
use App\Shared\ForumAccess;
use App\Shared\HttpInput;
use App\Shared\Write;
use Doctrine\DBAL\Connection;
use Symfony\Component\HttpFoundation\JsonResponse;
use Symfony\Component\HttpFoundation\Request;
use Symfony\Component\Routing\Attribute\Route;

#[Route('/api/forum')]
final readonly class Controller
{
    public function __construct(
        private Access $access,
        private Connection $db,
        private ForumAccess $policy,
        private Write $write,
        private Audit $audit,
        private Clock $clock,
    ) {}
    private function id(string $id): string
    {
        return Codec::dbId($id);
    }
    private function dt(string $v): string
    {
        return Codec::utc($v);
    }
    private function member(): Actor
    {
        return $this->access->requireRole('patient', 'doctor');
    }
    private function topicOut(array $t, Actor $a, bool $nested = true): array
    {
        $author = $this->db->fetchOne('SELECT role FROM users WHERE id=?', [$t['author_id']]);
        $count = $this->db->fetchOne(
            'SELECT COUNT(*) FROM forum_replies WHERE topic_id=?' . ($a->role === 'admin' ? '' : ' AND hidden=0'),
            [$t['id']],
        );
        $out = [
            'id' => Codec::uuid($t['id']),
            'author_role' => $author,
            'is_owner' => $t['author_id'] === $this->id($a->id),
            'category' => $t['category'],
            'title' => $t['title'],
            'body' => $t['body'],
            'reply_count' => (int) $count,
            'created_at' => $this->dt($t['created_at']),
            'updated_at' => $this->dt($t['updated_at']),
            'hidden' => $a->role === 'admin' ? (bool) $t['hidden'] : false,
        ];
        if ($nested) {
            $rows = $this->db->fetchAllAssociative(
                'SELECT * FROM forum_replies WHERE topic_id=?' .
                    ($a->role === 'admin' ? '' : ' AND hidden=0') .
                    ' ORDER BY created_at,id',
                [$t['id']],
            );
            $out['replies'] = array_map(fn($r) => $this->replyOut($r, $a), $rows);
        }
        return $out;
    }
    private function replyOut(array $r, Actor $a): array
    {
        return [
            'id' => Codec::uuid($r['id']),
            'topic_id' => Codec::uuid($r['topic_id']),
            'author_role' => $this->db->fetchOne('SELECT role FROM users WHERE id=?', [$r['author_id']]),
            'is_owner' => $r['author_id'] === $this->id($a->id),
            'body' => $r['body'],
            'created_at' => $this->dt($r['created_at']),
            'updated_at' => $this->dt($r['updated_at']),
            'hidden' => $a->role === 'admin' ? (bool) $r['hidden'] : false,
        ];
    }
    private function fields(Request $r, array $allowed): array
    {
        $b = HttpInput::body($r);
        HttpInput::keys($b, $allowed);
        return $b;
    }
    private function str(array $b, string $key, int $max, bool $required = true): ?string
    {
        $v = $b[$key] ?? null;
        if ($v === null && !$required) {
            return null;
        }
        if (!is_string($v) || trim($v) === '' || mb_strlen(trim($v)) > $max) {
            HttpInput::invalid($key, 'string_too_long', "Must contain 1 to {$max} characters.");
        }
        return trim($v);
    }
    private function changed(string $table, string $id, array $values): void
    {
        $this->write->run(function () use ($table, $id, $values) {
            $this->db->update($table, $values, ['id' => $this->id($id)]);
        });
    }

    #[Route('/topics', methods: ['GET'])]
    public function topics(Request $r): JsonResponse
    {
        $a = $this->access->requireRole('patient', 'doctor', 'admin');
        $q = $r->query->get('q', '');
        $cat = $r->query->get('category');
        if (
            !is_string($q) ||
            mb_strlen($q) > 120 ||
            ($cat !== null && (!is_string($cat) || mb_strlen($cat) > 40))
        ) {
            HttpInput::invalid('q', 'string_too_long', 'Invalid search filter.');
        }
        $sql = 'SELECT * FROM forum_topics WHERE 1=1';
        $args = [];
        if ($a->role !== 'admin') {
            $sql .= ' AND hidden=0';
        }
        if ($cat) {
            $sql .= ' AND category=?';
            $args[] = $cat;
        }
        if (trim($q) !== '') {
            $sql .= ' AND (title LIKE ? OR body LIKE ?)';
            $args[] = '%' . trim($q) . '%';
            $args[] = '%' . trim($q) . '%';
        }
        $rows = $this->db->fetchAllAssociative($sql . ' ORDER BY created_at DESC,id DESC', $args);
        return new JsonResponse([
            'items' => array_map(fn($t) => $this->topicOut($t, $a, false), $rows),
            'posting_enabled' => $this->policyPosting(),
        ]);
    }
    private function policyPosting(): bool
    {
        return new \App\Shared\Settings($this->db)->postingEnabled();
    }
    #[Route('/topics/{topic_id}', methods: ['GET'])]
    public function getTopic(string $topic_id): JsonResponse
    {
        $a = $this->access->requireRole('patient', 'doctor', 'admin');
        return new JsonResponse(
            $this->topicOut($this->policy->topic($a, HttpInput::uuid($topic_id, 'topic_id')), $a),
        );
    }
    #[Route('/topics', methods: ['POST'])]
    public function createTopic(Request $r): JsonResponse
    {
        $a = $this->member();
        $this->policy->requirePosting($a);
        $b = $this->fields($r, ['category', 'title', 'body']);
        $cat = $b['category'] ?? null;
        if (!in_array($cat, ['Appointments', 'Evidence', 'Preventive care', 'Treatments'], true)) {
            HttpInput::invalid('category', 'literal_error', 'Invalid category.');
        }
        $title = $this->str($b, 'title', 100);
        $body = $this->str($b, 'body', 900);
        $id = Codec::newId();
        $now = Codec::dbTime($this->clock->now());
        $this->write->run(function () use ($a, $id, $cat, $title, $body, $now) {
            $this->db->insert('forum_topics', [
                'id' => $this->id($id),
                'author_id' => $this->id($a->id),
                'category' => $cat,
                'title' => $title,
                'body' => $body,
                'hidden' => 0,
                'hidden_by' => null,
                'hidden_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $this->audit->append($a, 'forum.topic.create', $id);
        });
        return new JsonResponse($this->topicOut($this->policy->topic($a, $id), $a), 201);
    }
    #[Route('/topics/{topic_id}', methods: ['PATCH'])]
    public function updateTopic(string $topic_id, Request $r): JsonResponse
    {
        $a = $this->member();
        $this->policy->requirePosting($a);
        $id = HttpInput::uuid($topic_id, 'topic_id');
        $t = $this->policy->topic($a, $id, true);
        $b = $this->fields($r, ['title', 'body']);
        if (!$b) {
            HttpInput::invalid('', 'missing', 'At least one field is required.');
        }
        $v = [];
        foreach (['title' => 100, 'body' => 900] as $k => $max) {
            if (array_key_exists($k, $b)) {
                $v[$k] = $this->str($b, $k, $max);
            }
        }
        $v['updated_at'] = Codec::dbTime($this->clock->now());
        $this->write->run(function () use ($a, $id, $v) {
            $this->db->update('forum_topics', $v, ['id' => $this->id($id)]);
            $this->audit->append($a, 'forum.topic.update', $id);
        });
        return new JsonResponse($this->topicOut($this->policy->topic($a, $id), $a));
    }
    #[Route('/topics/{topic_id}', methods: ['DELETE'])]
    public function deleteTopic(string $topic_id): JsonResponse
    {
        $a = $this->member();
        $this->policy->requirePosting($a);
        $id = HttpInput::uuid($topic_id, 'topic_id');
        $this->policy->topic($a, $id, true);
        $this->write->run(function () use ($a, $id) {
            $this->audit->append($a, 'forum.topic.delete', $id);
            $this->db->delete('forum_topics', ['id' => $this->id($id)]);
        });
        return new JsonResponse(null, 204);
    }
    #[Route('/topics/{topic_id}/replies', methods: ['POST'])]
    public function createReply(string $topic_id, Request $r): JsonResponse
    {
        $a = $this->member();
        $this->policy->requirePosting($a);
        $topic = HttpInput::uuid($topic_id, 'topic_id');
        $this->policy->topic($a, $topic);
        $body = $this->str($this->fields($r, ['body']), 'body', 600);
        $id = Codec::newId();
        $now = Codec::dbTime($this->clock->now());
        $this->write->run(function () use ($a, $topic, $id, $body, $now) {
            $this->db->insert('forum_replies', [
                'id' => $this->id($id),
                'topic_id' => $this->id($topic),
                'author_id' => $this->id($a->id),
                'body' => $body,
                'hidden' => 0,
                'hidden_by' => null,
                'hidden_at' => null,
                'created_at' => $now,
                'updated_at' => $now,
            ]);
            $this->audit->append($a, 'forum.reply.create', $id);
        });
        return new JsonResponse($this->replyOut($this->policy->reply($a, $id), $a), 201);
    }
    #[Route('/replies/{reply_id}', methods: ['PATCH'])]
    public function updateReply(string $reply_id, Request $r): JsonResponse
    {
        $a = $this->member();
        $this->policy->requirePosting($a);
        $id = HttpInput::uuid($reply_id, 'reply_id');
        $this->policy->reply($a, $id, true);
        $body = $this->str($this->fields($r, ['body']), 'body', 600);
        $this->write->run(function () use ($a, $id, $body) {
            $this->db->update(
                'forum_replies',
                ['body' => $body, 'updated_at' => Codec::dbTime($this->clock->now())],
                ['id' => $this->id($id)],
            );
            $this->audit->append($a, 'forum.reply.update', $id);
        });
        return new JsonResponse($this->replyOut($this->policy->reply($a, $id), $a));
    }
    #[Route('/replies/{reply_id}', methods: ['DELETE'])]
    public function deleteReply(string $reply_id): JsonResponse
    {
        $a = $this->member();
        $this->policy->requirePosting($a);
        $id = HttpInput::uuid($reply_id, 'reply_id');
        $this->policy->reply($a, $id, true);
        $this->write->run(function () use ($a, $id) {
            $this->audit->append($a, 'forum.reply.delete', $id);
            $this->db->delete('forum_replies', ['id' => $this->id($id)]);
        });
        return new JsonResponse(null, 204);
    }
    #[Route('/topics/{topic_id}/reports', methods: ['POST'])]
    public function report(string $topic_id, Request $r): JsonResponse
    {
        $a = $this->member();
        $this->policy->requirePosting($a);
        $topic = HttpInput::uuid($topic_id, 'topic_id');
        $t = $this->policy->topic($a, $topic);
        $b = $this->fields($r, ['reason', 'details']);
        $reason = $b['reason'] ?? null;
        if (!in_array($reason, ['Private information', 'Unsafe advice', 'Harassment', 'Other'], true)) {
            HttpInput::invalid('reason', 'literal_error', 'Invalid reason.');
        }
        $details = $this->str($b, 'details', 500, false);
        $id = Codec::newId();
        $now = Codec::dbTime($this->clock->now());
        $this->write->run(function () use ($a, $topic, $reason, $details, $id, $now) {
            $this->db->insert('forum_reports', [
                'id' => $this->id($id),
                'topic_id' => $this->id($topic),
                'reporter_id' => $this->id($a->id),
                'reason' => $reason,
                'details' => $details,
                'status' => 'open',
                'resolved_by' => null,
                'resolved_at' => null,
                'created_at' => $now,
            ]);
            $this->audit->append($a, 'forum.report.create', $id);
        });
        return new JsonResponse(
            $this->reportOut(
                $this->db->fetchAssociative('SELECT * FROM forum_reports WHERE id=?', [$this->id($id)]),
                $t['title'],
                $a->role,
            ),
            201,
        );
    }
    private function reportOut(array $r, string $title, ?string $role = null): array
    {
        return [
            'id' => Codec::uuid($r['id']),
            'topic_id' => Codec::uuid($r['topic_id']),
            'topic_title' => $title,
            'reporter_role' =>
                $role ?? $this->db->fetchOne('SELECT role FROM users WHERE id=?', [$r['reporter_id']]),
            'reason' => $r['reason'],
            'details' => $r['details'],
            'status' => $r['status'],
            'created_at' => $this->dt($r['created_at']),
            'resolved_at' => $r['resolved_at'] ? $this->dt($r['resolved_at']) : null,
        ];
    }
    #[Route('/reports', methods: ['GET'])]
    public function reports(Request $r): JsonResponse
    {
        $this->access->requireRole('admin');
        $s = $r->query->get('status');
        if ($s !== null && !in_array($s, ['open', 'resolved'], true)) {
            HttpInput::invalid('status', 'string_pattern_mismatch', 'Invalid status.');
        }
        $sql = 'SELECT f.*,t.title FROM forum_reports f JOIN forum_topics t ON t.id=f.topic_id';
        $args = [];
        if ($s) {
            $sql .= ' WHERE f.status=?';
            $args[] = $s;
        }
        $rows = $this->db->fetchAllAssociative($sql . ' ORDER BY f.created_at DESC,f.id DESC', $args);
        $a = array_map(fn($x) => $this->reportOut($x, $x['title']), $rows);
        return new JsonResponse(['items' => $a, 'total' => count($a)]);
    }
    #[Route('/reports/{report_id}', methods: ['PATCH'])]
    public function updateReport(string $report_id, Request $r): JsonResponse
    {
        $a = $this->access->requireRole('admin');
        $id = HttpInput::uuid($report_id, 'report_id');
        $rep = $this->db->fetchAssociative('SELECT * FROM forum_reports WHERE id=?', [$this->id($id)]);
        if (!$rep) {
            throw new ApiError(404, 'Report not found.');
        }
        $b = $this->fields($r, ['status']);
        $s = $b['status'] ?? null;
        if (!in_array($s, ['open', 'resolved'], true)) {
            HttpInput::invalid('status', 'literal_error', 'Invalid status.');
        }
        $time = $s === 'resolved' ? Codec::dbTime($this->clock->now()) : null;
        $this->write->run(function () use ($a, $id, $s, $time) {
            $this->db->update(
                'forum_reports',
                [
                    'status' => $s,
                    'resolved_by' => $s === 'resolved' ? $this->id($a->id) : null,
                    'resolved_at' => $time,
                ],
                ['id' => $this->id($id)],
            );
            $this->audit->append($a, 'forum.report.' . $s, $id);
        });
        return new JsonResponse(
            $this->reportOut(
                $this->db->fetchAssociative('SELECT * FROM forum_reports WHERE id=?', [$this->id($id)]),
                $this->db->fetchOne('SELECT title FROM forum_topics WHERE id=?', [$rep['topic_id']]),
            ),
        );
    }
    #[Route('/topics/{topic_id}/moderation', methods: ['PATCH'])]
    public function moderateTopic(string $topic_id, Request $r): JsonResponse
    {
        $a = $this->access->requireRole('admin');
        $id = HttpInput::uuid($topic_id, 'topic_id');
        $this->policy->topic($a, $id);
        $b = $this->fields($r, ['hidden']);
        if (!is_bool($b['hidden'] ?? null)) {
            HttpInput::invalid('hidden', 'bool_type', 'Input should be a valid boolean');
        }
        $hidden = $b['hidden'];
        $time = $hidden ? Codec::dbTime($this->clock->now()) : null;
        $this->write->run(function () use ($a, $id, $hidden, $time) {
            $this->db->update(
                'forum_topics',
                [
                    'hidden' => (int) $hidden,
                    'hidden_by' => $hidden ? $this->id($a->id) : null,
                    'hidden_at' => $time,
                ],
                ['id' => $this->id($id)],
            );
            $this->audit->append($a, $hidden ? 'forum.topic.hide' : 'forum.topic.restore', $id);
        });
        return new JsonResponse($this->topicOut($this->policy->topic($a, $id), $a));
    }
    #[Route('/replies/{reply_id}/moderation', methods: ['PATCH'])]
    public function moderateReply(string $reply_id, Request $r): JsonResponse
    {
        $a = $this->access->requireRole('admin');
        $id = HttpInput::uuid($reply_id, 'reply_id');
        $this->policy->reply($a, $id);
        $b = $this->fields($r, ['hidden']);
        if (!is_bool($b['hidden'] ?? null)) {
            HttpInput::invalid('hidden', 'bool_type', 'Input should be a valid boolean');
        }
        $hidden = $b['hidden'];
        $time = $hidden ? Codec::dbTime($this->clock->now()) : null;
        $this->write->run(function () use ($a, $id, $hidden, $time) {
            $this->db->update(
                'forum_replies',
                [
                    'hidden' => (int) $hidden,
                    'hidden_by' => $hidden ? $this->id($a->id) : null,
                    'hidden_at' => $time,
                ],
                ['id' => $this->id($id)],
            );
            $this->audit->append($a, $hidden ? 'forum.reply.hide' : 'forum.reply.restore', $id);
        });
        return new JsonResponse($this->replyOut($this->policy->reply($a, $id), $a));
    }
}

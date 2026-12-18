<?php

declare(strict_types=1);

namespace App\Clinical;

use App\Shared\ApiError;
use App\Shared\Codec;
use Doctrine\DBAL\Connection;

final readonly class Policy
{
    public const SHARED_CONVERSATION = "p.doctor_id = ? AND EXISTS (
        SELECT 1 FROM consent_settings c WHERE c.patient_id = p.id
        AND c.data_category = 'Conversation history' AND c.shared = 1)";

    public function visible(Connection $db, string $doctor, string $patient): void
    {
        $allowed = $db->fetchOne(
            'SELECT 1 FROM patients p WHERE p.id = ? AND '.self::SHARED_CONVERSATION,
            [Codec::dbId($patient), Codec::dbId($doctor)],
        );
        if ($allowed === false) {
            throw new ApiError(404, 'Patient thread not found');
        }
    }

    public function note(Connection $db, string $doctor, string $patient, string $note): array
    {
        $this->consultation($db, $doctor, $patient);
        $row = $db->fetchAssociative(
            'SELECT * FROM consultation_notes WHERE id=? AND patient_id=? AND author_id=?',
            [Codec::dbId($note), Codec::dbId($patient), Codec::dbId($doctor)],
        );
        if (!$row) {
            throw new ApiError(404, 'Note not found.');
        }
        return $row;
    }

    public function consultation(Connection $db, string $doctor, string $patient): void
    {
        $allowed = $db->fetchOne(
            "SELECT 1 FROM patients p WHERE p.id = ? AND ".self::SHARED_CONVERSATION."
             AND EXISTS (SELECT 1 FROM consent_settings c WHERE c.patient_id = p.id
             AND c.data_category = 'Consultation notes' AND c.shared = 1)",
            [Codec::dbId($patient), Codec::dbId($doctor)],
        );
        if ($allowed === false) {
            throw new ApiError(404, 'Consultation notes require current assignment and patient sharing.');
        }
    }

    public function answer(Connection $db, string $doctor, string $patient, ?string $answer): void
    {
        if ($answer === null) {
            return;
        }
        $ok = $db->fetchOne(
            "SELECT 1 FROM answers a JOIN questions q ON q.id=a.question_id WHERE a.id=? AND q.patient_id=? AND q.doctor_id=? AND EXISTS(SELECT 1 FROM consent_settings c WHERE c.patient_id=q.patient_id AND c.data_category='Conversation history' AND c.shared=1)",
            [Codec::dbId($answer), Codec::dbId($patient), Codec::dbId($doctor)],
        );
        if (!$ok) {
            throw new ApiError(404, 'Shared answer not found.');
        }
    }
}

<?php

declare(strict_types=1);

namespace App\Tests\Clinical;

use App\Tests\ApiCase;

final class ClinicalTest extends ApiCase
{
    public function testDoctorReadsScopedQueueThreadAndPrivateNotes(): void
    {
        $this->as('doctor');
        $queue=$this->requestJson('GET','/api/dashboard/queue');
        self::assertSame(200,$queue->getStatusCode());
        self::assertSame($this->fixtures['questionId'],$this->json($queue)[0]['id']);
        $patient=$this->fixtures['actors']['patient']['patientId'];
        $thread=$this->requestJson('GET','/api/patient-memory/'.$patient);
        self::assertSame(200,$thread->getStatusCode());
        self::assertSame('What is a polygon?',$this->json($thread)['messages'][0]['content']);
        $created=$this->requestJson('POST','/api/patient-memory/'.$patient.'/notes',['text'=>'Synthetic consultation note','answer_id'=>$this->fixtures['answerId']]);
        self::assertSame(201,$created->getStatusCode());
        $listed=$this->requestJson('GET','/api/patient-memory/'.$patient.'/notes');
        self::assertSame('Synthetic consultation note',$this->json($listed)['notes'][0]['text']);
        $other=$this->fixtures['actors']['otherPatient']['patientId'];
        self::assertSame(404,$this->requestJson('GET','/api/patient-memory/'.$other.'/notes')->getStatusCode());
    }

    public function testLinkedAnswerMustBelongToAuthorizedThread(): void
    {
        $this->as('doctor');
        $patient=$this->fixtures['actors']['patient']['patientId'];
        $otherAnswer='aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
        self::assertSame(404,$this->requestJson('POST','/api/patient-memory/'.$patient.'/notes',['text'=>'Synthetic note','answer_id'=>$otherAnswer])->getStatusCode());
    }
}

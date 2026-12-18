<?php

declare(strict_types=1);

namespace App\Tests\Feedback;

use App\Shared\Codec;
use App\Tests\ApiCase;

final class FeedbackTest extends ApiCase
{
    private function path():string{return '/api/rag/answers/'.$this->fixtures['answerId'].'/feedback';}

    public function testFeedbackLifecycleAndMaterialVersioning():void
    {
        $this->as('patient'); $path=$this->path();
        $created=$this->requestJson('POST',$path,['rating'=>'accuracy-concern']); self::assertSame(201,$created->getStatusCode());
        self::assertSame(['answer_id'=>$this->fixtures['answerId'],'rating'=>'accuracy-concern','accuracy_concern'=>true],$this->json($created));
        self::assertSame(409,$this->requestJson('POST',$path,['rating'=>'helpful'])->getStatusCode());
        self::assertSame($this->json($created),$this->json($this->requestJson('GET',$path)));
        $version=$this->db->fetchOne('SELECT version FROM answer_feedback WHERE answer_id=?',[Codec::dbId($this->fixtures['answerId'])]);
        $this->requestJson('PUT',$path,['rating'=>'accuracy-concern']);
        self::assertSame($version,$this->db->fetchOne('SELECT version FROM answer_feedback WHERE answer_id=?',[Codec::dbId($this->fixtures['answerId'])]));
        $updated=$this->requestJson('PUT',$path,['rating'=>'helpful','accuracy_concern'=>true]); self::assertSame(200,$updated->getStatusCode());
        self::assertSame(['answer_id'=>$this->fixtures['answerId'],'rating'=>'helpful','accuracy_concern'=>true],$this->json($updated));
        self::assertNotSame($version,$this->db->fetchOne('SELECT version FROM answer_feedback WHERE answer_id=?',[Codec::dbId($this->fixtures['answerId'])]));
        self::assertSame(204,$this->requestJson('DELETE',$path)->getStatusCode());
        self::assertSame(404, $this->requestJson('DELETE',$path)->getStatusCode());
    }

    public function testFeedbackRejectsForeignAnswerAndInvalidFlags():void
    {
        $this->as('otherPatient'); self::assertSame(404,$this->requestJson('POST',$this->path(),['rating'=>'helpful'])->getStatusCode());
        $this->as('patient');
        self::assertSame(422,$this->requestJson('POST',$this->path(),['rating'=>'helpful','accuracy_concern'=>'false'])->getStatusCode());
        self::assertSame(422,$this->requestJson('POST',$this->path(),['rating'=>'helpful','extra'=>true])->getStatusCode());
        self::assertSame(404,$this->requestJson('GET','/api/rag/answers/'.$this->fixtures['answerId'].'/feedback')->getStatusCode());
    }
}

<?php

declare(strict_types=1);

namespace App\Tests\Regression\Questions;

use App\Tests\ApiCase;

final class QuestionsRegressionTest extends ApiCase
{
    private $server;
    private string $statePath;
    private array $oldEnv=[];

    protected function setUp(): void
    {
        parent::setUp();
        foreach(['AI_BASE_URL','FAKE_AI_STATE','FAKE_AI_DB'] as $key){$this->oldEnv[$key]=getenv($key);putenv($key);}
        $this->statePath=$this->directory.'/worker.json';
        file_put_contents($this->statePath,json_encode(['calls'=>0,'payloads'=>[],'mode'=>'answered','evaluation'=>['run'=>null]]));
        $socket=stream_socket_server('tcp://127.0.0.1:0',$errno,$error);self::assertNotFalse($socket,$error);
        $address=stream_socket_get_name($socket,false);fclose($socket);$port=(int)substr(strrchr($address,':'),1);
        putenv('FAKE_AI_STATE='.$this->statePath);putenv('FAKE_AI_DB='.(new \App\Shared\Database())->path());
        putenv('AI_BASE_URL=http://127.0.0.1:'.$port);
        $this->server=proc_open([PHP_BINARY,'-S','127.0.0.1:'.$port,__DIR__.'/worker_router.php'],[0=>['file','/dev/null','r'],1=>['file','/dev/null','a'],2=>['file','/dev/null','a']],$pipes,__DIR__);
        self::assertIsResource($this->server);
        $deadline=microtime(true)+3;do{$response=@file_get_contents('http://127.0.0.1:'.$port.'/internal/v1/evaluation');if($response!==false)break;usleep(20000);}while(microtime(true)<$deadline);
        self::assertNotFalse($response,'Fake worker did not start.');
    }

    private function state(): array { return json_decode((string)file_get_contents($this->statePath),true,flags:JSON_THROW_ON_ERROR); }
    private function setState(string $key,mixed $value): void {$state=$this->state();$state[$key]=$value;file_put_contents($this->statePath,json_encode($state),LOCK_EX);}
    private function requestId(int $n=1): string {return sprintf('90000000-0000-4000-8000-%012d',$n);}
    private function submit(string $text='What is a polygon?',int $id=1,?object $map=null) { $this->as('patient');$body=['request_id'=>$this->requestId($id),'text'=>$text,'category'=>'Symptoms','external_ok'=>true];if($map!==null)$body['body_map']=$map;return $this->requestJson('POST','/api/rag/questions',$body); }
    private function history(string $actor='patient'): array {$this->as($actor);return $this->json($this->requestJson('GET','/api/rag/questions'));}
    private function map(int $count): object { $areas=[];for($i=1;$i<=$count;$i++)$areas[]=(object)['id'=>'area-'.$i,'region'=>'Synthetic region '.$i,'pain_type'=>'Aching','severity'=>2,'duration'=>'one day'];return (object)['created_at'=>'2026-12-18T12:00:00Z','areas'=>$areas]; }

    public function testSuccessfulRequestDuplicateIdAndAuthorIsolation(): void
    {
        $first=$this->submit();self::assertSame(201,$first->getStatusCode());self::assertSame('answered',$this->json($first)['question']['status']);
        $calls=$this->state()['calls'];self::assertSame(1,$calls);
        self::assertSame(409,$this->submit('What is a polygon?',1)->getStatusCode());self::assertSame($calls,$this->state()['calls']);
        self::assertSame('A polygon is a closed shape. [1]',$this->history('patient')[0]['answer']['text']);
        $this->as('doctor');$doctor=$this->requestJson('POST','/api/rag/questions',['request_id'=>$this->requestId(2),'text'=>'What is a polygon? clinician-only','category'=>'Symptoms','external_ok'=>true]);
        self::assertSame(201,$doctor->getStatusCode());self::assertCount(1,$this->history('doctor'));self::assertCount(2,$this->history('patient'));
        self::assertNotSame('What is a polygon? clinician-only',$this->history('patient')[0]['question']['text']);
    }

    public function testBodyMapBoundary24Accepted25RejectedWithoutExtraWorkerCall(): void
    {
        $accepted=$this->submit('What is a polygon?',3,$this->map(24));self::assertSame(201,$accepted->getStatusCode());
        self::assertCount(24,$this->state()['payloads'][0]['region_labels']);
        $calls=$this->state()['calls'];$rejected=$this->submit('What is a polygon?',4,$this->map(25));
        self::assertSame(422,$rejected->getStatusCode());self::assertSame($calls,$this->state()['calls']);
    }

    public function testRefusalAndMissingPermissionMakeNoWorkerCallOrRecord(): void
    {
        $before=$this->state()['calls'];$refused=$this->submit('I cannot breathe now',30);
        self::assertSame(422,$refused->getStatusCode());self::assertSame($before,$this->state()['calls']);
        $body=['request_id'=>$this->requestId(31),'text'=>'What is a polygon?','category'=>'Symptoms','external_ok'=>false];
        $this->as('patient');self::assertSame(422,$this->requestJson('POST','/api/rag/questions',$body)->getStatusCode());
        self::assertSame($before,$this->state()['calls']);
        self::assertCount(1,$this->history('patient'));
    }

    public function testLegacyCitationFieldsStayNullableInHistoryProjection(): void
    {
        $this->db->executeStatement('UPDATE answers SET sources=? WHERE id=?',[
            '[{"title":"Legacy source","url":"https://example.com/legacy"}]',
            str_replace('-','',$this->fixtures['answerId']),
        ]);
        $answer=$this->history('patient')[0]['answer'];
        self::assertNull($answer['sources'][0]['chunk_id']);self::assertNull($answer['sources'][0]['snippet']);
        self::assertSame('Legacy source',$answer['sources'][0]['title']);
    }

    public function testWorkerBusyRagErrorAndBadUnionPersistFailureInHistory(): void
    {
        foreach([['busy',503],['index_unavailable',503],['bad_union',502],['invalid_json',502]] as $i=>[$mode,$status]){
            $text='What is a polygon? mode '.$mode;$this->setState('mode',$mode);$response=$this->submit($text,10+$i);
            self::assertSame($status,$response->getStatusCode(),$mode);
            $saved=array_values(array_filter($this->history('patient'),static fn($item)=>$item['question']['text']===$text));
            self::assertCount(1,$saved,$mode);self::assertSame('failed',$saved[0]['question']['status'],$mode);
            self::assertNull($saved[0]['answer'],$mode);
        }
    }

    public function testTransportFailureIsSavedAndReloadable(): void
    {
        putenv('AI_BASE_URL=http://127.0.0.1:1');$response=$this->submit('What is a polygon? transport',20);
        self::assertSame(503,$response->getStatusCode());
        $saved=array_values(array_filter($this->history('patient'),static fn($item)=>$item['question']['text']==='What is a polygon? transport'));
        self::assertCount(1,$saved);self::assertSame('failed',$saved[0]['question']['status']);self::assertNull($saved[0]['answer']);
    }

    public function testExpiredWorkerResultIsNotPersistedAsAnswered(): void
    {
        $this->setState('expire_next',true);$response=$this->submit('What is a polygon? expired',21);
        self::assertSame(504,$response->getStatusCode());
        $saved=array_values(array_filter($this->history('patient'),static fn($item)=>$item['question']['text']==='What is a polygon? expired'));
        self::assertCount(1,$saved);self::assertSame('failed',$saved[0]['question']['status']);self::assertNull($saved[0]['answer']);
        self::assertSame(1,$this->state()['calls']);
    }

    public function testEvaluationAbsentAndInvalidSummaryRemainDistinct(): void
    {
        $this->as('admin');$absent=$this->requestJson('GET','/api/eval/status');self::assertSame(200,$absent->getStatusCode());self::assertSame(['run'=>null],$this->json($absent));
        $this->setState('evaluation',['run'=>'invalid']);$invalid=$this->requestJson('GET','/api/eval/status');self::assertSame(503,$invalid->getStatusCode());
    }

    public function testMaterialFeedbackChangeMakesReviewStaleThenAdminRotationWins(): void
    {
        $answer=$this->fixtures['answerId'];$this->as('patient');
        self::assertSame(201,$this->requestJson('POST','/api/rag/answers/'.$answer.'/feedback',['rating'=>'helpful','accuracy_concern'=>false])->getStatusCode());
        $old=$this->db->fetchOne('SELECT version FROM answer_feedback WHERE answer_id=?',[str_replace('-','',$answer)]);
        $this->as('admin');
        self::assertSame(204,$this->requestJson('PUT','/api/admin/reviews/'.$answer,['status'=>'referred','version'=>\App\Shared\Codec::uuid($old)])->getStatusCode());
        $rotated=$this->db->fetchOne('SELECT version FROM answer_feedback WHERE answer_id=?',[str_replace('-','',$answer)]);
        self::assertNotSame($old,$rotated);
        $this->as('patient');
        self::assertSame(200,$this->requestJson('PUT','/api/rag/answers/'.$answer.'/feedback',['rating'=>'not-helpful','accuracy_concern'=>true])->getStatusCode());
        $stale=$this->db->fetchOne('SELECT version FROM answer_feedback WHERE answer_id=?',[str_replace('-','',$answer)]);
        self::assertNotSame($rotated,$stale);
        $this->as('admin');
        self::assertSame(409,$this->requestJson('PUT','/api/admin/reviews/'.$answer,['status'=>'resolved','version'=>\App\Shared\Codec::uuid($rotated)])->getStatusCode());
        $list=$this->json($this->requestJson('GET','/api/admin/reviews'));
        $item=array_values(array_filter($list['items'],static fn($row)=>$row['answer_id']===$answer))[0];
        self::assertNull($item['status']);
        self::assertSame(204,$this->requestJson('PUT','/api/admin/reviews/'.$answer,['status'=>'resolved','version'=>\App\Shared\Codec::uuid($stale)])->getStatusCode());
        $list=$this->json($this->requestJson('GET','/api/admin/reviews'));
        $item=array_values(array_filter($list['items'],static fn($row)=>$row['answer_id']===$answer))[0];
        self::assertSame('resolved',$item['status']);
    }

    protected function tearDown(): void
    {
        if(is_resource($this->server)){proc_terminate($this->server);proc_close($this->server);}
        foreach($this->oldEnv as $key=>$value)putenv($value===false?$key:$key.'='.$value);
        parent::tearDown();
    }
}

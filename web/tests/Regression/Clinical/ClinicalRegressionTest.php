<?php

declare(strict_types=1);

namespace App\Tests\Regression\Clinical;

use App\Tests\ApiCase;

final class ClinicalRegressionTest extends ApiCase
{
    private $server;
    private string $statePath;
    private array $oldEnv=[];

    protected function setUp(): void
    {
        parent::setUp();
        foreach(['FHIR_BASE_URL','FHIR_PATIENT_MAP','FHIR_BEARER_TOKEN','FAKE_FHIR_STATE','FAKE_FHIR_WRONG_PATIENT','FAKE_FHIR_CORRUPT_READBACK'] as $key){$this->oldEnv[$key]=getenv($key);putenv($key);}
        $this->statePath=$this->directory.'/fhir.json';
        file_put_contents($this->statePath,json_encode(['documents'=>[],'creates'=>0,'reads'=>0]));
        $socket=stream_socket_server('tcp://127.0.0.1:0',$errno,$error);
        self::assertNotFalse($socket,$error);
        $address=stream_socket_get_name($socket,false);
        fclose($socket);
        $port=(int)substr(strrchr($address,':'),1);
        putenv('FAKE_FHIR_STATE='.$this->statePath);
        putenv('FHIR_BASE_URL=http://127.0.0.1:'.$port);
        putenv('FHIR_BEARER_TOKEN=');
        $router=__DIR__.'/fhir_router.php';
        $this->server=proc_open([PHP_BINARY,'-S','127.0.0.1:'.$port,$router],[0=>['file','/dev/null','r'],1=>['file','/dev/null','a'],2=>['file','/dev/null','a']],$pipes,__DIR__);
        self::assertIsResource($this->server);
        putenv('FHIR_PATIENT_MAP='.json_encode([
            $this->fixtures['actors']['patient']['patientId']=>'chart-A',
            $this->fixtures['actors']['otherPatient']['patientId']=>'chart-B',
        ]));
        $deadline=microtime(true)+3;
        do{$response=@file_get_contents('http://127.0.0.1:'.$port.'/Patient/chart-A');if($response!==false)break;usleep(20000);}while(microtime(true)<$deadline);
        self::assertNotFalse($response,'Fake FHIR listener did not start.');
    }

    private function note(): array
    {
        $this->as('doctor');
        $patient=$this->fixtures['actors']['patient']['patientId'];
        $response=$this->requestJson('POST','/api/patient-memory/'.$patient.'/notes',['text'=>'Synthetic note text']);
        self::assertSame(201,$response->getStatusCode());
        return [$patient,$this->json($response)['id']];
    }

    private function export(string $patient,string $note,?string $chart=null)
    {
        $body=['confirm'=>true];if($chart!==null)$body['chart_id']=$chart;
        return $this->requestJson('POST','/api/patient-memory/'.$patient.'/notes/'.$note.'/export',$body);
    }

    private function state(): array { return json_decode((string)file_get_contents($this->statePath),true,flags:JSON_THROW_ON_ERROR); }
    private function setState(string $key,bool $value): void { $state=$this->state();$state[$key]=$value;file_put_contents($this->statePath,json_encode($state),LOCK_EX); }

    public function testConditionalExportReplayAndConfirmedChartBinding(): void
    {
        [$patient,$note]=$this->note();
        $this->as('doctor');
        $missing=$this->requestJson('POST','/api/patient-memory/'.$patient.'/notes/'.$note.'/export',[]);
        self::assertSame(422,$missing->getStatusCode());
        self::assertSame(200,$this->export($patient,$note)->getStatusCode());
        $again=$this->export($patient,$note,'chart-A');
        self::assertSame(200,$again->getStatusCode());
        self::assertSame($this->json($this->requestJson('GET','/api/patient-memory/'.$patient.'/notes'))['notes'][0]['ehr_document_id'],$this->json($again)['ehr_document_id']);
        self::assertSame(1,$this->state()['creates']);
        $remote=array_values($this->state()['documents'])[0];
        self::assertSame('Patient/chart-A',$remote['subject']['reference']);
        self::assertSame(base64_encode('Synthetic note text'),$remote['content'][0]['attachment']['data']);
        self::assertSame('urn:medassist:consultation-note',$remote['identifier'][0]['system']);
        self::assertSame('identifier=urn%3Amedassist%3Aconsultation-note%7C'.$note,$this->state()['if_none_exist'][0]);

        putenv('FHIR_PATIENT_MAP='.json_encode([$patient=>'chart-B']));
        self::assertSame(409,$this->export($patient,$note,'chart-B')->getStatusCode());
        self::assertSame(1,$this->state()['creates']);
    }

    public function testWrongPatientReadbackFailsAndLeavesNoteLocked(): void
    {
        [$patient,$note]=$this->note();
        $this->setState('wrong_patient',true);
        $response=$this->export($patient,$note);
        self::assertSame(502,$response->getStatusCode());
        self::assertArrayNotHasKey('patient', $this->json($response));
        $this->as('doctor');
        $saved=$this->json($this->requestJson('GET','/api/patient-memory/'.$patient.'/notes'))['notes'][0];
        self::assertTrue($saved['export_started']);
        self::assertNull($saved['ehr_document_id']);
        self::assertSame(1,$this->state()['creates']);
    }

    public function testUncertainReadbackCanRetrySameConditionalIdentifierOnce(): void
    {
        [$patient,$note]=$this->note();
        $this->setState('corrupt_first_readback',true);
        self::assertSame(502,$this->export($patient,$note)->getStatusCode());
        $this->setState('corrupt_first_readback',false);
        $retry=$this->export($patient,$note);
        self::assertSame(200,$retry->getStatusCode());
        self::assertNotNull($this->json($retry)['ehr_document_id']);
        self::assertSame(1,$this->state()['creates']);
        self::assertCount(2,$this->state()['if_none_exist']);
        self::assertSame($this->state()['if_none_exist'][0],$this->state()['if_none_exist'][1]);
    }

    public function testProfileAndConsultationConsentsAreIndependentAndAnswerIsScoped(): void
    {
        $this->as('doctor');$patient=$this->fixtures['actors']['patient']['patientId'];
        $this->db->executeStatement("UPDATE consent_settings SET shared=0 WHERE patient_id=? AND data_category='Profile information'",[str_replace('-','',$patient)]);
        $list=$this->requestJson('GET','/api/patient-memory/patients');self::assertNull($this->json($list)[0]['patient_name']);
        $queue=$this->requestJson('GET','/api/dashboard/queue');self::assertNull($this->json($queue)[0]['patient_name']);
        $thread=$this->json($this->requestJson('GET','/api/patient-memory/'.$patient));
        $threadKeys=array_keys($thread);sort($threadKeys);self::assertSame(['doctor_id','messages','patient_id','updated_at'],$threadKeys);
        $messageKeys=array_keys($thread['messages'][1]);sort($messageKeys);self::assertSame(['answer_id','content','has_reference','question_id','reason','role','sources','status','timestamp'],$messageKeys);
        $sourceKeys=array_keys($thread['messages'][1]['sources'][0]);sort($sourceKeys);self::assertSame(['chunk_id','snippet','title','url'],$sourceKeys);
        self::assertNull($thread['messages'][0]['answer_id']);self::assertFalse($thread['messages'][0]['has_reference']);
        $this->db->executeStatement("UPDATE consent_settings SET shared=0 WHERE patient_id=? AND data_category='Consultation notes'",[str_replace('-','',$patient)]);
        self::assertSame(404,$this->requestJson('GET','/api/patient-memory/'.$patient.'/notes')->getStatusCode());
        self::assertSame(404,$this->requestJson('POST','/api/patient-memory/'.$patient.'/notes',['text'=>'synthetic'])->getStatusCode());
        $otherPatient=str_replace('-','',$this->fixtures['actors']['otherPatient']['patientId']);
        $otherDoctor=str_replace('-','',$this->fixtures['actors']['otherDoctor']['id']);
        $q='bbbbbbbbbbbb4bbb8bbbbbbbbbbbbbbb';$ans='cccccccccccc4ccc8ccccccccccccccc';
        $this->db->insert('questions',['id'=>$q,'author_id'=>str_replace('-','',$this->fixtures['actors']['otherPatient']['id']),'patient_id'=>$otherPatient,'doctor_id'=>$otherDoctor,'request_id'=>bin2hex(random_bytes(16)),'text'=>'Synthetic other patient question','status'=>'answered','created_at'=>'2026-12-18 12:00:00.000000']);
        $this->db->insert('answers',['id'=>$ans,'question_id'=>$q,'text'=>'Synthetic unrelated answer','sources'=>'[]','created_at'=>'2026-12-18 12:00:00.000000']);
        $this->db->executeStatement("UPDATE consent_settings SET shared=1 WHERE patient_id=? AND data_category='Consultation notes'",[str_replace('-','',$patient)]);
        self::assertSame(404,$this->requestJson('POST','/api/patient-memory/'.$patient.'/notes',['text'=>'synthetic','answer_id'=>\App\Shared\Codec::uuid($ans)])->getStatusCode());
        $this->db->executeStatement("UPDATE consent_settings SET shared=0 WHERE patient_id=? AND data_category='Conversation history'",[str_replace('-','',$patient)]);
        self::assertSame(404,$this->requestJson('GET','/api/patient-memory/'.$patient)->getStatusCode());
        self::assertSame(404,$this->requestJson('POST','/api/patient-memory/'.$patient.'/notes',['text'=>'synthetic','answer_id'=>$this->fixtures['answerId']])->getStatusCode());
    }

    protected function tearDown(): void
    {
        if(is_resource($this->server)){proc_terminate($this->server);proc_close($this->server);}
        foreach($this->oldEnv as $key=>$value)putenv($value===false?$key:$key.'='.$value);
        parent::tearDown();
    }
}

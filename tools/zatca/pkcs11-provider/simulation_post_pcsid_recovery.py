"""Distinct post-PCSID backup proof before any future clearance review."""
import contextlib,sqlite3
from pathlib import Path
from simulation_operator_cli import require,_read_private,_luks2
from simulation_operator_recovery import verify_recovery_image,_digest,SHA
from simulation_post_compliance_recovery import verify_post_compliance_recovery
from simulation_host_preflight import read_configuration,private_path,within,unique_object
from simulation_compliance_probe import LIMIT
from simulation_pcsid_journal import MATCH
import json
def _rows(path,request):
    path=private_path(str(path))
    require(not any(Path(str(path)+suffix).exists() for suffix in ('-wal','-journal','-shm')),'POST_PCSID_DB_NOT_CLEAN')
    with contextlib.closing(sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1',uri=True)) as db:
        require(db.execute('PRAGMA integrity_check').fetchall()==[('ok',)],'POST_PCSID_DB_INTEGRITY_FAILED')
        rows={}
        for table in ('pcsid_intent','pcsid_dispatch','pcsid_observation'):
            row=db.execute(f'SELECT * FROM {table} WHERE request_id=?',(request,)).fetchall()
            require(len(row)==1,'POST_PCSID_REQUIRED_ROWS_MISSING');rows[table]=row[0]
        return rows
def verify_post_pcsid_recovery(host_file,operator_file,recovery_root,scope,request,binding,
                               expected_post_csid_backup_sha,expected_post_compliance_backup_sha,expected_post_pcsid_backup_sha):
    require(len({expected_post_csid_backup_sha,expected_post_compliance_backup_sha,expected_post_pcsid_backup_sha})==3,'DISTINCT_POST_PCSID_BACKUP_REQUIRED')
    proof=binding['standardProof']
    prior=verify_post_compliance_recovery(host_file,operator_file,recovery_root,scope,request,proof,
        expected_post_csid_backup_sha,expected_post_pcsid_backup_sha)
    require(prior['status']=='LOCAL_POST_COMPLIANCE_ENCRYPTED_COPY_VERIFIED' and prior['encryptedImageSha256']==expected_post_pcsid_backup_sha,'EXACT_POST_PCSID_BACKUP_REQUIRED')
    h=read_configuration(host_file);root,backup,image,receipt=verify_recovery_image(host_file,recovery_root)
    require(receipt['encryptedImageSha256']==expected_post_pcsid_backup_sha,'EXACT_POST_PCSID_BACKUP_REQUIRED')
    state=private_path(h['stateDirectory'],directory=True);within(state,root)
    saved=backup/state.relative_to(root);_luks2([root,state]);_luks2([backup,saved])
    dbname='operator-preparation.sqlite';rows=_rows(state/dbname,request)
    require(rows==_rows(saved/dbname,request),'POST_PCSID_JOURNAL_MISMATCH')
    intent=rows['pcsid_intent'];dispatch=rows['pcsid_dispatch'];obs=rows['pcsid_observation']
    expected=binding['pcsidReceipt']
    require(intent[2:]==(binding['completionSha256'],proof['requestBodySha256'],expected_post_compliance_backup_sha) and
            dispatch==(request,intent[1],binding['pcsidCommitmentSha256']),'POST_PCSID_COMMITMENT_MISMATCH')
    require(obs[:4]==(request,200,expected['responseSha256'],1) and SHA(obs[4].encode('ascii'))==obs[5],'POST_PCSID_OBSERVATION_MISMATCH')
    result=json.loads(obs[4],object_pairs_hook=unique_object)
    require(result['classification']==MATCH and all(result.get(k)==v for k,v in expected.items()),'POST_PCSID_CERTIFICATE_MISMATCH')
    name=request+'.pcsid.response.quarantine';raw=_read_private(state/name,LIMIT)
    require(raw==_read_private(saved/name,LIMIT) and SHA(raw)==expected['responseSha256'],'POST_PCSID_RESPONSE_BYTES_MISMATCH')
    require(_digest(image)==expected_post_pcsid_backup_sha,'POST_PCSID_BACKUP_CHANGED')
    return {'status':'LOCAL_POST_PCSID_ENCRYPTED_COPY_VERIFIED','encryptedImageSha256':expected_post_pcsid_backup_sha,
            'pcsidReceipt':expected,'completionSha256':binding['completionSha256'],'productionEnabled':False}

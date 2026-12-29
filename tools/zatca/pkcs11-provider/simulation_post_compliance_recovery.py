"""Verify distinct post-compliance closed encrypted copy prior to PCSID."""
import contextlib,sqlite3
from simulation_operator_cli import require,_read_private,_luks2
from simulation_operator_recovery import verify_recovery_image,_digest,SHA
from simulation_post_csid_recovery import verify_post_csid_recovery
from simulation_host_preflight import read_configuration,private_path,within
from simulation_pcsid_journal import _check_map
from simulation_standard_journal import TYPES,_verify_observed
from simulation_compliance_probe import LIMIT
from pathlib import Path
def _rows(path,request):
    path=private_path(str(path))
    require(not any(Path(str(path)+suffix).exists() for suffix in ('-wal','-journal','-shm')),'POST_COMPLIANCE_DB_NOT_CLEAN')
    with contextlib.closing(sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1',uri=True)) as db:
        require(db.execute('PRAGMA integrity_check').fetchall()==[('ok',)],'POST_COMPLIANCE_DB_INTEGRITY_FAILED')
        rows={}
        for table,n in (('initial_csid_evidence',1),('std_suite',1),('std_dispatch',3),('std_observation',3)):
            result=db.execute(f'SELECT * FROM {table} WHERE request_id=? ORDER BY rowid',(request,)).fetchall()
            require(len(result)==n,'POST_COMPLIANCE_REQUIRED_ROWS_MISSING');rows[table]=result
        return rows
def verify_post_compliance_recovery(host_file,operator_file,recovery_root,scope,request,proof,expected_previous_backup_sha,expected_new_backup_sha):
    _check_map(proof['checks'])
    require(expected_previous_backup_sha!=expected_new_backup_sha,'DISTINCT_POST_COMPLIANCE_BACKUP_REQUIRED')
    initial=verify_post_csid_recovery(host_file,operator_file,recovery_root,scope,request,proof['spkiSha256'],proof['initialResponseSha256'],proof['certificateSha256'],proof['requestIdSha256'])
    require(initial['status']=='LOCAL_POST_CSID_ENCRYPTED_COPY_VERIFIED' and initial['encryptedImageSha256']==expected_new_backup_sha,'EXACT_POST_COMPLIANCE_BACKUP_DIGEST_REQUIRED')
    h=read_configuration(host_file);root,backup,image,receipt=verify_recovery_image(host_file,recovery_root)
    require(receipt['encryptedImageSha256']==expected_new_backup_sha,'EXACT_POST_COMPLIANCE_BACKUP_DIGEST_REQUIRED')
    state=private_path(h['stateDirectory'],directory=True);within(state,root)
    saved=backup/state.relative_to(root);_luks2([root,state]);_luks2([backup,saved])
    dbname='operator-preparation.sqlite';rows=_rows(state/dbname,request)
    require(rows==_rows(saved/dbname,request),'POST_COMPLIANCE_JOURNAL_MISMATCH')
    require(rows['std_suite']==[(request,proof['suiteSha256'],proof['ccsidEvidenceSha256'])],'POST_COMPLIANCE_SUITE_DIGEST_MISMATCH')
    require(rows['initial_csid_evidence'][0][0]==request and rows['initial_csid_evidence'][0][2]==proof['ccsidEvidenceSha256'],'POST_COMPLIANCE_CCSID_EVIDENCE_MISMATCH')
    suite_name=request+'.std-suite.quarantine';suite=_read_private(state/suite_name,1000000)
    require(suite==_read_private(saved/suite_name,1000000) and SHA(suite)==proof['suiteSha256'],'POST_COMPLIANCE_SUITE_BYTES_MISMATCH')
    dispatches={r[1]:r for r in rows['std_dispatch']};observations={r[1]:r for r in rows['std_observation']}
    require(set(dispatches)==set(observations)==set(TYPES),'POST_COMPLIANCE_REQUIRED_TYPES_MISSING')
    for typ in TYPES:
        require(dispatches[typ][4]==proof['dispatchCommitments'][typ],'POST_COMPLIANCE_DISPATCH_COMMITMENT_MISMATCH')
        row=observations[typ];require(row==(request,typ,200,'STANDARD_CHECK_CANDIDATE_PASSED',proof['checks'][typ],0,0),'POST_COMPLIANCE_RESULT_NOT_STRICT_PASS')
        name=request+'.std-'+typ+'.response.quarantine';_verify_observed(row[2:],state/name)
        raw=_read_private(state/name,LIMIT)
        require(raw==_read_private(saved/name,LIMIT) and SHA(raw)==proof['checks'][typ],'POST_COMPLIANCE_RESPONSE_BYTES_MISMATCH')
    require(_digest(image)==expected_new_backup_sha,'POST_COMPLIANCE_BACKUP_CHANGED')
    return {'status':'LOCAL_POST_COMPLIANCE_ENCRYPTED_COPY_VERIFIED','encryptedImageSha256':expected_new_backup_sha,'suiteSha256':proof['suiteSha256'],'checks':proof['checks'],'completionSha256':proof['completionSha256'],'productionEnabled':False}

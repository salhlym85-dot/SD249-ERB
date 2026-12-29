"""Verify the new post-response encrypted backup; no transport or secret output."""
import contextlib
import json
import os
import sqlite3
import subprocess
import sys
import tempfile
from pathlib import Path
from simulation_operator_cli import require,_luks2,_read_private
from simulation_operator_recovery import verify_recovery_image,_digest,_copy_tree,_exclusive_copy,SHA
from simulation_host_preflight import read_configuration,private_path,within
from simulation_compliance_probe import LIMIT

def _post_rows(path,request):
    path=private_path(str(path))
    require(not any(Path(str(path)+suffix).exists() for suffix in ('-wal','-journal','-shm')),'POST_CSID_RECOVERY_DB_NOT_CLEAN')
    with contextlib.closing(sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1',uri=True)) as db:
        require(db.execute('PRAGMA integrity_check').fetchall()==[('ok',)],'POST_CSID_RECOVERY_DB_INTEGRITY_FAILED')
        rows={}
        for table in ('prep_intent','prep_key','prep_csr','initial_dispatch','initial_observation','initial_recovery_proof'):
            result=db.execute(f'SELECT * FROM {table} WHERE request_id=?',(request,)).fetchall()
            require(len(result)==1,'POST_CSID_RECOVERY_REQUIRED_ROW_MISSING')
            rows[table]=result[0]
        binding=db.execute('SELECT anchor_sha FROM initial_anchor_binding WHERE binding_id=1').fetchone()
        require(binding is not None,'POST_CSID_RECOVERY_ANCHOR_BINDING_MISSING')
        rows['initial_anchor_binding']=binding
        return rows

def verify_post_csid_recovery(host_file,operator_file,recovery_root,scope,request_id,
                              expected_spki,expected_raw_sha,expected_certificate_sha,expected_request_id_sha):
    h=read_configuration(host_file);op=read_configuration(operator_file)
    root,backup,backup_img,receipt=verify_recovery_image(host_file,recovery_root)
    def mapped(path):
        p=Path(path);within(private_path(str(p),directory=p.is_dir()),root)
        return backup/p.relative_to(root)
    originals=[Path(x) for x in (host_file,operator_file,op['softhsmConfig'],h['pinFile'],h['stateDirectory'],h['tokenDirectory'],h['lockDirectory'])]
    _luks2([root,*originals]);_luks2([backup,*(mapped(p) for p in originals)])
    for original in originals[:4]:require(_read_private(mapped(original))==_read_private(original),'POST_CSID_RECOVERY_PRIVATE_INPUT_MISMATCH')
    state=Path(h['stateDirectory']);saved=mapped(state)
    dbname='operator-preparation.sqlite'
    rows=_post_rows(state/dbname,request_id)
    require(rows==_post_rows(saved/dbname,request_id),'POST_CSID_RECOVERY_JOURNAL_MISMATCH')
    # Observation order is pinned to the reviewed initial schema. Check
    # exact receipt binding; the caller separately rechecks the live anchor
    # and cryptographic certificate/CSR identity under the protected host.
    obs=rows['initial_observation']
    require(obs[:6]==(request_id,200,'LOCAL_CERTIFICATE_CANDIDATE_KEY_MATCHED_HOLD',expected_raw_sha,expected_certificate_sha,expected_request_id_sha),'POST_CSID_RECOVERY_OBSERVATION_MISMATCH')
    require(rows['prep_key']==(request_id,expected_spki) and rows['initial_dispatch'][:3]==(request_id,rows['prep_csr'][1],expected_spki),'POST_CSID_RECOVERY_PROTECTED_KEY_MISMATCH')
    require(rows['initial_recovery_proof'][3]!=receipt['encryptedImageSha256'],'DISTINCT_POST_CSID_BACKUP_REQUIRED')
    csrname=request_id+'.csr.der';rawname=request_id+'.response.quarantine'
    csr=_read_private(state/csrname,32768);raw=_read_private(state/rawname,LIMIT)
    require(csr==_read_private(saved/csrname,32768) and SHA(csr)==rows['prep_csr'][1],'POST_CSID_RECOVERY_CSR_MISMATCH')
    require(raw==_read_private(saved/rawname,LIMIT) and SHA(raw)==expected_raw_sha,'POST_CSID_RECOVERY_RESPONSE_MISMATCH')
    del raw,csr
    # Clone token only into live encrypted state and invoke existing locked
    # recovery subprocess. Do not expose secret or modify read-only copy.
    with tempfile.TemporaryDirectory(prefix='verify-post-csid-recovery-',dir=state) as temp:
        d=Path(temp);tokens=d/'tokens';locks=d/'locks';locks.mkdir(mode=0o700)
        _copy_tree(mapped(h['tokenDirectory']),tokens)
        pin=d/'pin';_exclusive_copy(mapped(h['pinFile']),pin)
        config=d/'softhsm.conf';config.write_text(f'directories.tokendir = {tokens}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n');config.chmod(0o600)
        check=d/'verify.json';check.write_text(json.dumps({'conf':str(config),'pin':str(pin),'locks':str(locks),'module':h['module'],'moduleSha256':h['moduleSha256'],'serial':h['tokenSerialHex'],'scope':scope.egs,'request':request_id,'expectedSpki':expected_spki}));check.chmod(0o600)
        script=Path(__file__).resolve().with_name('simulation_operator_recovery.py')
        result=subprocess.run([sys.executable,str(script),'verify-copy',str(check)],capture_output=True,timeout=30)
        require(result.returncode==0,'POST_CSID_INDEPENDENT_TOKEN_RECOVERY_FAILED')
    require(receipt['encryptedImageSha256']==_digest(backup_img),'POST_CSID_RECOVERY_IMAGE_CHANGED')
    return {'status':'LOCAL_POST_CSID_ENCRYPTED_COPY_VERIFIED','encryptedImageSha256':receipt['encryptedImageSha256'],
        'rawSha256':expected_raw_sha,'certificateSha256':expected_certificate_sha,'requestIdSha256':expected_request_id_sha,
        'spkiSha256':expected_spki,'productionEnabled':False}

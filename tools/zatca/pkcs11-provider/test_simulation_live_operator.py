"""Synthetic only: native live send is always replaced by fixture during test."""
import hashlib, json, os, pathlib, re, secrets, shutil, subprocess, sys, tempfile, uuid
from unittest.mock import patch
import pkcs11
from provider import ProtectedKeys, Scope
from simulation_compliance_probe import InitialProbe, Observation
from simulation_dispatch_anchor import DispatchAnchor
from simulation_operator_cli import OperatorError
from simulation_live_operator import _issue, _windows_security, PAGING_PATTERN, PS_CODE
from simulation_operator_recovery import backup_copy, verify_recovery, _image_identity, _resolve_cryptsetup
from test_provider import setup_token, MODULE

def refuse(fn):
    try:fn()
    except (OperatorError,OSError):return
    raise AssertionError('expected hold')

def main():
    for value in ('EncryptPagingFile = 1','EncryptPagingFile = 1  (Enabled)'):
        assert re.fullmatch(PAGING_PATTERN,value)
    for value in ('EncryptPagingFile = 0 (Disabled)','EncryptPagingFile = 1 (Disabled)','EncryptPagingFile = 10','EncryptPagingFile = 1 (Enabled) junk','encryptPagingFile = 1'):
        assert not re.fullmatch(PAGING_PATTERN,value)
    assert "-cnotmatch '"+PAGING_PATTERN+"'" in PS_CODE
    print('PASS exact observed Windows fsutil enabled/plain outputs, disabled and malformed rejected')
    with patch('simulation_live_operator.Path.read_text',return_value='5.15.0-microsoft-standard-WSL2'),patch('simulation_live_operator.subprocess.run',return_value=subprocess.CompletedProcess([],0,'SUMOU_WINDOWS_PAGING_ENCRYPTED_HIBERNATION_DISABLED\n','')):
        _windows_security()
    for output in ('','other','SUMOU_WINDOWS_PAGING_ENCRYPTED_HIBERNATION_DISABLED\nextra'):
        with patch('simulation_live_operator.Path.read_text',return_value='6.6.87.2-microsoft-standard-WSL2'),patch('simulation_live_operator.subprocess.run',return_value=subprocess.CompletedProcess([],0,output,'')):
            refuse(_windows_security)
    print('PASS Windows exact evidence gate fixture, ambiguous/missing evidence denied')
    with tempfile.TemporaryDirectory(prefix='sumou-live-gates-') as tmp:
        root=pathlib.Path(tmp);(root/'tokens').mkdir(mode=0o700);(root/'locks').mkdir(mode=0o700);(root/'state').mkdir(mode=0o700);(root/'anchor').mkdir(mode=0o700)
        image=root/'closed-luks-fixture';image.write_bytes(b'SYNTHETIC CIPHERTEXT FIXTURE');image.chmod(0o600)
        target=root/'copy-luks-fixture'
        binary=root/'cryptsetup';binary.write_bytes(b'\x7fELF synthetic binary fixture');binary.chmod(0o700)
        crypt_config=root/'cryptsetup.json'
        crypt_config.write_text(json.dumps({'cryptsetupPath':str(binary),'cryptsetupSha256':hashlib.sha256(binary.read_bytes()).hexdigest()}));crypt_config.chmod(0o600)
        assert _resolve_cryptsetup(crypt_config)==binary
        binary.write_bytes(b'\x7fELF changed')
        refuse(lambda:_resolve_cryptsetup(crypt_config))
        binary.write_bytes(b'\x7fELF synthetic binary fixture')
        binary.chmod(0o722)
        refuse(lambda:_resolve_cryptsetup(crypt_config))
        binary.chmod(0o700)
        print('PASS explicit independently hashed native executable reference, wrong hash and unsafe mode denied')
        with patch('simulation_operator_recovery.filesystem',return_value='ext4'),patch('simulation_operator_recovery._run',return_value=''):
            proof=backup_copy(image,target,cryptsetup_config=crypt_config);assert target.read_bytes()==image.read_bytes() and proof['encryptedImageSha256']==hashlib.sha256(image.read_bytes()).hexdigest()
            refuse(lambda:backup_copy(image,target,cryptsetup_config=crypt_config))
        with patch('simulation_operator_recovery.filesystem',return_value='ext4'),patch('simulation_operator_recovery._run',return_value='mapped'):
            refuse(lambda:backup_copy(image,root/'second',cryptsetup_config=crypt_config))
        print('PASS actual exclusive ciphertext fixture copy/hash, mounted and replacement denied; LUKS command mocked')
        cfg=root/'softhsm.conf';cfg.write_text(f'directories.tokendir = {root/"tokens"}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n')
        os.environ['SOFTHSM2_CONF']=str(cfg);pin=secrets.token_hex(12);setup_token('SYNTHETIC-LIVE-GATES',pin,secrets.token_hex(12))
        token=pkcs11.lib(str(MODULE)).get_token(token_label='SYNTHETIC-LIVE-GATES')
        provider=ProtectedKeys(MODULE,token.serial,'simulation',root/'locks',lambda:pin)
        scope=Scope('simulation','synthetic-live-gates');request=str(uuid.uuid4())
        profile={'commonName':scope.egs,'manufacturer':'Synthetic ERP','model':'Model','serial':'TEST','organizationIdentifier':'300000000000003','organizationalUnit':'Test branch','organizationName':'Synthetic Company','country':'SA','functionality':'1000','location':'Imaginary place','industry':'Test services'}
        anchor=DispatchAnchor.provision(root/'anchor',root/'state',isolated_test=True)
        probe=InitialProbe(root/'state',anchor=anchor);probe.prepare(provider,scope,request,profile)
        # Exercise exact recovery verifier with actual protected-token clone
        # in separate process. Only absent LUKS mount and process-memory
        # gate are stubbed; this is not company host evidence.
        host=root/'host.json';operator=root/'operator.json';pinfile=root/'pin'
        pinfile.write_text(pin);pinfile.chmod(0o600);cfg.chmod(0o600)
        host.write_text(json.dumps({'hostRoot':str(root),'stateDirectory':str(root/'state'),'tokenDirectory':str(root/'tokens'),'lockDirectory':str(root/'locks'),'pinFile':str(pinfile),'module':str(MODULE),'moduleSha256':hashlib.sha256(MODULE.read_bytes()).hexdigest(),'tokenSerialHex':token.serial.hex()}));host.chmod(0o600)
        operator.write_text(json.dumps({'softhsmConfig':str(cfg)}));operator.chmod(0o600)
        # Distinct logical path required: use sibling synthetic recovery root.
        with tempfile.TemporaryDirectory(prefix='sumou-recovery-fixture-') as restored_dir:
            restored=pathlib.Path(restored_dir)
            for f in (host,operator,pinfile,cfg):shutil.copy2(f,restored/f.name)
            shutil.copytree(root/'state',restored/'state');shutil.copytree(root/'tokens',restored/'tokens');(restored/'locks').mkdir(mode=0o700)
            # Some synthetic token files may default to broader modes in
            # fixture tool; production requires private owner-only files.
            for tree in (root/'tokens',restored/'tokens'):
                for f in tree.rglob('*'):f.chmod(0o700 if f.is_dir() else 0o600)
            copier=pathlib.Path(str(target)+'.copy-proof.json')
            assert json.loads(copier.read_text())['sourceImageIdentity']==_image_identity(image)
            real_run=subprocess.run
            def child(cmd,**kwargs):
                assert cmd[2]=='verify-copy'
                script="import sys; from unittest.mock import patch; from pathlib import Path; from simulation_operator_recovery import _verify_child; from contextlib import nullcontext; p=patch('simulation_operator_recovery._no_core_and_lock_memory'); p.start(); _verify_child(Path(sys.argv[1]))"
                return real_run([sys.executable,'-c',script,cmd[3]],cwd=pathlib.Path(__file__).resolve().parent,**kwargs)
            spki=provider.public(scope,'p11:'+provider._id(scope,request).hex())
            with patch('simulation_operator_recovery._luks2'),patch('simulation_operator_recovery._backing',side_effect=lambda p,readonly=False:('7:2',target) if readonly else ('7:1',image)),patch('simulation_operator_recovery.subprocess.run',side_effect=child):
                restored_proof=verify_recovery(host,operator,restored,scope,request,hashlib.sha256(spki).hexdigest())
                assert restored_proof['status']=='LOCAL_ENCRYPTED_COPY_RECOVERY_KEY_MATCHED'
                (restored/'state'/(request+'.csr.der')).write_bytes(b'wrong')
                refuse(lambda:verify_recovery(host,operator,restored,scope,request,hashlib.sha256(spki).hexdigest()))
            print('PASS actual token recovery clone/SPKI in independent process, changed archived CSR denied; LUKS mount/memory gates stubbed only for fixture')

        # Fixtures substitute host/Windows/recovery evidence only; no actual
        # live traffic. Actual protected token/CSR/DB/anchor/one-shot path.
        anchor.independent_filesystem=True;anchor.isolated_test=False
        reads=[];sends=[]
        def confirm():reads.append('confirm');return 'SIMULATION ONLY'
        def otp():reads.append('otp');return '012345'
        def send(der,code,factory):
            sends.append(1);assert code=='012345'
            assert der==(root/'state'/(request+'.csr.der')).read_bytes()
            return Observation(400,True,b'{"errors":[]}')
        with patch('simulation_live_operator.sys.stdin.isatty',return_value=True),patch('simulation_live_operator.sys.stderr.isatty',return_value=True),patch('simulation_live_operator._windows_security'),patch('simulation_live_operator._no_core_and_lock_memory'),patch('simulation_live_operator.verify_recovery_image',return_value=(None,None,None,{'encryptedImageSha256':'a'*64})),patch('simulation_live_operator._host',return_value=(provider,scope,request,profile,root/'state')),patch('simulation_live_operator.DispatchAnchor',return_value=anchor),patch('simulation_live_operator._operator_confirmation',side_effect=confirm),patch('simulation_live_operator._local_noecho_otp',side_effect=otp),patch('simulation_live_operator._exchange',side_effect=send):
            with patch('simulation_live_operator.verify_recovery',side_effect=OperatorError('unverified')):
                refuse(lambda:_issue(None,None,None,None))
            assert not reads and not sends
            with patch('simulation_live_operator.verify_recovery',return_value={'status':'LOCAL_ENCRYPTED_COPY_RECOVERY_KEY_MATCHED','encryptedImageSha256':'a'*64}):
                first=_issue(None,None,None,None)
            assert reads==['confirm','otp'] and sends==[1] and not first['usableCredential']
            with patch('simulation_live_operator.verify_recovery',side_effect=AssertionError('replay recovery')):
                assert _issue(None,None,None,None)==first
            assert reads==['confirm','otp'] and sends==[1]
        print('PASS actual protected archive/anchor/one-shot live operator wiring with explicitly substituted host/recovery/transport fixtures; no authority traffic')
if __name__=='__main__':main()

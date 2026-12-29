"""Local protected Simulation preparation only, never an authority live client.

No CLI argument, environment variable, or fixture can enable authority dispatch.
The future live step requires separately reviewed code and actual Simulation
contract/trust/recovery evidence. Only local public CSR archive preparation
may run on the independently verified encrypted operator vault.
"""
import argparse
import base64
import contextlib
import ctypes
import getpass
import hashlib
import json
import os
import re
import resource
import sqlite3
import ssl
import stat
import subprocess
import sys
import time
import warnings
from pathlib import Path
from asn1crypto import algos, csr, pem
from provider import ProtectedKeys, Scope, read_pin_fd
from simulation_csr_candidate import _business_profile, _info, _verify_local
from simulation_host_preflight import check, read_configuration, private_path, within, unique_object
from mtls_bridge import _owner_directory, _create_private_file, _private_file, _uuid
SHA=lambda b:hashlib.sha256(b).hexdigest()
class OperatorError(RuntimeError):pass
def require(ok,code):
    if not ok:raise OperatorError(code)

def _read_private(path,maxsize=16384):
    path=private_path(str(path))
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        st=os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_mode&0o077==0 and st.st_nlink==1 and st.st_size<=maxsize,'PRIVATE_FILE_REQUIRED')
        ret=os.read(fd,maxsize+1)
        require(len(ret)<=maxsize,'PRIVATE_FILE_TOO_LARGE')
        return ret
    finally:os.close(fd)

def _mount(path):
    result=subprocess.run(['/usr/bin/findmnt','-T',str(path),'-n','-o','MAJ:MIN,FSTYPE'],capture_output=True,text=True,check=True,timeout=5)
    parts=result.stdout.strip().split()
    require(len(parts)==2 and re.fullmatch(r'[0-9]+:[0-9]+',parts[0]) and parts[1] in {'ext4','xfs','btrfs'},'VAULT_MOUNT_UNVERIFIED')
    return tuple(parts)

def _luks2(path_list):
    mounts=[_mount(p) for p in path_list]
    require(len(set(mounts))==1,'VAULT_PATHS_NOT_ON_SAME_MOUNT')
    device=Path('/sys/dev/block')/mounts[0][0]/'dm'/'uuid'
    try:value=device.read_text().strip()
    except OSError:raise OperatorError('LUKS2_MAPPER_NOT_VERIFIED') from None
    require(re.fullmatch(r'CRYPT-LUKS2-[0-9a-fA-F]{32}-.+',value) is not None,'LUKS2_MAPPER_NOT_VERIFIED')

def _no_core_and_lock_memory():
    resource.setrlimit(resource.RLIMIT_CORE,(0,0))
    require(resource.getrlimit(resource.RLIMIT_CORE)==(0,0),'CORE_DUMP_LIMIT_UNVERIFIED')
    libc=ctypes.CDLL(None,use_errno=True)
    # Linux PR_SET_DUMPABLE=4 / PR_GET_DUMPABLE=3. A core limit alone
    # does not prevent ordinary same-user debugger access.
    require(libc.prctl(4,0,0,0,0)==0 and libc.prctl(3,0,0,0,0)==0,'PROCESS_DUMP_PROTECTION_FAILED')
    # Linux mlockall current+future; fail closed, no lax fallback.
    require(libc.mlockall(1|2)==0,'PROCESS_MEMORY_LOCK_FAILED')
    status=Path('/proc/self/status').read_text(encoding='ascii')
    locked=re.search(r'^VmLck:\s+(\d+) kB$',status,re.M)
    swapped=re.search(r'^VmSwap:\s+(\d+) kB$',status,re.M)
    require(locked and int(locked.group(1))>0 and swapped and int(swapped.group(1))==0,'PROCESS_MEMORY_LOCK_UNVERIFIED')

def _host(host_file,profile_file):
    check(host_file)
    h=read_configuration(host_file)
    root=private_path(h['hostRoot'],directory=True)
    ppath=private_path(str(profile_file));within(ppath,root)
    p=read_configuration(ppath)
    require(type(p) is dict and set(p)=={'environment','egsId','requestId','softhsmConfig','profile'} and p['environment']=='simulation','EXACT_SIMULATION_PROFILE_CONFIG_REQUIRED')
    scope=Scope(p['environment'],p['egsId']);_uuid(p['requestId']);profile=_business_profile(scope,p['profile'])
    config=private_path(p['softhsmConfig']);within(config,root)
    dirs=[Path(h[k]) for k in ('stateDirectory','lockDirectory','tokenDirectory')]
    require(all(not any(d==f or d in f.parents for d in dirs) for f in (ppath,config,Path(h['pinFile']))),'CONFIG_OR_PIN_IN_RUNTIME_DIRECTORY')
    require(len({ppath,config,Path(h['pinFile']),Path(host_file)})==4,'PRIVATE_INPUT_REUSE')
    # Exact minimal SoftHSM configuration; no alternative store or extra directives.
    actual=_read_private(config).decode('utf-8','strict').splitlines()
    expected={'directories.tokendir':h['tokenDirectory'],'objectstore.backend':'file','log.level':'ERROR','slots.removable':'false'}
    parsed={}
    for line in actual:
        if not line.strip() or line.strip().startswith('#'):continue
        k,sep,v=line.partition('=');k=k.strip();v=v.strip()
        require(sep and k not in parsed,'SOFTHSM_CONFIG_INVALID')
        parsed[k]=v
    require(parsed==expected,'SOFTHSM_CONFIG_MISMATCH')
    _luks2([root,*dirs,Path(h['pinFile']),Path(host_file),ppath,config])
    _no_core_and_lock_memory()
    os.environ['SOFTHSM2_CONF']=str(config)
    def pin():
        fd=os.open(h['pinFile'],os.O_RDONLY|os.O_NOFOLLOW)
        try:return read_pin_fd(fd)
        finally:os.close(fd)
    provider=ProtectedKeys(h['module'],bytes.fromhex(h['tokenSerialHex']),'simulation',h['lockDirectory'],pin)
    return provider,scope,p['requestId'],profile,Path(h['stateDirectory'])

class Preparation:
    """Private-vault archive with append-only intent/key/CSR proof; no OTP."""
    def __init__(self, directory):
        self.directory=_owner_directory(directory)
        self.path=self.directory/'operator-preparation.sqlite'
        _create_private_file(self.path)
        with self._db() as db:
            db.executescript("""
            CREATE TABLE IF NOT EXISTS prep_intent(request_id TEXT PRIMARY KEY,egs TEXT UNIQUE NOT NULL,profile_sha TEXT NOT NULL,token_sha TEXT NOT NULL,module_sha TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS prep_key(request_id TEXT PRIMARY KEY REFERENCES prep_intent(request_id),spki_sha TEXT NOT NULL);
            CREATE TABLE IF NOT EXISTS prep_csr(request_id TEXT PRIMARY KEY REFERENCES prep_key(request_id),csr_sha TEXT NOT NULL);
            """)
            for table in ('prep_intent','prep_key','prep_csr'):
                for op in ('UPDATE','DELETE'):
                    db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_{op} BEFORE {op} ON {table} BEGIN SELECT RAISE(ABORT,'immutable preparation'); END")
                duplicate=' OR egs=NEW.egs' if table=='prep_intent' else ''
                db.execute(f"CREATE TRIGGER IF NOT EXISTS {table}_replace BEFORE INSERT ON {table} WHEN EXISTS(SELECT 1 FROM {table} WHERE request_id=NEW.request_id{duplicate}) BEGIN SELECT RAISE(ABORT,'immutable preparation'); END")
    @contextlib.contextmanager
    def _db(self):
        _private_file(self.path)
        db=sqlite3.connect(self.path,timeout=5,isolation_level=None)
        try:
            db.execute('PRAGMA foreign_keys=ON');db.execute('PRAGMA synchronous=FULL')
            yield db
        finally:db.close()
    @contextlib.contextmanager
    def _tx(self):
        with self._db() as db:
            db.execute('BEGIN IMMEDIATE')
            try:yield db
            except BaseException:db.rollback();raise
            else:db.commit()
    def prepare(self,provider,scope,request_id,profile):
        p=_business_profile(scope,profile);_uuid(request_id)
        require(isinstance(provider,ProtectedKeys) and provider.environment=='simulation','PROTECTED_SIMULATION_PROVIDER_REQUIRED')
        profile_sha=SHA(json.dumps(p,sort_keys=True,ensure_ascii=False,separators=(',',':')).encode('utf-8'))
        with open(provider.module_path,'rb') as f:module_sha=hashlib.file_digest(f,'sha256').hexdigest()
        intent=(request_id,scope.egs,profile_sha,SHA(provider.token_serial),module_sha)
        handle='p11:'+provider._id(scope,request_id).hex()
        archive=self.directory/(request_id+'.csr.der')
        with self._tx() as db:
            old=db.execute('SELECT * FROM prep_intent WHERE request_id=? OR egs=?',(request_id,scope.egs)).fetchall()
            if old:require(old==[intent],'PREPARATION_INTENT_DIFFERS')
            else:db.execute('INSERT INTO prep_intent VALUES(?,?,?,?,?)',intent)
        with self._tx() as db:
            key=db.execute('SELECT spki_sha FROM prep_key WHERE request_id=?',(request_id,)).fetchone()
            if key is None:
                require(not archive.exists() and not archive.is_symlink(),'ARCHIVE_WITHOUT_KEY_PROOF')
                result=provider.generate(scope,request_id)
                require(result['handle']==handle,'KEY_HANDLE_MISMATCH')
                pub=provider.public(scope,handle);require(pub==result['spki'],'PUBLIC_KEY_MISMATCH')
                db.execute('INSERT INTO prep_key VALUES(?,?)',(request_id,SHA(pub)))
            else:
                pub=provider.public(scope,handle)
                require(SHA(pub)==key[0],'ARCHIVED_KEY_MISMATCH')
        with self._tx() as db:
            saved=db.execute('SELECT csr_sha FROM prep_csr WHERE request_id=?',(request_id,)).fetchone()
            if archive.exists() or archive.is_symlink():
                der=_read_private(archive,32768)
                proof=_verify_local(der,pub,p)
                if saved:require(saved[0]==proof['csrSha256'],'ARCHIVE_HASH_MISMATCH')
            else:
                require(saved is None,'ARCHIVED_CSR_MISSING_HOLD')
                info=_info(pub,p)
                signature=provider.sign_digest(scope,handle,hashlib.sha256(info.dump()).digest())
                der=csr.CertificationRequest({'certification_request_info':info,'signature_algorithm':algos.SignedDigestAlgorithm({'algorithm':'sha256_ecdsa'}),'signature':signature}).dump()
                proof=_verify_local(der,provider.public(scope,handle),p)
                fd=os.open(archive,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
                try:
                    with os.fdopen(fd,'wb',closefd=False) as f:f.write(der);f.flush();os.fsync(f.fileno())
                finally:os.close(fd)
                dirfd=os.open(self.directory,os.O_RDONLY|os.O_DIRECTORY)
                try:os.fsync(dirfd)
                finally:os.close(dirfd)
            if not saved:db.execute('INSERT INTO prep_csr VALUES(?,?)',(request_id,proof['csrSha256']))
            return {**proof,'status':'LOCAL_OPERATOR_CSR_ARCHIVED_HOLD','otpEntryReady':False,'officialProfileVerified':False,'transmissionEnabled':False,'productionEnabled':False}

def _local_noecho_otp():
    # Deliberately unreachable from the CLI until the live gate is reviewed.
    require(sys.stdin.isatty() and sys.stderr.isatty(),'INTERACTIVE_TTY_REQUIRED')
    with warnings.catch_warnings():
        warnings.simplefilter('error',getpass.GetPassWarning)
        value=getpass.getpass('Simulation OTP (local no-echo): ')
    require(re.fullmatch(r'[0-9]{6}',value) is not None,'OTP_FORMAT_INVALID')
    return value

def _bounded_post_candidate(der,otp,connection_fixture):
    """Exact fixed contract transport exercise, requires injected TEST connection.

    No default or live connection factory; the CLI has no route to this function.
    """
    require(callable(connection_fixture),'FIXTURE_CONNECTION_REQUIRED')
    require(type(otp) is str and re.fullmatch(r'[0-9]{6}',otp),'OTP_FORMAT_INVALID')
    require(isinstance(der,bytes) and 0<len(der)<=32768,'CSR_BYTES_INVALID')
    context=ssl.create_default_context();context.minimum_version=ssl.TLSVersion.TLSv1_2
    require(context.check_hostname and context.verify_mode==ssl.CERT_REQUIRED,'TLS_VERIFICATION_REQUIRED')
    connection=connection_fixture('gw-fatoora.zatca.gov.sa',443,timeout=10,context=context)
    payload=json.dumps({'csr':base64.b64encode(pem.armor('CERTIFICATE REQUEST',der)).decode('ascii')},separators=(',',':')).encode()
    deadline=time.monotonic()+20
    try:
        connection.request('POST','/e-invoicing/simulation/compliance',payload,{'Content-Type':'application/json','Accept':'application/json','Accept-Version':'V2','Accept-Language':'en','OTP':otp})
        response=connection.getresponse()
        if response.status not in (200,400) or not re.fullmatch(r'application/json(?:\s*;.*)?',response.getheader('Content-Type',''),re.I):return None,None
        chunks=[];total=0
        while True:
            remaining=deadline-time.monotonic()
            require(remaining>0,'RESPONSE_TIMEOUT')
            if connection.sock:connection.sock.settimeout(remaining)
            chunk=response.read(min(8192,262145-total))
            if not chunk:break
            chunks.append(chunk);total+=len(chunk);require(total<=262144,'RESPONSE_TOO_LARGE')
        return response.status,json.loads(b''.join(chunks).decode('utf-8','strict'),object_pairs_hook=unique_object)
    except Exception:return None,None
    finally:connection.close()

def main(argv=None):
    parser=argparse.ArgumentParser(description='Local protected Simulation CSR preparation; no authority dispatch')
    parser.add_argument('action',choices=['prepare','issue'])
    parser.add_argument('host_config',type=Path);parser.add_argument('operator_config',type=Path)
    a=parser.parse_args(argv)
    try:
        # Hard gate, not a runtime feature flag; no OTP or network reachable.
        if a.action=='issue':raise OperatorError('LIVE_SIMULATION_SCHEMA_TRUST_RECOVERY_REVIEW_REQUIRED')
        os.umask(0o077)
        provider,scope,request,profile,directory=_host(a.host_config,a.operator_config)
        print(json.dumps(Preparation(directory).prepare(provider,scope,request,profile),sort_keys=True))
        return 0
    except OperatorError as e:code=str(e)
    except Exception:code='LOCAL_OPERATOR_PREPARATION_BLOCKED'
    print(json.dumps({'status':'BLOCKED','code':code,'otpEntryReady':False,'transmissionEnabled':False,'productionEnabled':False}))
    return 1
if __name__=='__main__':sys.exit(main())

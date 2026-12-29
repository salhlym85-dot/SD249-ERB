"""Independent, nonsecret append-only Simulation dispatch marker.

The anchor is not a substitute for host trust or an independent third party.
It detects rollback of the vault while this separate store is retained.
"""
import contextlib
import hashlib
import json
import os
import re
import stat
import uuid
from pathlib import Path
from mtls_bridge import _uuid
from simulation_host_preflight import filesystem

class AnchorError(RuntimeError):pass
def require(ok,message):
    if not ok:raise AnchorError(message)
def sha(b):return hashlib.sha256(b).hexdigest()
FIELDS=('egs_sha','csr_sha','spki_sha','module_sha','token_sha','profile_sha')
ID_NAME='anchor-id'

def _canonical(path):
    p=Path(path)
    require(p.is_absolute() and p.resolve(strict=True)==p,'anchor path must be real and absolute')
    return p

@contextlib.contextmanager
def _directory(path):
    p=_canonical(path)
    fd=os.open(p,os.O_DIRECTORY|os.O_NOFOLLOW|os.O_RDONLY)
    try:
        st=os.fstat(fd)
        require(stat.S_ISDIR(st.st_mode) and st.st_uid==os.getuid() and st.st_mode&0o077==0,'private anchor directory required')
        yield fd,st
    finally:os.close(fd)

def _read(fd,name):
    try:f=os.open(name,os.O_RDONLY|os.O_NOFOLLOW,dir_fd=fd)
    except FileNotFoundError:return None
    try:
        st=os.fstat(f)
        require(stat.S_ISREG(st.st_mode) and st.st_uid==os.getuid() and st.st_mode&0o077==0 and st.st_nlink==1 and st.st_size<=4096,'unsafe anchor marker')
        data=os.read(f,4097)
        require(len(data)==st.st_size and len(data)<=4096,'invalid anchor marker')
        return data
    finally:os.close(f)

def _write_new(fd,name,data):
    # Exclusive creation is the concurrency guard, not an exists() check.
    f=os.open(name,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600,dir_fd=fd)
    try:
        with os.fdopen(f,'wb',closefd=False) as stream:
            stream.write(data);stream.flush();os.fsync(stream.fileno())
    finally:os.close(f)
    os.fsync(fd)

class DispatchAnchor:
    def __init__(self,directory,vault_directory,*,isolated_test=False):
        self.path=_canonical(directory);self.vault=_canonical(vault_directory)
        require(self.path!=self.vault and self.path not in self.vault.parents and self.vault not in self.path.parents,'anchor must be outside vault')
        with _directory(self.path) as (fd,st):
            self.independent_filesystem=st.st_dev!=self.vault.stat().st_dev
            self.isolated_test=isolated_test is True
            require(self.isolated_test or self.independent_filesystem and filesystem(self.path) in {'ext4','xfs','btrfs'},'independent native anchor filesystem required')
            data=_read(fd,ID_NAME)
            require(data is not None,'explicitly provisioned anchor identity required')
            try:raw=data.decode('ascii');_uuid(raw)
            except Exception:raise AnchorError('invalid anchor identity') from None
            self.identity=sha(data)
            self.device=st.st_dev;self.inode=st.st_ino
    @classmethod
    def provision(cls,directory,vault_directory,*,isolated_test=False):
        # Explicit setup only, never in normal open/claim/recovery.
        p=_canonical(directory);v=_canonical(vault_directory)
        require(p!=v and p not in v.parents and v not in p.parents,'anchor must be outside vault')
        with _directory(p) as (fd,st):
            require(isolated_test is True or st.st_dev!=v.stat().st_dev and filesystem(p) in {'ext4','xfs','btrfs'},'independent native anchor filesystem required')
            require(not os.listdir(fd),'anchor provisioning requires empty owner-only directory')
            _write_new(fd,ID_NAME,str(uuid.uuid4()).encode('ascii'))
        return cls(p,v,isolated_test=isolated_test)
    @contextlib.contextmanager
    def _verified(self):
        with _directory(self.path) as (fd,st):
            require(st.st_dev==self.device and st.st_ino==self.inode,'anchor directory identity changed')
            data=_read(fd,ID_NAME)
            require(data is not None and sha(data)==self.identity,'anchor identity changed or lost')
            yield fd
    def marker(self,request_id,**hashes):
        _uuid(request_id)
        require(set(hashes)==set(FIELDS) and all(type(v) is str and re.fullmatch(r'[0-9a-f]{64}',v) for v in hashes.values()),'hash-only exact commitment required')
        body={'request_id':request_id,'anchor_sha':self.identity,**hashes}
        raw=json.dumps(body,sort_keys=True,separators=(',',':')).encode('ascii')
        return ('request-'+request_id,'egs-'+hashes['egs_sha'],raw)
    def _checked_marker(self,marker):
        require(type(marker) is tuple and len(marker)==3,'invalid marker')
        r,e,raw=marker
        require(type(raw) is bytes and len(raw)<=4096,'invalid marker bytes')
        try:
            fields=json.loads(raw.decode('ascii'))
            require(type(fields) is dict and set(fields)==set(FIELDS)|{'request_id','anchor_sha'} and fields['anchor_sha']==self.identity,'invalid marker fields')
            expected=self.marker(fields['request_id'],**{k:fields[k] for k in FIELDS})
            require(expected==marker,'noncanonical marker')
        except AnchorError:raise
        except Exception:raise AnchorError('invalid marker commitment') from None
        return expected
    def inspect(self,marker):
        r,e,expected=self._checked_marker(marker)
        with self._verified() as fd:
            a,b=_read(fd,r),_read(fd,e)
            if a is None and b is None:return 'ABSENT'
            if a==expected and b==expected:return 'MATCHED'
            return 'PARTIAL_OR_MISMATCH'
    def claim(self,marker):
        r,e,expected=self._checked_marker(marker)
        # If either exclusive create fails, preserve any prior or partial
        # marker forever. A crash before both complete is a permanent hold.
        with self._verified() as fd:
            try:
                _write_new(fd,r,expected)
                _write_new(fd,e,expected)
            except FileExistsError:raise AnchorError('existing dispatch anchor; hold') from None
            require(_read(fd,r)==expected and _read(fd,e)==expected,'dispatch anchor integrity hold')

    def slot_exists(self,egs_sha):
        # Stable slot only: never reveal marker bytes to callers. Before
        # generating a missing standard suite, even partial slot is a hold.
        require(type(egs_sha) is str and re.fullmatch(r'[0-9a-f]{64}',egs_sha),'exact nonsecret slot hash required')
        with self._verified() as fd:return _read(fd,'egs-'+egs_sha) is not None
    def claim_slot_first(self,marker):
        # Standard capability slot is stable under missing archive or stale
        # vault restore. Write it BEFORE UUID marker: a crash after the
        # first exclusive write permanently blocks replacement UUIDs.
        r,e,expected=self._checked_marker(marker)
        with self._verified() as fd:
            try:
                _write_new(fd,e,expected)
                _write_new(fd,r,expected)
            except FileExistsError:raise AnchorError('existing dispatch anchor; hold') from None
            require(_read(fd,r)==expected and _read(fd,e)==expected,'dispatch anchor integrity hold')

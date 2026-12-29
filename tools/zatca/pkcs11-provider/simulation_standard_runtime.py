"""Offline pinned Node generator bridge for the protected local operator.

No credential, TOKEN, PIN, CSR or raw response enters Node. Only the approved
seller projection and isolated synthetic XML candidate travel by local pipes.
The code bundle and native executable are verified against separately trusted
digests, not a self-supplied manifest; manifest contains no company data.
"""
import hashlib
import json
import os
import re
import stat
import subprocess
from pathlib import Path
from simulation_operator_cli import require,OperatorError
from simulation_host_preflight import unique_object
from simulation_compliance_probe import SHA

SELLER_KEYS={'name','vatNo','idScheme','idNumber','street','building','additional','district','city','postal','region','country'}
SCRIPT='tools/zatca/simulation-standard-documents.mjs'
SCHEMAS='schemas'
def _digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()
def _json(value):return json.dumps(value,sort_keys=True,separators=(',',':'),ensure_ascii=True).encode('ascii')
def _safe(path,*,directory=False,owner=0):
    p=Path(path)
    require(p.is_absolute() and p.resolve(strict=True)==p,'RUNTIME_CANONICAL_PATH_REQUIRED')
    st=p.lstat()
    require(st.st_uid==owner and st.st_mode&0o022==0 and (stat.S_ISDIR(st.st_mode) if directory else stat.S_ISREG(st.st_mode) and st.st_nlink==1),'RUNTIME_OWNER_OR_MODE_UNSAFE')
    return p

def validate_seller(seller,profile,expected_seller_sha):
    require(type(seller) is dict and set(seller)==SELLER_KEYS and all(type(v) is str and 0<len(v)<=1000 for v in seller.values())
            and seller['name']==profile['organizationName'] and seller['vatNo']==profile['organizationIdentifier']
            and seller['country']==profile['country']=='SA' and profile['functionality']=='1000'
            and SHA(_json(seller))==expected_seller_sha,'EXACT_APPROVED_SELLER_BINDING_REQUIRED')
    return seller

class Runtime:
    def __init__(self,root,manifest_sha,node,node_sha,node_version,*,isolated_test=False):
        # Actual native binary + source bundle must be root-owned,
        # independently verified and outside the private credential vault.
        # Fixture-only test may use a separately copied local binary.
        self.owner=os.getuid() if isolated_test is True else 0
        self.root=Path(root);self.manifest_sha=manifest_sha
        self.node=Path(node);self.node_sha=node_sha;self.node_version=node_version
        self._verify()
    def _verify(self):
        root=_safe(self.root,directory=True,owner=self.owner)
        node=_safe(self.node,owner=self.owner)
        if self.owner==0:
            for parent in {*root.parents,*node.parents}:_safe(parent,directory=True,owner=0)
        require(type(self.node_sha) is str and _digest(node)==self.node_sha and type(self.node_version) is str
                and re.fullmatch(r'v(?:22|23|24|25|26)\.[0-9]+\.[0-9]+',self.node_version),'INDEPENDENT_NODE_VERSION_DIGEST_REQUIRED')
        major,minor,_=map(int,self.node_version[1:].split('.'))
        require(major>22 or minor>=13,'NODE_RUNTIME_BELOW_ERP_MINIMUM')
        require(node.stat().st_mode&0o111!=0,'NODE_BINARY_NOT_EXECUTABLE')
        with node.open('rb') as f:require(f.read(4)==b'\x7fELF','NATIVE_NODE_BINARY_REQUIRED')
        m=_safe(root/'manifest.json',owner=self.owner)
        require(m.stat().st_size<=100000 and _digest(m)==self.manifest_sha,'INDEPENDENT_RUNTIME_MANIFEST_DIGEST_REQUIRED')
        manifest=json.loads(m.read_text(encoding='ascii'),object_pairs_hook=unique_object)
        require(type(manifest) is dict and set(manifest)=={'format','files'} and manifest['format']=='SUMOU_SIMULATION_STANDARD_RUNTIME_V1'
                and type(manifest['files']) is dict and 0<len(manifest['files'])<=500,'RUNTIME_MANIFEST_FORMAT_INVALID')
        found=set()
        for p in root.rglob('*'):
            if p.is_dir():_safe(p,directory=True,owner=self.owner)
            else:
                checked=_safe(p,owner=self.owner);rel=checked.relative_to(root).as_posix()
                if rel=='manifest.json':continue
                found.add(rel)
                require(manifest['files'].get(rel)==_digest(checked),'RUNTIME_FILE_DIGEST_MISMATCH')
        require(found==set(manifest['files']) and SCRIPT in found and any(p.startswith(SCHEMAS+'/') for p in found),'RUNTIME_MANIFEST_FILESET_DIFFERS')
    def _run(self,value,verify=False):
        self._verify()
        # No inherited NODE_PATH, NODE_OPTIONS, LD_PRELOAD, SOFTHSM_CONFIG
        # or other environment; all imported code is in hashed bundle.
        env={'PATH':'/usr/bin:/bin','LANG':'C.UTF-8','TZ':'Asia/Riyadh','HOME':'/nonexistent'}
        version=subprocess.run([str(self.node),'--version'],env=env,capture_output=True,timeout=10)
        require(version.returncode==0 and version.stdout.decode('ascii').strip()==self.node_version and not version.stderr,'NODE_RUNTIME_VERSION_MISMATCH')
        cmd=[str(self.node),str(self.root/SCRIPT),str(self.root/SCHEMAS),*(['verify'] if verify else [])]
        raw=_json(value)
        require(len(raw)<1000000,'STANDARD_BUILDER_INPUT_TOO_LARGE')
        result=subprocess.run(cmd,input=raw,cwd=self.root,env=env,capture_output=True,timeout=30)
        require(result.returncode==0 and not result.stderr and 0<len(result.stdout)<1000000,'STANDARD_BUILDER_FAILED')
        return json.loads(result.stdout.decode('utf-8','strict'),object_pairs_hook=unique_object)
    def generate(self,seller,profile,expected_seller_sha):
        approved=validate_seller(seller,profile,expected_seller_sha)
        return self._run(approved)
    def verify(self,candidate,seller,profile,expected_seller_sha):
        approved=validate_seller(seller,profile,expected_seller_sha)
        return self._run({'candidate':candidate,'seller':approved},True) is True

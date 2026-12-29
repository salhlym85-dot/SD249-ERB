"""Local, isolated PKCS#11 provider candidate; production explicitly disabled.

Trusted server must supply the authenticated environment and EGS ID, never take
scope directly from an untrusted client. PIN input is in-process or protected FD.
"""
import contextlib
import fcntl
import hashlib
import os
import re
import stat
import uuid
from dataclasses import dataclass
from pathlib import Path
import pkcs11
from pkcs11 import Attribute as A, ObjectClass as C, KeyType, Mechanism, MechanismFlag, TokenFlag
from pkcs11.exceptions import NoSuchToken, MultipleTokensReturned
from pkcs11.util.ec import encode_named_curve_parameters, encode_ec_public_key, encode_ecdsa_signature

CURVE = encode_named_curve_parameters('secp256k1')
class ProviderError(RuntimeError): pass

@dataclass(frozen=True)
class Scope:
    environment: str
    egs: str
    def __post_init__(self):
        if self.environment not in ('sandbox','simulation'):
            raise ProviderError('environment disabled')
        if not isinstance(self.egs,str) or not re.fullmatch(r'[A-Za-z0-9_.-]{1,100}',self.egs):
            raise ProviderError('invalid EGS scope')
    @property
    def label(self):
        return 'sumou-v1:'+self.environment+':'+hashlib.sha256(self.egs.encode()).hexdigest()

def read_pin_fd(fd):
    """Caller owns the protected file descriptor/pipe; never accepts argv PIN."""
    if not isinstance(fd,int) or fd < 3:
        raise ProviderError('dedicated PIN descriptor required')
    st=os.fstat(fd)
    if not (stat.S_ISREG(st.st_mode) or stat.S_ISFIFO(st.st_mode)):
        raise ProviderError('PIN descriptor must be a protected file or pipe')
    if stat.S_ISREG(st.st_mode) and (st.st_uid!=os.getuid() or st.st_mode&0o077):
        raise ProviderError('PIN file must be owner-only')
    pin=b''
    while len(pin)<=256:
        chunk=os.read(fd,257-len(pin))
        if not chunk:break
        pin+=chunk
    if len(pin)>256 or not pin.strip():
        raise ProviderError('invalid PIN input')
    try:return pin.rstrip(b'\r\n').decode('utf-8',errors='strict')
    except UnicodeError:raise ProviderError('invalid PIN encoding') from None

class ProtectedKeys:
    def __init__(self, module, token_serial, environment, lockdir, pin_source):
        Scope(environment,'check')
        if not callable(pin_source):
            raise ProviderError('PIN source required')
        if not isinstance(token_serial,bytes) or not token_serial or len(token_serial)>64:
            raise ProviderError('exact token serial required')
        self.environment=environment
        self.token_serial=token_serial
        self.module_path=str(Path(module).resolve(strict=True))
        directory=Path(lockdir)
        directory.mkdir(mode=0o700,parents=False,exist_ok=True)
        st=directory.lstat()
        if not stat.S_ISDIR(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode&0o077:
            raise ProviderError('lock directory must be owner-only')
        self.path=directory/('token-'+hashlib.sha256(token_serial).hexdigest()+'.lock')
        self.module_lock=directory/('module-'+hashlib.sha256(os.fsencode(self.module_path)).hexdigest()+'.lock')
        self.pin_source=pin_source
        # pkcs11.lib() calls C_Initialize, then get_token enumerates slots and
        # token info across the whole module. Both must be serialized with
        # other operations, not just the later per-token login/sign.
        # All trusted processes sharing a module/token store must share the
        # same owner-only lock directory. Fixed module -> token lock order.
        with self._locked():
            self.lib=pkcs11.lib(self.module_path)
            self._discover()
    @staticmethod
    @contextlib.contextmanager
    def _file_lock(path):
        fd=os.open(path,os.O_CREAT|os.O_RDWR|os.O_NOFOLLOW,0o600)
        try:
            st=os.fstat(fd)
            if not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode&0o077:
                raise ProviderError('lock file must be owner-only')
            fcntl.flock(fd,fcntl.LOCK_EX)
            yield
        finally:
            os.close(fd)
    @contextlib.contextmanager
    def _locked(self):
        with self._file_lock(self.module_lock):
            with self._file_lock(self.path):
                yield
    def _discover(self):
        # Never substitute a label, slot, or another serial. No PIN is read
        # until the exact unique configured token is present and initialized.
        try:
            token=self.lib.get_token(token_serial=self.token_serial)
        except (NoSuchToken,MultipleTokensReturned):
            raise ProviderError('configured token missing or ambiguous') from None
        required=TokenFlag.TOKEN_INITIALIZED|TokenFlag.USER_PIN_INITIALIZED
        if token.serial!=self.token_serial or token.flags&required!=required:
            raise ProviderError('configured token identity or initialization differs')
        return token
    def _check_scope(self,scope):
        if not isinstance(scope,Scope) or scope.environment!=self.environment:
            raise ProviderError('scope mismatch')
    @contextlib.contextmanager
    def _session(self,scope):
        self._check_scope(scope)
        with self._locked():
            # Re-discover the exact token under the same lock immediately
            # before opening a session; do not cache a stale slot identity.
            token=self._discover()
            pin=self.pin_source()
            try:
                with token.open(rw=True,user_pin=pin) as session:
                    yield session
            finally:
                del pin # Python memory is not guaranteed to be zeroized.
            # No retries of login, key generation, or signing on PKCS#11 error.
    @staticmethod
    def _id(scope,request_id):
        try: request=uuid.UUID(request_id)
        except (ValueError,TypeError,AttributeError): raise ProviderError('invalid generation request')
        if request.version!=4: raise ProviderError('generation request must be UUIDv4')
        return hashlib.sha256(b'SUMOU-P11-KEY-V1\0'+scope.label.encode()+b'\0'+request.bytes).digest()
    @staticmethod
    def _decode(handle):
        if not isinstance(handle,str) or not re.fullmatch(r'p11:[0-9a-f]{64}',handle):
            raise ProviderError('invalid key handle')
        return bytes.fromhex(handle[4:])
    @staticmethod
    def _pair(session,scope,keyid,missing=False):
        pub=list(session.get_objects({A.CLASS:C.PUBLIC_KEY,A.ID:keyid}))
        priv=list(session.get_objects({A.CLASS:C.PRIVATE_KEY,A.ID:keyid}))
        if not pub and not priv and missing:return None
        if len(pub)!=1 or len(priv)!=1:
            raise ProviderError('missing or incomplete key pair; reconcile token')
        if any(key[A.LABEL]!=scope.label for key in (pub[0],priv[0])):
            raise ProviderError('key scope mismatch')
        return pub[0],priv[0]
    @staticmethod
    def _flags(pub,priv):
        private_flags={A.TOKEN:True,A.PRIVATE:True,A.SENSITIVE:True,A.EXTRACTABLE:False,
            A.NEVER_EXTRACTABLE:True,A.ALWAYS_SENSITIVE:True,A.LOCAL:True,A.SIGN:True,
            A.DERIVE:False,A.UNWRAP:False,A.MODIFIABLE:False,A.COPYABLE:False}
        for flag,val in private_flags.items():
            if priv[flag]!=val:raise ProviderError('required private key attribute mismatch: '+flag.name)
        for flag,val in {A.TOKEN:True,A.LOCAL:True,A.VERIFY:True,A.DERIVE:False,A.MODIFIABLE:False,A.COPYABLE:False}.items():
            if pub[flag]!=val:raise ProviderError('required public key attribute mismatch: '+flag.name)
        if pub[A.KEY_TYPE]!=KeyType.EC or priv[A.KEY_TYPE]!=KeyType.EC or pub[A.EC_PARAMS]!=CURVE:
            raise ProviderError('wrong key algorithm')
        return {a.name:v for a,v in private_flags.items()}
    def generate(self,scope,request_id):
        self._check_scope(scope)
        keyid=self._id(scope,request_id)
        with self._session(scope) as session:
            pair=self._pair(session,scope,keyid,missing=True)
            if pair is None:
                pair=session.generate_keypair(KeyType.EC,id=keyid,label=scope.label,store=True,
                  mechanism=Mechanism.EC_KEY_PAIR_GEN,capabilities=MechanismFlag.SIGN|MechanismFlag.VERIFY,
                  public_template={A.EC_PARAMS:CURVE,A.MODIFIABLE:False,A.COPYABLE:False,A.DERIVE:False},
                  private_template={A.PRIVATE:True,A.SENSITIVE:True,A.EXTRACTABLE:False,A.MODIFIABLE:False,
                    A.COPYABLE:False,A.SIGN:True,A.DERIVE:False,A.UNWRAP:False})
            flags=self._flags(*pair)
            return {'handle':'p11:'+keyid.hex(),'spki':encode_ec_public_key(pair[0]),'attributes':flags}
    def public(self,scope,handle):
        with self._session(scope) as session:
            pair=self._pair(session,scope,self._decode(handle))
            self._flags(*pair)
            return encode_ec_public_key(pair[0])
    def sign_digest(self,scope,handle,digest):
        if not isinstance(digest,bytes) or len(digest)!=32:
            raise ProviderError('SHA-256 digest must be exactly 32 bytes')
        with self._session(scope) as session:
            pair=self._pair(session,scope,self._decode(handle))
            self._flags(*pair)
            # CKM_ECDSA signs the supplied digest (no second hashing).
            raw=pair[1].sign(digest,mechanism=Mechanism.ECDSA)
            if len(raw)!=64:raise ProviderError('unexpected secp256k1 signature size')
            if not pair[0].verify(digest,raw,mechanism=Mechanism.ECDSA):
                raise ProviderError('key pair signature association mismatch')
            return encode_ecdsa_signature(raw)
    def official_csr(self,*args,**kwargs):
        raise ProviderError('official ZATCA CSR profile not verified; disabled')

class ProviderSet:
    """Trusted configuration wrapper; tokens cannot be shared by environments."""
    def __init__(self, module, lockdir, configurations):
        if not isinstance(configurations, dict) or not configurations:
            raise ProviderError('trusted provider configuration required')
        serials=set()
        self.providers={}
        for environment, config in configurations.items():
            Scope(environment,'check')
            serial=config.get('token_serial')
            if not isinstance(serial,bytes) or not serial or serial in serials:
                raise ProviderError('distinct token serial required for each environment')
            serials.add(serial)
            self.providers[environment]=ProtectedKeys(module,serial,environment,lockdir,config.get('pin_source'))
    def scoped(self,scope):
        if not isinstance(scope,Scope) or scope.environment not in self.providers:
            raise ProviderError('scope not configured')
        return self.providers[scope.environment]

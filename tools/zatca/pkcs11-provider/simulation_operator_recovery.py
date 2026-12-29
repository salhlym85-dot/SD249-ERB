"""Local-only encrypted image copy and independent read-only recovery proof."""
import contextlib
import hashlib
import json
import os
import re
import shutil
import sqlite3
import stat
import subprocess
import sys
import tempfile
from pathlib import Path
from provider import ProtectedKeys, Scope, read_pin_fd
from simulation_host_preflight import private_path, read_configuration, filesystem, within
from simulation_operator_cli import require, OperatorError, _mount, _luks2, _read_private, _no_core_and_lock_memory
SHA=lambda b:hashlib.sha256(b).hexdigest()

def _run(cmd,timeout=10):
    r=subprocess.run(cmd,capture_output=True,text=True,timeout=timeout,check=True)
    return r.stdout.strip()

def _image_identity(p):
    st=p.stat()
    return SHA((str(p)+'\0'+str(st.st_dev)+'\0'+str(st.st_ino)).encode())

def _digest(p):
    with p.open('rb') as f:return hashlib.file_digest(f,'sha256').hexdigest()

def _exclusive_copy(src,dst):
    fd=os.open(dst,os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    try:
        with os.fdopen(fd,'wb',closefd=False) as target,src.open('rb') as source:
            shutil.copyfileobj(source,target,1024*1024)
            target.flush();os.fsync(target.fileno())
    finally:os.close(fd)

def _fsyncdir(p):
    fd=os.open(p,os.O_DIRECTORY|os.O_RDONLY|os.O_NOFOLLOW)
    try:os.fsync(fd)
    finally:os.close(fd)

def _resolve_cryptsetup(config):
    if config is None:
        path=Path('/usr/sbin/cryptsetup')
        require(path.is_file(),'VERIFIED_CRYPTSETUP_CONFIG_REQUIRED')
        require(path.resolve(strict=True)==path,'CRYPTSETUP_CANONICAL_PATH_REQUIRED')
        expected=None
    else:
        c=read_configuration(config)
        require(type(c) is dict and set(c)=={'cryptsetupPath','cryptsetupSha256'} and type(c['cryptsetupPath']) is str and type(c['cryptsetupSha256']) is str and re.fullmatch(r'[0-9a-f]{64}',c['cryptsetupSha256']),'EXACT_CRYPTSETUP_CONFIG_REQUIRED')
        path=Path(c['cryptsetupPath']);expected=c['cryptsetupSha256']
        require(path.is_absolute() and path.name=='cryptsetup' and path.resolve(strict=True)==path,'CRYPTSETUP_CANONICAL_PATH_REQUIRED')
    st=path.lstat()
    require(stat.S_ISREG(st.st_mode) and st.st_uid in ({0} if expected is None else {0,os.getuid()}) and st.st_mode&0o022==0 and st.st_mode&0o111!=0 and st.st_nlink==1,'UNSAFE_CRYPTSETUP_EXECUTABLE')
    with path.open('rb') as f:require(f.read(4)==b'\x7fELF','NATIVE_CRYPTSETUP_BINARY_REQUIRED')
    if expected is not None:require(_digest(path)==expected,'CRYPTSETUP_DIGEST_MISMATCH')
    return path

def _is_luks2(path,config):
    verified=_resolve_cryptsetup(config)
    _run([str(verified),'isLuks','--type','luks2',str(path)])

def backup_copy(source,destination,*,cryptsetup_config=None):
    src=private_path(str(source))
    dst=Path(destination);parent=private_path(str(dst.parent),directory=True)
    require(dst.is_absolute() and dst==parent/dst.name and dst!=src and not dst.exists() and not dst.is_symlink(),'NEW_PRIVATE_BACKUP_PATH_REQUIRED')
    require(filesystem(src) in {'ext4','xfs','btrfs'} and filesystem(parent) in {'ext4','xfs','btrfs'},'NATIVE_BACKUP_FILESYSTEM_REQUIRED')
    require(_run(['/usr/sbin/losetup','-j',str(src)])=='','CLOSE_OPERATIONAL_IMAGE_FIRST')
    _is_luks2(src,cryptsetup_config)
    original=_digest(src)
    _exclusive_copy(src,dst)
    _fsyncdir(parent)
    require(_digest(src)==original and _digest(dst)==original and _run(['/usr/sbin/losetup','-j',str(src)])=='','BACKUP_COPY_INTEGRITY_FAILED')
    _is_luks2(dst,cryptsetup_config)
    receipt={'sourceImageIdentity':_image_identity(src),'backupImageIdentity':_image_identity(dst),'encryptedImageSha256':original}
    fd=os.open(str(dst)+'.copy-proof.json',os.O_WRONLY|os.O_CREAT|os.O_EXCL|os.O_NOFOLLOW,0o600)
    try:
        with os.fdopen(fd,'w',closefd=False) as f:json.dump(receipt,f,sort_keys=True);f.flush();os.fsync(f.fileno())
    finally:os.close(fd)
    _fsyncdir(parent)
    return {'status':'ENCRYPTED_COPY_VERIFIED','encryptedImageSha256':original,'recoveryVerified':False,'productionEnabled':False}

def _backing(root,readonly=False):
    _luks2([root])
    device=_mount(root)[0]
    options=_run(['/usr/bin/findmnt','-T',str(root),'-n','-o','OPTIONS']).split(',')
    require((('ro' in options and 'rw' not in options) if readonly else ('rw' in options and 'ro' not in options)),'RECOVERY_MOUNT_MODE_REQUIRED')
    # The actual dm-crypt mapper must have exactly one loop backing device.
    sysdev=Path('/sys/dev/block')/device
    slaves=list((sysdev/'slaves').iterdir())
    require(len(slaves)==1 and re.fullmatch(r'loop[0-9]+',slaves[0].name),'EXACT_LUKS_LOOP_BACKING_REQUIRED')
    backing=(slaves[0]/'loop'/'backing_file').read_text().strip()
    path=private_path(backing)
    require(filesystem(path) in {'ext4','xfs','btrfs'},'NATIVE_IMAGE_PATH_REQUIRED')
    return device,path

def _copy_tree(source,target):
    # Plaintext remains within the independently verified operational LUKS vault.
    private_path(str(source),directory=True);target.mkdir(mode=0o700)
    for item in source.iterdir():
        if item.is_dir() and not item.is_symlink():_copy_tree(item,target/item.name)
        else:_exclusive_copy(private_path(str(item)),target/item.name)

def _rows(path,request_id):
    path=private_path(str(path))
    require(not Path(str(path)+'-wal').exists() and not Path(str(path)+'-journal').exists(),'RECOVERY_DATABASE_NOT_CLEAN')
    with contextlib.closing(sqlite3.connect(path.as_uri()+'?mode=ro&immutable=1',uri=True)) as db:
        require(db.execute('PRAGMA integrity_check').fetchall()==[('ok',)],'RECOVERY_DB_INTEGRITY_FAILED')
        vals=[]
        for table in ('prep_intent','prep_key','prep_csr'):
            row=db.execute(f'SELECT * FROM {table} WHERE request_id=?',(request_id,)).fetchall()
            require(len(row)==1,'RECOVERY_INTENT_MISSING')
            vals.append(row[0])
        attached=db.execute("SELECT 1 FROM sqlite_master WHERE type='table' AND name='initial_dispatch'").fetchone()
        if attached:require(not db.execute('SELECT 1 FROM initial_dispatch WHERE request_id=?',(request_id,)).fetchone(),'RECOVERY_COPY_IS_NOT_PRE_DISPATCH')
        return vals

def _verify_child(config):
    _no_core_and_lock_memory()
    c=read_configuration(config)
    require(_digest(Path(c['module']).resolve(strict=True))==c['moduleSha256'],'RECOVERY_MODULE_DIGEST_MISMATCH')
    os.environ['SOFTHSM2_CONF']=c['conf']
    def pin():
        fd=os.open(c['pin'],os.O_RDONLY|os.O_NOFOLLOW)
        try:return read_pin_fd(fd)
        finally:os.close(fd)
    prov=ProtectedKeys(c['module'],bytes.fromhex(c['serial']),'simulation',c['locks'],pin)
    scope=Scope('simulation',c['scope'])
    handle='p11:'+prov._id(scope,c['request']).hex()
    require(SHA(prov.public(scope,handle))==c['expectedSpki'],'RECOVERY_TOKEN_KEY_MISMATCH')

def verify_recovery_image(host_file,recovery_root):
    h=read_configuration(host_file)
    root=private_path(h['hostRoot'],directory=True)
    backup=private_path(str(recovery_root),directory=True)
    require(root!=backup and root not in backup.parents and backup not in root.parents,'DISTINCT_RECOVERY_MOUNT_REQUIRED')
    source_dev,source_img=_backing(root)
    backup_dev,backup_img=_backing(backup,readonly=True)
    require(source_dev!=backup_dev and source_img!=backup_img,'DISTINCT_RECOVERY_IMAGE_REQUIRED')
    receipt=read_configuration(Path(str(backup_img)+'.copy-proof.json'))
    require(type(receipt) is dict and set(receipt)=={'sourceImageIdentity','backupImageIdentity','encryptedImageSha256'} and receipt['sourceImageIdentity']==_image_identity(source_img) and receipt['backupImageIdentity']==_image_identity(backup_img) and receipt['encryptedImageSha256']==_digest(backup_img),'ENCRYPTED_COPY_PROOF_MISMATCH')
    return root,backup,backup_img,receipt

def verify_recovery(host_file,operator_file,recovery_root,scope,request_id,expected_spki):
    h=read_configuration(host_file);op=read_configuration(operator_file)
    root,backup,backup_img,receipt=verify_recovery_image(host_file,recovery_root)
    def mapped(p):
        p=Path(p);within(private_path(str(p),directory=p.is_dir()),root)
        return backup/p.relative_to(root)
    original_paths=[Path(x) for x in (host_file,operator_file,op['softhsmConfig'],h['pinFile'],h['stateDirectory'],h['tokenDirectory'],h['lockDirectory'])]
    _luks2([root,*original_paths])
    _luks2([backup,*(mapped(p) for p in original_paths)])
    for original in (host_file,operator_file,op['softhsmConfig'],h['pinFile']):
        require(_read_private(mapped(original))==_read_private(original),'RECOVERY_PRIVATE_INPUT_MISMATCH')
    state=Path(h['stateDirectory']);backup_state=mapped(state)
    original_db=state/'operator-preparation.sqlite';copy_db=backup_state/'operator-preparation.sqlite'
    require(_rows(original_db,request_id)==_rows(copy_db,request_id),'RECOVERY_JOURNAL_MISMATCH')
    name=request_id+'.csr.der'
    require(_read_private(state/name,32768)==_read_private(backup_state/name,32768),'RECOVERY_CSR_BYTES_MISMATCH')
    # Independently read cloned token inside the locked encrypted vault;
    # never open the read-only backup token store for mutation.
    with tempfile.TemporaryDirectory(prefix='verify-recovery-',dir=state) as temp:
        d=Path(temp);tokens=d/'tokens';locks=d/'locks';locks.mkdir(mode=0o700)
        _copy_tree(mapped(h['tokenDirectory']),tokens)
        pin=d/'pin';_exclusive_copy(mapped(h['pinFile']),pin)
        softhsm=d/'softhsm.conf';softhsm.write_text(f'directories.tokendir = {tokens}\nobjectstore.backend = file\nlog.level = ERROR\nslots.removable = false\n');softhsm.chmod(0o600)
        check=d/'verify.json';check.write_text(json.dumps({'conf':str(softhsm),'pin':str(pin),'locks':str(locks),'module':h['module'],'moduleSha256':h['moduleSha256'],'serial':h['tokenSerialHex'],'scope':scope.egs,'request':request_id,'expectedSpki':expected_spki}));check.chmod(0o600)
        result=subprocess.run([sys.executable,str(Path(__file__).resolve()),'verify-copy',str(check)],capture_output=True,timeout=30)
        require(result.returncode==0,'INDEPENDENT_RECOVERY_TOKEN_PROOF_FAILED')
    require(receipt['encryptedImageSha256']==_digest(backup_img),'RECOVERY_IMAGE_CHANGED')
    return {'status':'LOCAL_ENCRYPTED_COPY_RECOVERY_KEY_MATCHED','encryptedImageSha256':receipt['encryptedImageSha256'],'productionEnabled':False}

if __name__=='__main__':
    # Internal child prints no details or secrets; only exit code.
    try:
        require(len(sys.argv)==3 and sys.argv[1]=='verify-copy','RECOVERY_CHILD_ONLY')
        _verify_child(Path(sys.argv[2]))
    except Exception:sys.exit(1)

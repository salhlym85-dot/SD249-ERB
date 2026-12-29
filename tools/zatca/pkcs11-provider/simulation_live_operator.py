"""Operator-only initial Simulation schema observation. No production path."""
import argparse
import json
import os
import re
import subprocess
import sys
from pathlib import Path
from simulation_operator_cli import _host, require, OperatorError, _local_noecho_otp, _no_core_and_lock_memory, _luks2
from simulation_compliance_probe import InitialProbe, _operator_confirmation, _exchange, SHA
from simulation_dispatch_anchor import DispatchAnchor
from simulation_operator_recovery import backup_copy, verify_recovery, verify_recovery_image

PS='/mnt/c/Windows/System32/WindowsPowerShell/v1.0/powershell.exe'
PAGING_PATTERN=r"^EncryptPagingFile[ \t]*=[ \t]*1(?:[ \t]+\(Enabled\))?$"
PS_CODE=r"""
$ErrorActionPreference='Stop'
if ($env:SystemDrive -ne 'C:') { exit 10 }
$p=@(& 'C:\Windows\System32\fsutil.exe' behavior query encryptpagingfile 2>&1)
if ($LASTEXITCODE -ne 0 -or $p.Count -ne 1 -or ([string]$p[0]).Trim() -cnotmatch '__PAGING_PATTERN__') { exit 11 }
$h=Get-ItemPropertyValue -LiteralPath 'HKLM:\SYSTEM\CurrentControlSet\Control\Power' -Name HibernateEnabled -ErrorAction Stop
if ($h -isnot [int] -or $h -ne 0) { exit 12 }
if (Test-Path -LiteralPath 'C:\hiberfil.sys' -ErrorAction Stop) { exit 13 }
[Console]::WriteLine('SUMOU_WINDOWS_PAGING_ENCRYPTED_HIBERNATION_DISABLED')
""".replace("__PAGING_PATTERN__",PAGING_PATTERN)

def _windows_security():
    require(re.fullmatch(r'[0-9]+(?:\.[0-9]+)+-microsoft-standard-WSL2(?:[+._-][A-Za-z0-9._+-]*)?',Path('/proc/sys/kernel/osrelease').read_text().strip()) is not None,'SUPPORTED_WSL2_HOST_REQUIRED')
    try:r=subprocess.run([PS,'-NoLogo','-NoProfile','-NonInteractive','-Command',PS_CODE],capture_output=True,text=True,timeout=15,check=True)
    except Exception:raise OperatorError('WINDOWS_HOST_SECURITY_UNVERIFIED') from None
    require(r.stdout.strip()=='SUMOU_WINDOWS_PAGING_ENCRYPTED_HIBERNATION_DISABLED' and not r.stderr.strip(),'WINDOWS_HOST_SECURITY_UNVERIFIED')

def _issue(host_config,operator_config,anchor_dir,recovery_root):
    # Real host security and existing archived proof, no arbitrary parameter
    # overrides. No OTP read until every independent check passes.
    require(sys.stdin.isatty() and sys.stderr.isatty(),'INTERACTIVE_TTY_REQUIRED')
    _windows_security()
    provider,scope,request_id,profile,directory=_host(host_config,operator_config)
    anchor=DispatchAnchor(anchor_dir,directory)
    require(anchor.independent_filesystem and not anchor.isolated_test,'INDEPENDENT_NATIVE_ANCHOR_REQUIRED')
    probe=InitialProbe(directory,anchor=anchor)
    with probe._tx() as db:
        der,public,marker=probe._bound_archive(db,provider,scope,request_id,profile)
        prior=probe._result(db,request_id)
        # A repeat never needs to re-verify recovery, obtain confirmation, or
        # ask for OTP; _one revalidates anchor integrity before returning.
        replay=prior['classification']!='LOCAL_ARCHIVED_CSR_READY' or anchor.inspect(marker)!='ABSENT'
    if replay:
        return probe._one(provider,scope,request_id,profile,lambda:None,lambda:None,lambda *_:None)
    recovery=verify_recovery(host_config,operator_config,recovery_root,scope,request_id,SHA(public))
    require(recovery['status']=='LOCAL_ENCRYPTED_COPY_RECOVERY_KEY_MATCHED','RECOVERY_PROOF_REQUIRED')
    with probe._tx() as db:
        db.execute("CREATE TABLE IF NOT EXISTS initial_recovery_proof(request_id TEXT PRIMARY KEY REFERENCES prep_csr(request_id),csr_sha TEXT NOT NULL,spki_sha TEXT NOT NULL,backup_sha TEXT NOT NULL,verified_at TEXT NOT NULL DEFAULT(strftime('%Y-%m-%dT%H:%M:%fZ','now')))")
        for op in ('UPDATE','DELETE'):
            db.execute(f"CREATE TRIGGER IF NOT EXISTS initial_recovery_{op} BEFORE {op} ON initial_recovery_proof BEGIN SELECT RAISE(ABORT,'immutable recovery proof'); END")
        db.execute("CREATE TRIGGER IF NOT EXISTS initial_recovery_replace BEFORE INSERT ON initial_recovery_proof WHEN EXISTS(SELECT 1 FROM initial_recovery_proof WHERE request_id=NEW.request_id) BEGIN SELECT RAISE(ABORT,'immutable recovery proof'); END")
        record=db.execute('SELECT csr_sha,spki_sha,backup_sha FROM initial_recovery_proof WHERE request_id=?',(request_id,)).fetchone()
        expected=(SHA(der),SHA(public),recovery['encryptedImageSha256'])
        if record is None:db.execute('INSERT INTO initial_recovery_proof(request_id,csr_sha,spki_sha,backup_sha) VALUES(?,?,?,?)',(request_id,*expected))
        else:require(record==expected,'RECOVERY_PROOF_CHANGED_HOLD')
    # The actual fixed native sender is reachable only through this
    # preflight -> recovery -> independent-anchor -> durable dispatch chain.
    from http.client import HTTPSConnection
    used=False
    def send(archived,otp):
        nonlocal used
        require(not used and SHA(archived)==SHA(der),'EXACT_ONE_SHOT_ARCHIVE_REQUIRED')
        used=True
        # Independently verify durable dispatch and external anchor just
        # before the native network operation. Caller cannot inject URL/TLS.
        with probe._db() as db:
            record=db.execute('SELECT csr_sha,spki_sha FROM initial_dispatch WHERE request_id=?',(request_id,)).fetchone()
            saved=db.execute('SELECT csr_sha,spki_sha,backup_sha FROM initial_recovery_proof WHERE request_id=?',(request_id,)).fetchone()
            require(record==(SHA(der),SHA(public)) and anchor.inspect(marker)=='MATCHED' and saved==expected,'DURABLE_DISPATCH_PROOF_REQUIRED')
        _windows_security()
        _no_core_and_lock_memory()
        _,_,_,receipt=verify_recovery_image(host_config,recovery_root)
        require(receipt['encryptedImageSha256']==expected[2],'RECOVERY_COPY_CHANGED_HOLD')
        return _exchange(archived,otp,HTTPSConnection)
    return probe._one(provider,scope,request_id,profile,_operator_confirmation,_local_noecho_otp,send)

def main(argv=None):
    parser=argparse.ArgumentParser(description='Initial Simulation only; local secure operator')
    commands=parser.add_subparsers(dest='action',required=True)
    i=commands.add_parser('issue');i.add_argument('host_config',type=Path);i.add_argument('operator_config',type=Path);i.add_argument('anchor_dir',type=Path);i.add_argument('recovery_root',type=Path)
    b=commands.add_parser('backup-copy');b.add_argument('closed_operational_image',type=Path);b.add_argument('new_backup_image',type=Path);b.add_argument('--cryptsetup-config',type=Path)
    ap=commands.add_parser('anchor-provision');ap.add_argument('empty_anchor_dir',type=Path);ap.add_argument('vault_state_dir',type=Path)
    a=parser.parse_args(argv)
    try:
        os.umask(0o077)
        if a.action=='backup-copy':result=backup_copy(a.closed_operational_image,a.new_backup_image,cryptsetup_config=a.cryptsetup_config)
        elif a.action=='anchor-provision':
            _windows_security();_luks2([a.vault_state_dir])
            anchor=DispatchAnchor.provision(a.empty_anchor_dir,a.vault_state_dir)
            result={'status':'INDEPENDENT_ANCHOR_PROVISIONED','anchorSha256':anchor.identity,'productionEnabled':False}
        else:result=_issue(a.host_config,a.operator_config,a.anchor_dir,a.recovery_root)
        print(json.dumps(result,sort_keys=True))
        return 0
    except OperatorError as e:code=str(e)
    except Exception:code='LOCAL_SIMULATION_PROBE_BLOCKED'
    print(json.dumps({'status':'BLOCKED','code':code,'usableCredential':False,'productionEnabled':False}))
    return 1
if __name__=='__main__':sys.exit(main())

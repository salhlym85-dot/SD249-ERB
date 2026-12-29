"""Explicit operator-controlled local proof listener, not a production daemon.

Config is an owner-only JSON file containing paths/references, not PINs or
certificate credentials. Native module digest checked before loading.
"""
import argparse
import asyncio
import hashlib
import importlib.metadata
import json
import os
import re
import signal
import stat
from pathlib import Path
from provider import ProviderSet, read_pin_fd
from mtls_bridge import BridgeError, Plan, start_loopback, tls_context, _json_object

TESTED={'python-pkcs11':'0.10.1','asn1crypto':'1.5.1','aiohttp':'3.14.5','cryptography':'50.0.0'}

def absolute(value):
    if not isinstance(value,str) or not Path(value).is_absolute():raise BridgeError('absolute trusted path required')
    return Path(value)

def exact(value,fields):
    if not isinstance(value,dict) or set(value)!=set(fields):raise BridgeError('configuration fields differ')

def read_config(path):
    fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
    try:
        st=os.fstat(fd)
        if not stat.S_ISREG(st.st_mode) or st.st_uid!=os.getuid() or st.st_mode&0o077 or st.st_size>65536:raise BridgeError('owner-only bounded configuration required')
        with os.fdopen(fd,'rb',closefd=False) as stream:
            raw=stream.read(65537)
        if len(raw)>65536:raise BridgeError('configuration too large')
        return json.loads(raw.decode('utf-8','strict'),object_pairs_hook=_json_object)
    finally:os.close(fd)

def pin_reader(path):
    path=absolute(path)
    def read():
        fd=os.open(path,os.O_RDONLY|os.O_NOFOLLOW)
        try:return read_pin_fd(fd)
        finally:os.close(fd)
    return read

async def serve(config):
    exact(config,['module','moduleSha256','lockDirectory','stateDirectory','caCertificate','serverCertificate','serverKey','port','tokens','plans'])
    for name,version in TESTED.items():
        if importlib.metadata.version(name)!=version:raise BridgeError('untested bridge dependency version')
    module=absolute(config['module']).resolve(strict=True)
    digest=config['moduleSha256']
    if not isinstance(digest,str) or not re.fullmatch('[0-9a-f]{64}',digest) or hashlib.sha256(module.read_bytes()).hexdigest()!=digest:raise BridgeError('native module digest differs')
    if type(config['port']) is not int or not (config['port']==0 or 1024<=config['port']<=65535):raise BridgeError('invalid local port')
    if not isinstance(config['tokens'],dict) or not config['tokens']:raise BridgeError('token configuration required')
    tokens={};pins=set()
    for environment,token in config['tokens'].items():
        exact(token,['tokenSerialHex','pinFile'])
        if environment not in ('sandbox','simulation') or not isinstance(token['tokenSerialHex'],str) or not re.fullmatch(r'(?:[0-9a-f]{2}){1,64}',token['tokenSerialHex']):raise BridgeError('invalid scoped token reference')
        pin_path=absolute(token['pinFile']).resolve(strict=True)
        if pin_path in pins:raise BridgeError('distinct PIN references required')
        pins.add(pin_path);tokens[environment]={'token_serial':bytes.fromhex(token['tokenSerialHex']),'pin_source':pin_reader(token['pinFile'])}
    if not isinstance(config['plans'],list) or not config['plans'] or len(config['plans'])>1000:raise BridgeError('approved plans required')
    plans=[]
    for p in config['plans']:
        exact(p,['environment','egsId','requestId','clientFingerprint'])
        plans.append(Plan(p['environment'],p['egsId'],p['requestId'],p['clientFingerprint']))
    context=tls_context(ca_certificate=absolute(config['caCertificate']),server_certificate=absolute(config['serverCertificate']),server_key=absolute(config['serverKey']))
    providers=ProviderSet(module,absolute(config['lockDirectory']),tokens)
    runner,port=await start_loopback(enabled=True,providers=providers,plans=plans,state_directory=absolute(config['stateDirectory']),context=context,port=config['port'])
    stop=asyncio.Event()
    loop=asyncio.get_running_loop()
    for sig in (signal.SIGTERM,signal.SIGINT):loop.add_signal_handler(sig,stop.set)
    print(f'LOCAL_PROOF_LISTENING 127.0.0.1:{port}',flush=True)
    try:await stop.wait()
    finally:await runner.cleanup()

def main():
    parser=argparse.ArgumentParser(description='Disabled-by-default mutual TLS local CSR proof listener')
    parser.add_argument('--enable-local-proof',action='store_true')
    parser.add_argument('config')
    args=parser.parse_args()
    if not args.enable_local_proof:
        parser.exit(1,'LOCAL_PROOF_DISABLED\n')
    try:asyncio.run(serve(read_config(args.config)))
    except Exception:
        # No configuration, token identifiers, PIN, path or stack in output.
        parser.exit(1,'LOCAL_PROOF_START_FAILED\n')

if __name__=='__main__':main()

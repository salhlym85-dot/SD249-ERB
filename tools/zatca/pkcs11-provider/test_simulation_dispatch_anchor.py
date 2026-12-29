import os, pathlib, subprocess, sys, tempfile, uuid
from simulation_dispatch_anchor import DispatchAnchor, AnchorError, sha

def marker(anchor,r):
    return anchor.marker(r,egs_sha=sha(b'isolated-scope'),csr_sha=sha(b'csr'),spki_sha=sha(b'spki'),module_sha=sha(b'module'),token_sha=sha(b'token'),profile_sha=sha(b'profile'))

def child():
    path,vault,r=sys.argv[1:]
    a=DispatchAnchor(path,vault,isolated_test=True)
    try:a.claim(marker(a,r));print('CLAIMED')
    except (AnchorError,OSError):print('HELD')

def refuse(fn):
    try:fn()
    except (AnchorError,OSError):return
    raise AssertionError('expected hold')

def main():
    with tempfile.TemporaryDirectory(prefix='sumou-anchor-') as t:
        root=pathlib.Path(t);v=root/'vault';a=root/'anchor';v.mkdir(mode=0o700);a.mkdir(mode=0o700)
        refuse(lambda:DispatchAnchor(a,v,isolated_test=True))
        refuse(lambda:DispatchAnchor.provision(a,v)) # same device fixture only
        anchor=DispatchAnchor.provision(a,v,isolated_test=True);r=str(uuid.uuid4());m=marker(anchor,r)
        refuse(lambda:DispatchAnchor.provision(a,v,isolated_test=True))
        refuse(lambda:anchor.claim(('../escape',m[1],m[2])))
        assert anchor.inspect(m)=='ABSENT'
        ps=[subprocess.Popen([sys.executable,__file__,str(a),str(v),r],stdout=subprocess.PIPE) for _ in range(8)]
        results=[p.communicate()[0].strip() for p in ps]
        assert all(p.returncode==0 for p in ps) and results.count(b'CLAIMED')==1 and results.count(b'HELD')==7
        assert anchor.inspect(m)=='MATCHED'
        refuse(lambda:anchor.claim(m))
        changed=marker(anchor,str(uuid.uuid4()))
        assert anchor.inspect(changed)=='PARTIAL_OR_MISMATCH'
        refuse(lambda:anchor.claim(changed))
        (a/m[0]).unlink()
        assert anchor.inspect(m)=='PARTIAL_OR_MISMATCH'
        refuse(lambda:anchor.claim(m))
        (a/'anchor-id').unlink()
        refuse(lambda:anchor.inspect(m))
        refuse(lambda:DispatchAnchor(a,v,isolated_test=True))
        print('PASS actual eight independent process claims one success, seven held; same EGS new UUID, partial/missing marker, missing identity, unsafe paths denied')
if __name__=='__main__':
    if len(sys.argv)>1:child()
    else:main()

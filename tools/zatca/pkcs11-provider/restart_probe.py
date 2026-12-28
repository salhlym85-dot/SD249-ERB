import sys
from pathlib import Path
from provider import ProtectedKeys, Scope, read_pin_fd
module,serial,lockdir,request,fd,handle,spki=sys.argv[1:]
pin=read_pin_fd(int(fd))
p=ProtectedKeys(module,bytes.fromhex(serial),'sandbox',lockdir,lambda:pin)
res=p.generate(Scope('sandbox','egs-test-01'),request)
assert res['handle']==handle and res['spki']==Path(spki).read_bytes()
assert p.public(Scope('sandbox','egs-test-01'),handle)==res['spki']

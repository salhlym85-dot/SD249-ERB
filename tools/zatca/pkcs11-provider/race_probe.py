import sys,hashlib
from provider import ProtectedKeys, Scope, read_pin_fd
module,serial,lockdir,request,fd=sys.argv[1:]
pin=read_pin_fd(int(fd))
p=ProtectedKeys(module,bytes.fromhex(serial),'sandbox',lockdir,lambda:pin)
res=p.generate(Scope('sandbox','egs-test-01'),request)
print(res['handle'],hashlib.sha256(res['spki']).hexdigest())

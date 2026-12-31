"""Synthetic native operator integration; fixed authority transport mocked."""
import subprocess,sys
from test_simulation_clearance_candidate import main
if __name__=='__main__':
    # Native PKCS11 library holds module initialization across calls; isolate
    # each synthetic SoftHSM directory in a fresh child process.
    if len(sys.argv)==2:main(sys.argv[1])
    else:
        for outcome in ('success','warning','reject','unknown'):
            subprocess.run([sys.executable,__file__,outcome],check=True)

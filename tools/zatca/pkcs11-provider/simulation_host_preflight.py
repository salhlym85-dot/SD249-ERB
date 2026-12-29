"""Read-only, local Simulation host prerequisites check; never onboards.

No credential/PIN/OTP is read; no token operation, network, state write, server
listener, or production configuration. A successful result only proves the
observed filesystem/module configuration, not host persistence/encryption,
ZATCA CSR acceptance, operator authorization, or actual integration readiness.
"""
import argparse
import hashlib
import json
import os
import re
import stat
import subprocess
import sys
from pathlib import Path


class PreflightError(Exception):
    pass


def require(condition, code):
    if not condition:
        raise PreflightError(code)


def unique_object(pairs):
    result = {}
    for key, value in pairs:
        require(key not in result, 'DUPLICATE_CONFIG_FIELD')
        result[key] = value
    return result


def private_path(value, directory=False):
    require(isinstance(value, str) and Path(value).is_absolute(), 'ABSOLUTE_PATH_REQUIRED')
    path = Path(value)
    require(path.resolve(strict=True) == path, 'SYMLINK_OR_NONCANONICAL_PATH')
    st = path.lstat()
    require((stat.S_ISDIR(st.st_mode) if directory else stat.S_ISREG(st.st_mode))
            and st.st_uid == os.getuid() and st.st_mode & 0o077 == 0, 'OWNER_ONLY_PATH_REQUIRED')
    if not directory:
        require(st.st_nlink == 1, 'UNEXPECTED_FILE_LINK')
    return path


def within(path, root):
    require(path != root and root in path.parents, 'PATH_OUTSIDE_PRIVATE_ROOT')
    # All ancestors within the host root must also be private and real.
    for parent in path.parents:
        if parent == root:
            break
        private_path(str(parent), directory=True)


def read_configuration(path):
    path = private_path(str(path))
    fd = os.open(path, os.O_RDONLY | os.O_NOFOLLOW)
    try:
        st = os.fstat(fd)
        require(stat.S_ISREG(st.st_mode) and st.st_uid == os.getuid()
                and st.st_mode & 0o077 == 0 and st.st_nlink == 1 and st.st_size <= 16384,
                'OWNER_ONLY_BOUNDED_CONFIG_REQUIRED')
        raw = os.read(fd, 16385)
        require(len(raw) <= 16384, 'CONFIG_TOO_LARGE')
    finally:
        os.close(fd)
    return json.loads(raw.decode('utf-8', 'strict'), object_pairs_hook=unique_object)


def filesystem(path):
    # Linux/WSL2 native persistent filesystem candidate; classification is
    # deliberately not proof that storage is encrypted or retained after reboot.
    result = subprocess.run(['/usr/bin/findmnt', '-T', str(path), '-n', '-o', 'FSTYPE'],
                            capture_output=True, text=True, timeout=5, check=True)
    return result.stdout.strip()


def check(config_path):
    config_path = Path(config_path)
    c = read_configuration(config_path)
    fields = {'environment', 'hostRoot', 'stateDirectory', 'lockDirectory',
              'tokenDirectory', 'module', 'moduleSha256', 'tokenSerialHex', 'pinFile'}
    require(isinstance(c, dict) and set(c) == fields, 'EXACT_CONFIG_FIELDS_REQUIRED')
    require(c['environment'] == 'simulation', 'ONLY_SIMULATION_ALLOWED')
    root = private_path(c['hostRoot'], directory=True)
    within(config_path, root)
    dirs = [private_path(c[k], directory=True) for k in
            ('stateDirectory', 'lockDirectory', 'tokenDirectory')]
    pin = private_path(c['pinFile'])
    require(len(set(dirs)) == len(dirs), 'DISTINCT_PRIVATE_DIRECTORIES_REQUIRED')
    for directory in dirs:
        within(directory, root)
        require(not any(other in directory.parents for other in dirs if other != directory),
                'OVERLAPPING_PRIVATE_DIRECTORIES')
    within(pin, root)
    require(not any(directory in pin.parents or directory in config_path.parents for directory in dirs),
            'PIN_OR_CONFIG_IN_RUNTIME_DIRECTORY')
    require(pin != config_path, 'PIN_REFERENCE_REUSES_CONFIG')
    require(isinstance(c['tokenSerialHex'], str)
            and re.fullmatch(r'(?:[0-9a-f]{2}){1,64}', c['tokenSerialHex']), 'EXACT_TOKEN_REFERENCE_REQUIRED')
    mounts = [filesystem(p) for p in (root, *dirs, pin, config_path)]
    require(all(m in {'ext4', 'xfs', 'btrfs'} for m in mounts), 'NATIVE_FILESYSTEM_REQUIRED')
    module = c['module']
    digest = c['moduleSha256']
    require(isinstance(module, str) and Path(module).is_absolute()
            and isinstance(digest, str) and re.fullmatch('[0-9a-f]{64}', digest), 'MODULE_DIGEST_REQUIRED')
    module_path = Path(module).resolve(strict=True)
    module_st = module_path.stat()
    require(stat.S_ISREG(module_st.st_mode) and module_st.st_uid in {0, os.getuid()}
            and module_st.st_mode & 0o022 == 0, 'UNSAFE_NATIVE_MODULE')
    with module_path.open('rb') as stream:
        require(hashlib.file_digest(stream, 'sha256').hexdigest() == digest, 'MODULE_DIGEST_MISMATCH')
    # No PIN file content, token serial, path, module contents, or config value
    # is returned. An encrypted disk and coherent backup remain operator gates.
    return {'status': 'HOST_PREREQUISITES_CHECKED', 'environment': 'simulation',
            'filesystemCandidate': True, 'privatePathsVerified': True,
            'nativeModuleDigestVerified': True, 'tokenAccessVerified': False,
            'protectedKeyVerified': False, 'hostPersistenceVerified': False,
            'diskEncryptionVerified': False, 'backupRecoveryVerified': False,
            'officialProfileVerified': False, 'otpEntryReady': False,
            'simulationTransmissionEnabled': False, 'productionEnabled': False}


def main():
    parser = argparse.ArgumentParser(description='Read-only Simulation host prerequisite check; no OTP')
    parser.add_argument('config', type=Path)
    args = parser.parse_args()
    try:
        print(json.dumps(check(args.config), sort_keys=True))
    except PreflightError as error:
        print(json.dumps({'status': 'BLOCKED', 'code': str(error), 'productionEnabled': False}))
        return 1
    except Exception:
        # Errors may contain private paths or configuration values. No echo.
        print(json.dumps({'status': 'BLOCKED', 'code': 'HOST_CHECK_FAILED', 'productionEnabled': False}))
        return 1
    return 0


if __name__ == '__main__':
    sys.exit(main())

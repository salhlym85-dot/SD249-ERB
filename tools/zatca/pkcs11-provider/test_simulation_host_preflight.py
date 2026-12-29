"""Real local filesystem/module checks and negative configuration controls."""
import hashlib
import json
import os
import tempfile
from pathlib import Path
from unittest.mock import patch

from simulation_host_preflight import check, PreflightError


def main():
    with tempfile.TemporaryDirectory(prefix='sumou-sim-host-') as directory:
        root = Path(directory).resolve()
        root.chmod(0o700)
        for name in ('state', 'locks', 'tokens'):
            (root / name).mkdir(mode=0o700)
        pin = root / 'pin'
        pin.write_text('SYNTHETIC-NEVER-READ')
        pin.chmod(0o600)
        module = root / 'test-module'
        module.write_bytes(b'isolated synthetic native module identity bytes')
        module.chmod(0o600)
        config = root / 'host.json'
        options = dict(environment='simulation', hostRoot=str(root),
                       stateDirectory=str(root/'state'), lockDirectory=str(root/'locks'),
                       tokenDirectory=str(root/'tokens'), module=str(module),
                       moduleSha256=hashlib.sha256(module.read_bytes()).hexdigest(),
                       tokenSerialHex='1234abcd', pinFile=str(pin))
        def write(fields):
            config.write_text(json.dumps(fields))
            config.chmod(0o600)
        def reject(label, code, fields=None):
            if fields is not None:
                write(fields)
            try:
                check(config)
            except PreflightError as error:
                assert str(error) == code, (label, str(error), code)
            else:
                raise AssertionError(label)
            print(label, 'PASS')
        write(options)
        # Tests never read actual PIN or load a module. Stub only filesystem
        # type so CI on ephemeral overlay can test these separate controls.
        with patch('simulation_host_preflight.filesystem', return_value='ext4'):
            result = check(config)
            assert result['status'] == 'HOST_PREREQUISITES_CHECKED'
            for key in ('tokenAccessVerified', 'protectedKeyVerified', 'diskEncryptionVerified',
                        'backupRecoveryVerified', 'otpEntryReady', 'simulationTransmissionEnabled',
                        'productionEnabled', 'hostPersistenceVerified', 'officialProfileVerified'):
                assert result[key] is False
            assert str(root) not in json.dumps(result) and options['tokenSerialHex'] not in json.dumps(result)
            print('private prerequisites only, all readiness gates false PASS')
            reject('production refused', 'ONLY_SIMULATION_ALLOWED', {**options, 'environment':'production'})
            reject('extra fields refused', 'EXACT_CONFIG_FIELDS_REQUIRED', {**options, 'otp':'999999'})
            reject('bad digest refused', 'MODULE_DIGEST_MISMATCH', {**options, 'moduleSha256':'0'*64})
            reject('duplicate runtime directory refused', 'DISTINCT_PRIVATE_DIRECTORIES_REQUIRED',
                   {**options, 'lockDirectory':str(root/'tokens')})
            reject('config cannot reference itself for PIN', 'PIN_REFERENCE_REUSES_CONFIG', {**options, 'pinFile':str(config)})
            write(options)
            pin.chmod(0o644)
            reject('public PIN file refused', 'OWNER_ONLY_PATH_REQUIRED')
            pin.chmod(0o600)
            link = root/'pin-link'
            link.symlink_to(pin)
            reject('symlink PIN refused', 'SYMLINK_OR_NONCANONICAL_PATH', {**options, 'pinFile':str(link)})
            link.unlink()
            os.link(pin, link)
            reject('hardlinked PIN refused', 'UNEXPECTED_FILE_LINK', options)
            link.unlink()
            config.write_text('{"environment":"simulation","environment":"production"}')
            reject('duplicate JSON refused', 'DUPLICATE_CONFIG_FIELD')
            write(options)
        with patch('simulation_host_preflight.filesystem', return_value='tmpfs'):
            reject('ephemeral mount refused', 'NATIVE_FILESYSTEM_REQUIRED')
        with patch('simulation_host_preflight.filesystem', return_value='9p'):
            reject('Windows mounted drive refused', 'NATIVE_FILESYSTEM_REQUIRED')
        # Run actual mount detection; either local prerequisites (not ready)
        # or explicit existing-filesystem rejection, never fake persistence.
        try:
            result = check(config)
            assert not result['hostPersistenceVerified'] and not result['otpEntryReady']
            print('actual filesystem detected: prerequisite candidate only PASS')
        except PreflightError as error:
            assert str(error) == 'NATIVE_FILESYSTEM_REQUIRED'
            print('actual ephemeral filesystem rejected PASS')


if __name__ == '__main__':
    main()

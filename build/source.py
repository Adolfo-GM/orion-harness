"""Package the editable project without dependencies, binaries, credentials or model data."""
from pathlib import Path, PurePosixPath
import hashlib
import os
import stat
import sys
import zipfile

project = Path(__file__).resolve().parent.parent
out = (Path(sys.argv[1]) if len(sys.argv) > 1 else project / 'dist').resolve()
out.mkdir(exist_ok=True, parents=True)
archive = out / 'Orion-Harness-1.0.0-Source.zip'
prefix = 'Orion Harness - Project'
roots = [
    '.gitattributes', '.gitignore', '.prettierrc.json', 'main.cjs', 'preload.cjs',
    'package.json', 'package-lock.json', 'LICENSE', 'LLAMA-LICENSE',
    'NOTICE', 'README.md', 'QUICKSTART.md', 'SANDBOX.md',
]
include = {
    'assets': {'.png', '.ico', '.icns'},
    'build': {'.mjs', '.json', '.nsi', '.command', '.sh', '.py'},
    'client': {'.mjs'}, 'lib': {'.mjs'}, 'shared': {'.mjs'},
    'tests': {'.mjs', '.cjs', '.py', '.ps1'}, 'ui': {'.html', '.css'},
}
files = [project / name for name in roots]
for directory, suffixes in include.items():
    for item in (project / directory).rglob('*'):
        if item.is_file() and item.suffix in suffixes:
            files.append(item)
with zipfile.ZipFile(archive, 'w', compression=zipfile.ZIP_DEFLATED, compresslevel=9) as z:
    for item in sorted(files):
        assert item.is_file() and not item.is_symlink() and item.resolve().is_relative_to(project)
        name = PurePosixPath(prefix, item.relative_to(project).as_posix()).as_posix()
        entry = zipfile.ZipInfo(name, (2026, 12, 28, 12, 0, 0))
        entry.create_system = 3
        mode = 0o755 if item.suffix in {'.command', '.sh'} else 0o644
        entry.external_attr = (stat.S_IFREG | mode) << 16
        z.writestr(entry, item.read_bytes(), compress_type=zipfile.ZIP_DEFLATED, compresslevel=9)
with zipfile.ZipFile(archive) as z:
    assert z.testzip() is None
    assert all(not name.lower().endswith(('.gguf','.env','.pem','.dll','.exe')) for name in z.namelist())
    print('Source package verified', len(z.namelist()), 'files,', archive.stat().st_size, 'bytes')
if '--checksums' in sys.argv:
    names = sorted(p for p in out.iterdir() if p.is_file() and p.name != 'SHA256SUMS.txt')
    with (out / 'SHA256SUMS.txt').open('w', encoding='ascii', newline='\n') as sums:
        for p in names:
            with p.open('rb') as f:
                digest = hashlib.file_digest(f, 'sha256').hexdigest()
            sums.write(digest + '  ' + p.name + '\n')

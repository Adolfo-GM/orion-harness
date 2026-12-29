"""Build the Linux self-extractor and macOS install archive without flattening symlinks."""
from pathlib import Path, PurePosixPath
from io import BytesIO
import hashlib, os, plistlib, re, shutil, stat, sys, tarfile, zipfile

target, electron_file, engine_file, stage, destination = sys.argv[1:]
stage, destination = Path(stage), Path(destination)
mac = target.startswith("darwin")
arm = target.endswith("arm64")
arch = ("arm64" if mac else "aarch64") if arm else "x86_64"
bundle = "Orion Harness.app"
resources = bundle + "/Contents/Resources" if mac else "resources"
payload = stage / ("Orion.payload" if mac else "payload.tar.xz")
label = "Apple Silicon" if arm else "Intel"
seen=set()

def add(name,data=b"",mode=0o644,link=None):
    if not name or name in seen:
        return
    assert not name.startswith("/") and ".." not in PurePosixPath(name).parts
    seen.add(name)
    info=tarfile.TarInfo(name)
    info.mtime=1798500000
    info.mode=mode
    info.uid=info.gid=0
    if link:
        assert not link.startswith("/") and ".." not in PurePosixPath(link).parts
        info.type=tarfile.SYMTYPE
        info.linkname=link
        info.mode=0o777
        tar.addfile(info)
    else:
        info.size=len(data)
        tar.addfile(info,BytesIO(data))

def mac_name(name):
    if not name.startswith('Electron.app/'):
        return resources+'/Electron-'+name if name in ['LICENSE','LICENSES.chromium.html','version'] else None
    name=name.replace('Electron.app/',bundle+'/',1)
    name=name.replace('Electron Helper','Orion Harness Helper')
    if name.endswith('/Contents/MacOS/Electron'):
        name=name[:-len('Electron')]+'Orion Harness'
    return name

def plist(name,raw):
    contents=plistlib.loads(raw)
    title=PurePosixPath(name).parents[1].stem
    main=title=='Orion Harness'
    suffix='' if main else '.helper'+({'Orion Harness Helper (Renderer)':'.renderer','Orion Harness Helper (Plugin)':'.plugin','Orion Harness Helper (GPU)':'.gpu'}.get(title,''))
    contents.update(CFBundleIdentifier='com.orionlabs.harness'+suffix,CFBundleName=title,CFBundleDisplayName=title,CFBundleExecutable=title,
                    CFBundleShortVersionString="1.0.0",CFBundleVersion="1.0.0",NSHumanReadableCopyright="Copyright 2026 Adolfo GM, OrionLabs")
    if main:
        contents['CFBundleIconFile']='orion.icns'
        contents['LSMinimumSystemVersion']='13.3'
        contents['LSApplicationCategoryType']='public.app-category.developer-tools'
    return plistlib.dumps(contents)

params={'compresslevel':7} if mac else {'preset':5}
with tarfile.open(payload,'w:gz' if mac else 'w:xz',format=tarfile.PAX_FORMAT,**params) as tar:
    with zipfile.ZipFile(electron_file) as z:
        for entry in z.infolist():
            orig=entry.filename
            if entry.is_dir() or orig.endswith(('default_app.asar','electron.icns')):continue
            name=mac_name(orig) if mac else ('orion-harness' if orig=='electron' else orig)
            if not name:continue
            if mac and re.search(r'\.app/Contents/_CodeSignature/',name):continue
            raw=z.read(entry)
            mode=entry.external_attr>>16
            if stat.S_ISLNK(mode):
                add(name,link=raw.decode('utf8'))
                continue
            if mac and name.endswith('.app/Contents/Info.plist'):raw=plist(name,raw)
            execute=mode&0o111 or '/MacOS/' in name or name in ['orion-harness','chrome-sandbox','chrome_crashpad_handler']
            add(name,raw,0o755 if execute else 0o644)
    if mac:add(resources+'/orion.icns',Path('assets/orion.icns').read_bytes())
    links={}
    with tarfile.open(engine_file,'r:gz') as src:
        for entry in src:
            name=PurePosixPath(entry.name).name
            # Both macOS builds link the RPC dylib even for local-only
            # inference. No RPC server program or remote backend flags ship.
            if not mac and name.startswith('libggml-rpc'):continue
            if name not in ['llama-server','LICENSE'] and not re.match(r'lib(?:ggml|llama(?:-common|-server-impl|\.|$)|mtmd|omp)',name):continue
            if not (entry.issym() or entry.isfile() or entry.islnk()):continue
            dest=resources+'/llama/'+name
            if entry.issym():links[dest]=PurePosixPath(entry.linkname).name
            else:add(dest,src.extractfile(entry).read(),0o644 if name=='LICENSE' else 0o755)
    # Make extraction work on filesystems that emulate symlinks with copies.
    while links:
        ready=[k for k,v in links.items() if resources+'/llama/'+v in seen]
        if not ready:raise ValueError('Broken library links '+repr(links))
        for k in ready:add(k,link=links.pop(k))
    for p in sorted((stage/'app').rglob('*')):
        if p.is_file():add(resources+'/app/'+p.relative_to(stage/'app').as_posix(),p.read_bytes())
assert resources+'/app/main.cjs' in seen and resources+'/llama/llama-server' in seen
checksum=hashlib.file_digest(payload.open('rb'),'sha256').hexdigest()
def render(name):
    return Path('build',name).read_text(encoding='utf8').replace('@HASH@',checksum).replace('@SHORT@',checksum[:8]).replace('@ARCH@',arch).replace('@LABEL@',label).rstrip()+'\n'
if mac:
    output=destination/('Orion-Harness-1.0.0-macOS-'+label.replace(' ','-')+'.zip')
    with zipfile.ZipFile(output,'w',compression=zipfile.ZIP_STORED) as z:
        install=zipfile.ZipInfo('Orion Harness Setup/Install Orion Harness.command')
        install.create_system=3
        install.external_attr=(stat.S_IFREG|0o755)<<16
        z.writestr(install,render('install-mac.command'))
        z.write(payload,'Orion Harness Setup/Orion.payload')
        z.writestr('Orion Harness Setup/Read me.txt',
            'Orion Harness 1.0.0 | Adolfo GM, OrionLabs | Apache-2.0\n\n'
            'Extract the entire ZIP. Run Install Orion Harness.command with Orion.payload beside it.\n'
            'If you prefer a terminal, use /bin/bash followed by the path of the .command file.\n'
            'The app installs in your personal Applications folder. The default also places a shortcut on your Desktop.\n'
            'This build is locally ad hoc signed during installation. It has no Apple Developer ID or notarization.\n'
            'Only proceed with files you trust. Managed Macs may require administrator approval.\n')
else:
    output=destination/('Orion-Harness-1.0.0-Linux-'+target.split('-')[1]+'.run')
    with output.open('wb') as out, payload.open('rb') as f:
        out.write(render('install-linux.sh').encode())
        shutil.copyfileobj(f,out)
    output.chmod(0o755)
print(target,len(seen),'files and links',output.stat().st_size,'bytes',output)

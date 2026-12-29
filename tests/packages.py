"""Verify installer integrity, symlinks, architecture, bundle metadata and library dependencies."""
from pathlib import Path, PurePosixPath
from io import BytesIO
import gzip, hashlib, json, lzma, plistlib, re, struct, sys, tarfile, zipfile

base = Path(sys.argv[1]) if len(sys.argv) > 1 else Path('dist')
checked = 0

def linux_machine(raw,arm):
    assert raw[:4] == b'\x7fELF'
    assert int.from_bytes(raw[18:20],'little') == (183 if arm else 62)

def mach(raw,arm):
    assert raw[:4]==b'\xcf\xfa\xed\xfe',raw[:4]
    assert int.from_bytes(raw[4:8],'little') == (0x100000c if arm else 0x1000007)
    # Dynamic library load commands are part of each Mach-O header.
    count=struct.unpack_from('<I',raw,16)[0]
    i=32
    deps=[]
    version=''
    for _ in range(count):
        cmd,n=struct.unpack_from('<II',raw,i)
        if cmd in (12,0x80000018,0x8000001f,0x80000023):
            offset=struct.unpack_from('<I',raw,i+8)[0]
            deps.append(raw[i+offset:i+n].partition(b'\0')[0].decode())
        if cmd in (0x32,0x24):
            val=struct.unpack_from('<I',raw,i+(12 if cmd==0x32 else 8))[0]
            version=f'{val>>16}.{val>>8&255}'
        i+=n
    return deps,version

def inspect(file):
    mac='macOS' in file.name
    arm='Silicon' in file.name or 'arm64' in file.name
    if mac:
        with zipfile.ZipFile(file) as z:
            command='Orion Harness Setup/Install Orion Harness.command'
            assert z.getinfo(command).external_attr >> 16 & 0o111
            script=z.read(command)
            assert b'default button "Install + Desktop"' in script
            payload=z.read('Orion Harness Setup/Orion.payload')
    else:
        script,payload=file.read_bytes().split(b'__ORION_DATA__\n',1)
        assert b'desktop=y' in script
    assert b'--no-shortcut' in script
    assert hashlib.sha256(payload).hexdigest().encode() in script
    assert not re.search(b'@[A-Z]+@',script)
    assert b'\r' not in script
    prefix='Orion Harness.app/Contents/Resources' if mac else 'resources'
    server=prefix+'/llama/llama-server'
    main='Orion Harness.app/Contents/MacOS/Orion Harness' if mac else 'orion-harness'
    expanded=(gzip.decompress if mac else lzma.decompress)(payload)
    del payload
    with tarfile.open(fileobj=BytesIO(expanded),mode='r:') as t:
        paths=set(t.getnames())
        assert len(paths)==len(t.getnames())
        assert not any(s.lower().endswith(('.gguf','.pem','.env','orion-state.json')) for s in paths)
        for s in ['main.cjs','preload.cjs','ui/app.js','lib/agent.mjs','lib/python/engine.mjs','lib/shell-worker.mjs',
                  'node_modules/esbuild-wasm/esbuild.wasm','assets/orion.png','LICENSE','NOTICE','LLAMA-LICENSE','THIRD-PARTY-NOTICES.txt']:
            assert prefix+'/app/'+s in paths,s
        assert not any('default_app.asar' in s for s in paths)
        for m in t:
            assert not m.name.startswith('/') and '..' not in PurePosixPath(m.name).parts
            if not m.issym():continue
            assert not m.linkname.startswith('/')
            dest=str(PurePosixPath(m.name).parent / m.linkname)
            parent=PurePosixPath(dest)
            for _ in range(12):
                link=next((p for p in (parent,*parent.parents) if str(p) in paths and t.getmember(str(p)).issym()),None)
                if link is None:break
                parent=link.parent/t.getmember(str(link)).linkname/parent.relative_to(link)
            dest=str(parent)
            assert dest in paths or any(p.startswith(dest+'/') for p in paths), (m.name, dest)
        rsp=lambda name:t.extractfile(name).read()
        assert json.loads(rsp(prefix+'/app/package.json'))['productName']=='Orion Harness'
        assert t.getmember(main).mode & 0o111
        assert t.getmember(server).mode & 0o111
        if mac:
            main_plist=plistlib.loads(rsp('Orion Harness.app/Contents/Info.plist'))
            assert main_plist['CFBundleIdentifier']=='com.orionlabs.harness'
            icon=prefix+'/'+main_plist['CFBundleIconFile']
            assert rsp(icon)[:4]==b'icns'
            plists=[s for s in paths if s.endswith('.app/Contents/Info.plist')]
            assert len(plists)>=4
            for s in plists:
                d=plistlib.loads(rsp(s))
                prog=str(PurePosixPath(s).parent/'MacOS'/d['CFBundleExecutable'])
                assert prog in paths and t.getmember(prog).mode&0o111
                mach(rsp(prog)[:65536],arm)
            minimum=set()
            for m in t:
                if not m.name.startswith(prefix+'/llama/') or m.issym() or m.name.endswith('LICENSE'):continue
                deps,version=mach(rsp(m.name)[:65536],arm)
                minimum.add(version)
                for dep in deps:
                    if dep.startswith(('/System/Library/','/usr/lib/')):continue
                    assert dep.startswith(('@rpath/','@loader_path/','@executable_path/')),(m.name,dep)
                    assert prefix+'/llama/'+dep.split('/')[-1] in paths,(m.name,dep)
            print('  macOS minimum declared by Electron',main_plist.get('LSMinimumSystemVersion'), 'and by llama.cpp',sorted(minimum))
        else:
            for s in (server,main):linux_machine(rsp(s)[:64],arm)
            for m in t:
                if m.issym() or not m.name.startswith(prefix+'/llama/') or m.name.endswith('LICENSE'): continue
                data=rsp(m.name)
                linux_machine(data,arm)
                for dep in re.findall(rb'\0(lib(?:ggml|llama|mtmd)[A-Za-z0-9_.-]*\.so(?:\.[0-9]+)?)\0',data):
                    name=dep.decode()
                    if name.endswith('.so') and name not in ['libllama-server-impl.so']:continue
                    assert prefix+'/llama/'+name in paths,(m.name,name)
        print('Verified',file.name, len(paths),'entries,',sum(x.size for x in t),'unpacked bytes')

for file in sorted(base.iterdir()):
    if file.name.endswith('.run') or 'macOS-' in file.name and file.suffix=='.zip':
        inspect(file)
        checked += 1
assert checked, 'No installers to verify'

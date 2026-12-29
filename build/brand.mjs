import * as ResEdit from 'resedit'
import fs from 'node:fs'
const [source, dest] = process.argv.slice(2)
const pe = ResEdit.NtExecutable.from(fs.readFileSync(source), { ignoreCert: true })
const res = ResEdit.NtExecutableResource.from(pe)
const file = ResEdit.Data.IconFile.from(fs.readFileSync('assets/orion.ico'))
for (const group of ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)) {
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(
    res.entries,
    group.id,
    group.lang,
    file.icons.map(i => i.data),
  )
}
for (const vi of ResEdit.Resource.VersionInfo.fromEntries(res.entries)) {
  vi.setFileVersion(1, 0, 0, 0, 1033)
  vi.setProductVersion(1, 0, 0, 0, 1033)
  const langs = vi.getAllLanguagesForStringValues()
  for (const lang of langs.length ? langs : [{ lang: 1033, codepage: 1200 }])
    vi.setStringValues(lang, {
      CompanyName: 'OrionLabs',
      ProductName: 'Orion Harness',
      FileDescription: 'Orion Harness',
      OriginalFilename: 'Orion Harness.exe',
      InternalName: 'Orion Harness',
      LegalCopyright: 'Copyright 2026 Adolfo GM, OrionLabs',
      ProductVersion: '1.0.0',
      FileVersion: '1.0.0',
    })
  vi.outputToResourceEntries(res.entries)
}
res.outputResource(pe)
fs.writeFileSync(dest, Buffer.from(pe.generate()))

// Depois de empacotar: coloca o ícone e as informações da Telinha no .exe.
// (Faz o mesmo que o "rcedit", mas em JavaScript puro — assim dá pra gerar o instalador até fora do Windows.)
const fs = require('node:fs')
const path = require('node:path')

exports.default = async function afterPack (context) {
  if (context.electronPlatformName !== 'win32') return
  const ResEdit = await import('resedit')
  const { productFilename } = context.packager.appInfo
  const version = context.packager.appInfo.version
  const exePath = path.join(context.appOutDir, `${productFilename}.exe`)
  const exe = ResEdit.NtExecutable.from(fs.readFileSync(exePath), { ignoreCert: true })
  const res = ResEdit.NtExecutableResource.from(exe)

  const ico = ResEdit.Data.IconFile.from(fs.readFileSync(path.join(__dirname, '..', 'build', 'icon.ico')))
  const groups = ResEdit.Resource.IconGroupEntry.fromEntries(res.entries)
  const target = groups[0] || { id: 1, lang: 1033 }
  ResEdit.Resource.IconGroupEntry.replaceIconsForResource(res.entries, target.id, target.lang, ico.icons.map(i => i.data))

  const vi = ResEdit.Resource.VersionInfo.fromEntries(res.entries)[0] || ResEdit.Resource.VersionInfo.createEmpty()
  const [a, b, c] = version.split('.').map(n => parseInt(n, 10) || 0)
  vi.setFileVersion(a, b, c, 0, 1033)
  vi.setProductVersion(a, b, c, 0, 1033)
  const langs = vi.getAllLanguagesForStringValues()
  const lang = langs[0] || { lang: 1033, codepage: 1200 }
  vi.setStringValues(lang, {
    FileDescription: 'Telinha', ProductName: 'Telinha', CompanyName: 'Telinha',
    InternalName: 'Telinha', OriginalFilename: 'Telinha.exe', LegalCopyright: 'Telinha',
    FileVersion: version, ProductVersion: version
  })
  vi.outputToResourceEntries(res.entries)
  res.outputResource(exe)
  fs.writeFileSync(exePath, Buffer.from(exe.generate()))
  console.log('  • ícone e informações aplicados em', path.basename(exePath))
}

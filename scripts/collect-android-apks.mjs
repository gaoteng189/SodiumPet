/** 将 Gradle 的三个 release APK 收集到 release/，可用版本参数核对 tag。 */
import { execFileSync } from 'node:child_process'
import { copyFileSync, mkdirSync, readFileSync, statSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const root = dirname(dirname(fileURLToPath(import.meta.url)))
const build = join(root, 'android/app/build/outputs/apk')
const version = process.argv[2] ?? JSON.parse(readFileSync(join(root, 'package.json'), 'utf8')).version
if (!/^[0-9]+(?:[.][0-9A-Za-z-]+)+(?:[+-][0-9A-Za-z.-]+)?$/.test(version)) {
  throw new Error(`无效的 APK 版本：${version}`)
}

// legacy：是否应携带 R1 的 cubism-armv7.dex。ARMv8 包只含 arm64-v8a，运行时不会走 R1 渲染器。
const targets = [
  { name: 'armv7', flavor: 'armv7', archs: ['armeabi-v7a'], legacy: true },
  { name: 'armv8', flavor: 'armv8', archs: ['arm64-v8a'], legacy: false },
  { name: 'universal', flavor: 'universal', archs: ['armeabi-v7a', 'arm64-v8a', 'x86', 'x86_64'], legacy: true }
]
// AGP 可以在指定 ABI 没有任何原生库时仍产出 APK。发布前核对实际打包的渲染库。
const jar = process.env.JAVA_HOME
  ? join(process.env.JAVA_HOME, 'bin', process.platform === 'win32' ? 'jar.exe' : 'jar')
  : 'jar'
const copies = targets.map(({ name, flavor, archs, legacy }) => {
  const dir = join(build, flavor, 'release')
  const metadata = JSON.parse(readFileSync(join(dir, 'output-metadata.json'), 'utf8'))
  if (metadata.elements.length !== 1) throw new Error(`${flavor} 变体应只产出一个 APK`)
  const { versionName, outputFile } = metadata.elements[0]
  if (versionName !== version) throw new Error(`APK 版本 ${versionName} 与发布版本 ${version} 不符`)
  if (outputFile !== basename(outputFile) || !outputFile.endsWith('.apk')) throw new Error(`无效的 APK 文件名：${outputFile}`)
  const src = join(dir, outputFile)
  if (!statSync(src).isFile()) throw new Error(`找不到 APK：${src}`)
  const entries = execFileSync(jar, ['tf', src], { encoding: 'utf8' }).split(/\r?\n/)
  const packed = [...new Set(entries.filter((entry) => /^lib\/[^/]+\/[^/]+\.so$/.test(entry))
    .map((entry) => entry.split('/')[1]))]
  if (packed.length !== archs.length || !archs.every((arch) => packed.includes(arch))) {
    throw new Error(`${outputFile} 的原生库与目标不符：${packed.join(', ')}`)
  }
  if (!archs.every((arch) => entries.includes(`lib/${arch}/libLive2DCubismCoreJNI.so`))) {
    throw new Error(`${outputFile} 缺少 Cubism 原生库`)
  }
  if (legacy && !entries.includes('assets/cubism-armv7.dex')) {
    throw new Error(`${outputFile} 缺少 ARMv7 渲染器`)
  }
  if (!legacy && entries.includes('assets/cubism-armv7.dex')) {
    throw new Error(`${outputFile} 不应包含 ARMv7 渲染器`)
  }
  return { src, dest: join(root, 'release', `SodiumPet-${version}-android-${name}.apk`) }
})

mkdirSync(join(root, 'release'), { recursive: true })
for (const { src, dest } of copies) {
  copyFileSync(src, dest)
  console.log(dest)
}

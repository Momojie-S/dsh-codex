/**
 * 附件上传的纯逻辑与落盘实现。
 *
 * 上传文件保存到插件可配置的目录，文件名由服务端生成随机前缀 + 清理后的原始文件名组成，
 * 避免目录穿越、同名覆盖与 Windows 保留名/尾点问题。浏览器拿到的绝对路径可按类型交给
 * Codex 的图片输入或文本路径引用，也可经 DSH 的 `/api/file` 鉴权接口读取。
 */

import { randomBytes } from 'node:crypto'
import { mkdir, writeFile } from 'node:fs/promises'
import { extname, join, resolve } from 'node:path'

/** 单个附件大小上限（与客户端保持一致，适用于所有附件类型）。 */
export const MAX_UPLOAD_BYTES = 10 * 1024 * 1024

export interface UploadedFile {
  /** 清理后的原始文件名，用于界面显示。 */
  name: string
  /** 保存在服务器上的绝对路径，用于 `localImage` 与 `/api/file`。 */
  path: string
  /** 字节数。 */
  size: number
  /** 是否按图片附件处理（false 时作为普通文件附件）。 */
  image: boolean
}

const IMAGE_EXTENSIONS = new Set([
  '.png', '.jpg', '.jpeg', '.gif', '.webp', '.bmp', '.svg', '.avif', '.heic', '.heif', '.ico', '.tif', '.tiff',
])

const MAX_NAME_LENGTH = 120

/** 清理浏览器提交的文件名：只保留最后一段并替换非法字符，空名回退 upload。 */
export function sanitizeUploadName(raw: unknown): string {
  let name = typeof raw === 'string' ? raw : ''
  name = name.replace(/[\u0000-\u001f\u007f]/g, '')
  const parts = name.split(/[\\/]/)
  name = parts[parts.length - 1] || ''
  name = name.replace(/[<>:"|?*]/g, '_').trim()
  name = name.replace(/[. ]+$/g, '')
  if (name === '' || name === '.' || name === '..') return 'upload'
  if (Array.from(name).length > MAX_NAME_LENGTH) {
    const extension = extname(name)
    const suffix = extension.length > 0 && extension.length <= 16 ? extension : ''
    const stem = suffix === '' ? name : name.slice(0, -suffix.length)
    const suffixLength = Array.from(suffix).length
    name = Array.from(stem).slice(0, Math.max(1, MAX_NAME_LENGTH - suffixLength)).join('').replace(/[. ]+$/g, '') + suffix
    if (name === '' || name === '.' || name === '..') return 'upload'
  }
  return name
}

/** 根据 MIME 或扩展名判断是否为图片附件。 */
export function isImageUpload(name: string, mime?: string): boolean {
  const type = typeof mime === 'string' ? mime.trim().toLowerCase() : ''
  if (type.startsWith('image/')) return true
  return IMAGE_EXTENSIONS.has(extname(name).toLowerCase())
}

/** 将上传内容写入目录，返回界面与协议需要的附件描述。 */
export async function saveUpload(
  uploadDir: string,
  requestedName: unknown,
  data: Buffer,
  mime?: string,
): Promise<UploadedFile> {
  const name = sanitizeUploadName(requestedName)
  const dir = resolve(uploadDir)
  await mkdir(dir, { recursive: true })
  const storedName = `${randomBytes(6).toString('hex')}-${name}`
  const path = join(dir, storedName)
  await writeFile(path, data, { flag: 'wx' })
  return { name, path, size: data.length, image: isImageUpload(name, mime) }
}

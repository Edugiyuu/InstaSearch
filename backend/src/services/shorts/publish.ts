/**
 * Publica o MP4 renderizado de um Short no Instagram (Reels) e no YouTube (Shorts).
 *
 * Instagram: a Graph API só aceita uma URL pública, então o MP4 sobe para o Cloudinary,
 * o Instagram baixa de lá e o arquivo é apagado do Cloudinary depois. O agendamento
 * (schedule.ts) usa o mesmo envio, mas quem apaga é o publicador (ADR 0043).
 */

import { v2 as cloudinary } from 'cloudinary'
import { AppError } from '../../middleware/errorHandler.js'
import { logger } from '../../utils/logger.js'
import { instagramGraphService } from '../instagramGraphService.js'
import { uploadShort, type YouTubePrivacy } from '../youtubeService.js'
import { getProject, recordOutput } from './projects.js'
import { renderedFile } from './render.js'
import type { ShortProject } from './types.js'

function cloudinaryReady() {
  return !!(process.env.CLOUDINARY_CLOUD_NAME && process.env.CLOUDINARY_API_KEY && process.env.CLOUDINARY_API_SECRET)
}

export async function markPublished(id: string, platform: 'instagram' | 'youtube', entry: { id: string; url?: string; at?: string }) {
  const project = await getProject(id)
  const published: NonNullable<ShortProject['published']> = { ...project.published }
  const at = entry.at ?? new Date().toISOString()
  if (platform === 'youtube') published.youtube = { id: entry.id, url: entry.url!, at }
  else published.instagram = { id: entry.id, url: entry.url, at }
  return recordOutput(id, { published, status: 'publicado' })
}

function configureCloudinary() {
  if (!cloudinaryReady()) {
    throw new AppError('Para publicar no Instagram, configure o Cloudinary no backend/.env (o Instagram só aceita vídeo por URL pública).', 503, 'NO_CLOUDINARY')
  }
  cloudinary.config({
    cloud_name: process.env.CLOUDINARY_CLOUD_NAME,
    api_key: process.env.CLOUDINARY_API_KEY,
    api_secret: process.env.CLOUDINARY_API_SECRET,
  })
}

/** Sobe o MP4 para o Cloudinary e devolve a URL pública e o id para apagar depois. */
export async function uploadVideo(file: string, folder = 'instasearch-shorts') {
  configureCloudinary()
  logger.info('☁️ Subindo o MP4 para o Cloudinary…')
  const upload = await cloudinary.uploader.upload(file, { resource_type: 'video', folder })
  return { url: upload.secure_url as string, publicId: upload.public_id as string }
}

/** Apaga um vídeo do Cloudinary. É limpeza: se falhar, só fica no log. */
export async function destroyVideo(publicId: string) {
  configureCloudinary()
  await cloudinary.uploader.destroy(publicId, { resource_type: 'video' })
    .catch((error: Error) => logger.warn(`⚠️ Não apaguei ${publicId} do Cloudinary: ${error.message}`))
}

export async function publishInstagram(id: string, caption: string) {
  const { project, file } = await renderedFile(id)
  // publicar agora um vídeo que também está agendado viraria dois posts iguais
  if (project.scheduled) {
    throw new AppError('Este vídeo está agendado. Cancele o agendamento ou mude a hora para agora.', 409, 'ALREADY_SCHEDULED')
  }
  const upload = await uploadVideo(file)
  try {
    const { mediaId, permalink } = await instagramGraphService.publishReel(upload.url, caption.trim())
    return await markPublished(id, 'instagram', { id: mediaId, url: permalink })
  } catch (error: any) {
    throw new AppError(error.message, 502, 'INSTAGRAM_ERROR')
  } finally {
    // o Instagram já copiou o vídeo (ou falhou): não precisa mais dele no Cloudinary
    await destroyVideo(upload.publicId)
  }
}

export async function publishYouTube(id: string, input: { title: string; description: string; privacy: YouTubePrivacy }) {
  const { file } = await renderedFile(id)
  const privacy: YouTubePrivacy = ['public', 'unlisted', 'private'].includes(input.privacy) ? input.privacy : 'public'
  // hashtags da legenda viram tags; #Shorts ajuda o YouTube a tratar como Short
  const tags = [...input.description.matchAll(/#([\p{L}\p{N}_]+)/gu)].map(m => m[1])
  const description = /#shorts\b/i.test(input.description) ? input.description : `${input.description.trim()}\n\n#Shorts`
  const result = await uploadShort(file, { title: input.title, description, privacy, tags })
  return markPublished(id, 'youtube', result)
}

import { v2 as cloudinary } from 'cloudinary'

/** Onde o MP4 espera a hora de publicar. O publicador só precisa apagar. */
export interface MediaHost {
  destroy(publicId: string): Promise<void>
}

export class CloudinaryHost implements MediaHost {
  constructor(keys: { cloudName: string; apiKey: string; apiSecret: string }) {
    cloudinary.config({ cloud_name: keys.cloudName, api_key: keys.apiKey, api_secret: keys.apiSecret })
  }

  async destroy(publicId: string) {
    await cloudinary.uploader.destroy(publicId, { resource_type: 'video' })
  }
}

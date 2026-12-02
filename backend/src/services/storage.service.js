const fs = require('fs');
const path = require('path');
const { promisify } = require('util');
const env = require('../config/env');

const unlinkAsync = promisify(fs.unlink);
const statAsync = promisify(fs.stat);

/**
 * StorageProvider Interface
 */
class StorageProvider {
  async saveStream(readStream, filename) {
    throw new Error('saveStream must be implemented by subclass');
  }
  async getReadStream(filePathOrKey) {
    throw new Error('getReadStream must be implemented by subclass');
  }
  async deleteFile(filePathOrKey) {
    throw new Error('deleteFile must be implemented by subclass');
  }
  async getMetadata(filePathOrKey) {
    throw new Error('getMetadata must be implemented by subclass');
  }
}

/**
 * LocalDiskStorageProvider – used for development and local deployments.
 * Stores files in temporary disk storage rather than holding them in memory.
 */
class LocalDiskStorageProvider extends StorageProvider {
  constructor() {
    super();
    this.baseDir = env.UPLOAD_DIR || path.join(__dirname, '..', '..', 'uploads');
    this.tempDir = path.join(this.baseDir, 'temp');
    this._ensureDirectories();
  }

  _ensureDirectories() {
    if (!fs.existsSync(this.baseDir)) {
      fs.mkdirSync(this.baseDir, { recursive: true });
    }
    if (!fs.existsSync(this.tempDir)) {
      fs.mkdirSync(this.tempDir, { recursive: true });
    }
  }

  getDestinationDir() {
    return this.tempDir;
  }

  async saveStream(readStream, filename) {
    const safeName = `${Date.now()}-${Math.round(Math.random() * 1e9)}-${filename.replace(/[^a-zA-Z0-9.-]/g, '_')}`;
    const targetPath = path.join(this.tempDir, safeName);
    const writeStream = fs.createWriteStream(targetPath);

    return new Promise((resolve, reject) => {
      readStream.pipe(writeStream);
      writeStream.on('finish', () => resolve({ path: targetPath, filename: safeName }));
      writeStream.on('error', reject);
      readStream.on('error', reject);
    });
  }

  getReadStream(filePath) {
    if (!fs.existsSync(filePath)) {
      throw new Error(`File not found at path: ${filePath}`);
    }
    return fs.createReadStream(filePath);
  }

  async deleteFile(filePath) {
    try {
      if (filePath && fs.existsSync(filePath)) {
        await unlinkAsync(filePath);
      }
    } catch (err) {
      console.warn(`[Storage] Could not delete file ${filePath}: ${err.message}`);
    }
  }

  async getMetadata(filePath) {
    if (!fs.existsSync(filePath)) return null;
    const stats = await statAsync(filePath);
    return {
      size: stats.size,
      createdAt: stats.birthtime,
      modifiedAt: stats.mtime,
      path: filePath,
    };
  }
}

/**
 * CloudStorageProvider – Pluggable production adapter interface (AWS S3 / GCP Cloud Storage / Azure Blob)
 */
class CloudStorageProvider extends StorageProvider {
  constructor(config = {}) {
    super();
    this.bucket = config.bucket || process.env.CLOUD_STORAGE_BUCKET;
    this.endpoint = config.endpoint || process.env.CLOUD_STORAGE_ENDPOINT;
  }

  async saveStream(readStream, filename) {
    // Production cloud upload (e.g. PutObjectCommand in AWS SDK v3)
    throw new Error('Cloud storage provider configured, but cloud credentials are required in production.');
  }

  getReadStream(fileKey) {
    throw new Error('Cloud storage getReadStream requires cloud provider credentials.');
  }

  async deleteFile(fileKey) {
    throw new Error('Cloud storage deleteFile requires cloud provider credentials.');
  }

  async getMetadata(fileKey) {
    return { key: fileKey, bucket: this.bucket };
  }
}

// Factory
let activeProvider = null;

function getStorageProvider() {
  if (!activeProvider) {
    const type = (process.env.STORAGE_PROVIDER || 'local').toLowerCase();
    if (type === 'cloud' || type === 's3') {
      activeProvider = new CloudStorageProvider();
    } else {
      activeProvider = new LocalDiskStorageProvider();
    }
  }
  return activeProvider;
}

module.exports = {
  StorageProvider,
  LocalDiskStorageProvider,
  CloudStorageProvider,
  getStorageProvider,
};

